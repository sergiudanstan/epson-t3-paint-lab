/* FabKit Robotic Painting Lab - runs: live paint line session (purge / prime / spray / whole schedule)
 * and clean spray passes. Every tick is one 0.05 s model step on the process clock.
 */
(function () {
  'use strict';
  var Lab = window.Lab, PL = window.PaintLab, C = PL.changeover, S = PL.spray, G = PL.geometry;
  var DT = 0.05;

  var SUB_NAMES = {
    stack_solvent_to_dumpA: 'Colour stack: solvent flush to dump A',
    new_colour_C1_to_dumpA: 'Colour stack: fill with new colour to dump A',
    air_to_GDV: 'Air push to the gun dump valve',
    air_through_bell_feed: 'Air push through the bell feed',
    chop_air: 'Chop: air',
    chop_solvent: 'Chop: solvent',
    solvent_to_GDV: 'Solvent to the gun dump valve',
    solvent_through_bell_feed: 'Solvent through the bell feed',
    dose_to_GDV: 'New paint + hardener to the gun dump valve',
    dose_through_bell_feed: 'New paint + hardener through the bell feed',
    spray_on_part: 'Spraying the panel'
  };
  Lab.SUB_NAMES = SUB_NAMES;
  Lab.SPEEDS = [0.5, 0.6, 0.75, 0.8, 1, 1.2, 1.25, 1.5, 1.6, 2];   // durations are whole 0.05 s steps

  function footprint(fan, standoff) {
    var k = S.kernel({ fan: fan, standoff_mm: standoff });
    return { ringR_mm: k.R0_mm, sigma_mm: k.sigma_mm, drop_mm: k.drop_mm };
  }
  Lab.footprint = footprint;

  /** Zone flows for the line drawing (mL/min) from a command. */
  function zoneFlows(st) {
    var f = {}, q = st && st.Q_mL_min || 0, v = st && st.valves || [];
    if (!st || st.driver === 'idle' || !q) return f;
    if (st.driver === 'stack') { f.Z1 = q; return f; }
    if (st.driver === 'dose' && v.indexOf('DVA') >= 0) { f.Z1 = q; f.Z2 = q; }
    f.Z3a = f.Z3b = f.Z4 = f.Z5a = q;
    if (st.outlet !== 'gdv') f.Z5b = q;
    return f;
  }
  function arr(o) { return o ? [o.C1, o.C2, o.H, o.S, o.air] : [0, 0, 0, 0, 0]; }

  /* ================================================================== LineSession */
  function LineSession(o) {
    o = o || {};
    this.bore_mm = o.bore_mm == null ? C.DEFAULT_BORE_mm : o.bore_mm;
    this.line = C.createLine({ bore_mm: this.bore_mm, residual_every: 20 });
    var full = this.full = C.scheduleFromRule('full', { bore_mm: this.bore_mm });
    this.purgePhases = full.filter(function (p) { return p.step !== 'MIXED_FILL' && p.step !== 'SPRAY_FIRST_PASS'; });
    this.primePhases = full.filter(function (p) { return p.step === 'MIXED_FILL'; });
    this.state = null; this.prof = this.line.profiles(16); this.spray = null; this.activity = null; this.sub = '';
    this.log = []; this.sprayDone = false;
  }
  Lab.LineSession = LineSession;

  LineSession.prototype.cmdFor = function (ph, last) {
    return { driver: ph.driver, src: ph.src, outlet: ph.outlet, Q_mL_min: ph.Q_mL_min, valves: ph.valves, step: ph.step, sub: ph.sub, _lastOfPhase: !!last };
  };

  /**
   * Job over a list of phases. A phase with outlet 'part' is the spray pass: it is stepped when it starts
   * (the bell stream is needed per pose for the composition layers) and then played back pose by pose.
   * sprayOpts {path, fan, standoff_mm, flow_mL_min}
   */
  LineSession.prototype.job = function (phases, kind, sprayOpts, hooks, prog) {
    var self = this, ns = phases.map(function (p) { return p.outlet === 'part' ? sprayOpts.path.n - 1 : Math.max(0, C.pyRound(p.dur_s / DT)); });
    // prog {pi, si, done}: optional progress object; a stopped sequence continues from where it stopped
    prog = prog || { pi: 0, si: 0, done: false };
    var pi = prog.pi, si = prog.si, total = 0;
    for (var q = 0; q < ns.length; q++) total += q < pi ? 0 : q === pi ? Math.max(0, ns[q] - si) : ns[q];
    hooks = hooks || {};
    var entry = { kind: kind, start_s: Lab.engine.clock(), end_s: null, completed: false };
    self.log.push(entry);
    function settle() { while (pi < phases.length && si >= ns[pi]) { pi++; si = 0; } }
    settle();
    self.activity = kind;
    var job = {
      name: kind, total: total, done: 0,
      tick: function () {
        settle();
        if (pi >= phases.length) return true;
        var ph = phases[pi];
        self.sub = ph.sub; self.phase = ph;
        if (ph.outlet === 'part') {
          if (si === 0) self._precomputeSpray(ph, ns[pi], sprayOpts);
          self._playSpray(si);
        } else {
          self.state = self.line.step(self.cmdFor(ph, si === ns[pi] - 1));
          self.profDirty = true;
        }
        si++; prog.pi = pi; prog.si = si;
        var p2 = pi, s2 = si; while (p2 < phases.length && s2 >= ns[p2]) { p2++; s2 = 0; }
        return p2 >= phases.length;
      },
      render: function () { Lab.invalidate(); },
      onDone: function () { prog.done = true; entry.end_s = Lab.engine.clock(); entry.completed = true; self.activity = null; self.sub = ''; if (hooks.onDone) hooks.onDone(); Lab.invalidate(); },
      onStop: function () { entry.end_s = Lab.engine.clock(); self.activity = null; self.sub = ''; if (hooks.onStop) hooks.onStop(); Lab.invalidate(); }
    };
    return job;
  };

  LineSession.prototype._precomputeSpray = function (ph, n, so) {
    var line = this.line, frames = [], Wl = new Float64Array(n), Wo = new Float64Array(n), Ws = new Float64Array(n), Wa = new Float64Array(n);
    var cmd = this.cmdFor(ph, false);
    cmd.Q_mL_min = so.flow_mL_min == null ? ph.Q_mL_min : so.flow_mL_min;
    for (var i = 0; i < n; i++) {
      cmd._lastOfPhase = i === n - 1;
      var st = line.step(cmd), b = st.bell;
      if (b) {
        var liq = b.vol_mL * (1 - b.air_frac);
        Wl[i] = liq / DT * 60; Wa[i] = b.air_frac;
        Wo[i] = liq > 1e-12 ? b.old_colour_frac_liquid : 0; Ws[i] = liq > 1e-12 ? b.solvent_frac_liquid : 0;
      }
      frames.push({ st: st, prof: (i % 2 === 0 || i === n - 1) ? line.profiles(16) : null });
    }
    var pf = S.poseFactorsFromIntervals;
    var dep = S.createDeposit({ path: so.path, cell_mm: Lab.CELL, fan: so.fan, standoff_mm: so.standoff_mm,
      flow_mL_min: pf(Wl), species: { old: pf(Wo), solvent: pf(Ws) } });
    dep.advanceTo(1);
    this.spray = { n: n, frames: frames, dep: dep, W: { liq: Wl, old: Wo, solv: Ws, air: Wa }, summary: line.summary(), opts: so, shown: -1 };
  };
  LineSession.prototype._playSpray = function (i) {
    var sp = this.spray; if (!sp) return;
    var fr = sp.frames[i]; this.state = fr.st;
    for (var k = i; k >= 0; k--) if (sp.frames[k].prof) { this.prof = sp.frames[k].prof; break; }
    sp.dep.advanceTo(i + 2); sp.shown = i;
    if (i === sp.n - 1) this.sprayDone = true;
  };
  LineSession.prototype.profiles = function () {
    if (this.profDirty && !(this.spray && this.activity && this.phase && this.phase.outlet === 'part')) { this.prof = this.line.profiles(16); this.profDirty = false; }
    return this.prof;
  };
  /** Values for the line strip. */
  LineSession.prototype.lineState = function () {
    var st = this.state, prof = this.profiles(), vol = this.line.volumes;
    var labels = { Z1: 'Colour stack', Z2: 'Meter', Z3a: 'Integrator', Z3b: 'Static mixer', Z4: 'Mixed hose', Z5a: 'Dump tee', Z5b: 'Bell feed' };
    var zones = C.ZONES.map(function (z) { var o = { id: z, label: labels[z], volume_mL: vol[z], bins: prof[z] }; if (z === 'Z4') o.note = (C.MIXED_HOSE_LENGTH_mm / 1000).toFixed(2) + ' m · Ø' + this.bore_mm.toFixed(2); return o; }, this);
    var valves = {}; ((st && this.activity) ? st.valves : []).forEach(function (v) { valves[v] = true; });
    var running = !!this.activity;
    var bell = this.bellFeed().frac;
    return {
      zones: zones, valves: valves, outlet: running && st ? st.outlet : null, flows: running ? zoneFlows(st) : {},
      bell: bell,
      waste: st ? { dumpA: arr(st.waste_by_outlet_mL.dumpA), gdv: arr(st.waste_by_outlet_mL.gdv), station: arr(st.waste_by_outlet_mL.station) } : { dumpA: [0, 0, 0, 0, 0], gdv: [0, 0, 0, 0, 0], station: [0, 0, 0, 0, 0] },
      part: st ? arr(st.to_part_mL) : [0, 0, 0, 0, 0]
    };
  };
  /** Counters (mL) as shown now (follows the spray playback). */
  LineSession.prototype.counters = function () {
    var st = this.state;
    if (!st) return { fresh_waste_mL: 0, solvent_mL: 0, old_flushed_mL: 0, to_part_mL: 0 };
    var w = st.waste_mL, tp = st.to_part_mL;
    return { fresh_waste_mL: w.C1 + w.H, solvent_mL: st.injected_mL.S, old_flushed_mL: w.C2, to_part_mL: tp.C1 + tp.C2 + tp.H + tp.S };
  };
  /** What sits in the last section of the bell feed (next out); while liquid leaves the bell this is the stream leaving now. */
  LineSession.prototype.bellFeed = function () {
    var st = this.state, flowing = !!(st && st.bell && this.activity && st.outlet !== 'gdv');
    var prof = this.profiles(), fr = flowing ? arr(st.bell.frac) : prof.Z5b[prof.Z5b.length - 1].slice();
    return { frac: fr, flowing: flowing };
  };
  LineSession.prototype.bellNow = function () { return this.state && this.state.bell && this.activity ? this.state.bell : null; };
  /** The pose being sprayed now (index) or -1. */
  LineSession.prototype.poseNow = function () { return this.spray ? Math.min(this.spray.n, this.spray.shown + 1) : -1; };

  /* ================================================================== clean spray pass (no line) */
  function SprayRun(o) {
    this.path = o.path; this.fan = o.fan; this.standoff_mm = o.standoff_mm; this.flow_mL_min = o.flow_mL_min;
    this.dep = S.createDeposit({ path: o.path, cell_mm: Lab.CELL, flow_mL_min: o.flow_mL_min, fan: o.fan, standoff_mm: o.standoff_mm });
    this.dep.advanceTo(1);
    this.activity = null;
  }
  Lab.SprayRun = SprayRun;
  SprayRun.prototype.job = function (hooks) {
    var self = this, n = this.path.n; hooks = hooks || {};
    self.activity = 'spray';
    return {
      name: 'spray', total: n - 1, done: 0,
      tick: function () { self.dep.advanceTo(self.dep.count + 1); return self.dep.count >= n; },
      render: function () { Lab.invalidate(); },
      onDone: function () { self.activity = null; if (hooks.onDone) hooks.onDone(); Lab.invalidate(); },
      onStop: function () { self.activity = null; if (hooks.onStop) hooks.onStop(); Lab.invalidate(); }
    };
  };

  /** Full map at once (sliders, debounced). */
  Lab.previewDose = function (o) {
    return S.createDeposit({ path: o.path, cell_mm: Lab.CELL, flow_mL_min: o.flow_mL_min, fan: o.fan, standoff_mm: o.standoff_mm }).runAll();
  };

  /** Statistics of a finished deposit + reference comparison. */
  Lab.panelResults = function (dep) {
    var st = dep.stats(), b = dep.budget(), ref = Lab.reference();
    return {
      sprayed_mL: b.sprayed_mL, on_panel_mL: b.on_panel_mL, through_openings_mL: b.through_openings_mL, past_edge_mL: b.past_edge_mL,
      lost_mL: b.lost_mL, lost_pct: b.lost_percent,
      roi_mean_um_eq: st.roi_mean_um_eq, roi_p10_um_eq: st.roi_p10_um_eq, roi_p90_um_eq: st.roi_p90_um_eq, roi_cv: st.roi_cv,
      centre_mean_um_eq: st.centre_mean_um_eq, edge_mean_um_eq: st.edge_mean_um_eq,
      roi_mean_pct_of_reference: 100 * st.roi_mean_um_eq / ref.stats.roi_mean_um_eq,
      edge_mean_pct_of_reference: 100 * st.edge_mean_um_eq / ref.stats.edge_mean_um_eq,
      old_on_panel_mL: b.species_on_panel_mL.old, solvent_on_panel_mL: b.species_on_panel_mL.solvent
    };
  };
  /** Colour-change results of a finished line session. */
  Lab.lineResults = function (sess) {
    var sm = sess.spray ? sess.spray.summary : sess.line.summary(), c = sess.counters();
    return {
      first_pass: sm.first_pass_samples ? (sm.first_pass_PASS ? 'PASS' : 'FAIL') : 'no pass',
      peak_old_colour_pct: 100 * sm.first_pass_max_old_colour_frac, peak_solvent_pct: 100 * sm.first_pass_max_solvent_frac,
      peak_air_pct: 100 * sm.first_pass_max_air_frac,
      ratio_min: sm.first_pass_running_ratio_min, ratio_max: sm.first_pass_running_ratio_max,
      rejected_mL: sm.first_pass_rejected_mL,
      fresh_paint_to_waste_mL: c.fresh_waste_mL, solvent_used_mL: c.solvent_mL, old_colour_flushed_mL: c.old_flushed_mL,
      to_part_mL: c.to_part_mL, mass_residual_rel: sess.line.maxResid
    };
  };

  /** Delivered flow for a delivery setting (and optional fault restriction). */
  Lab.delivery = function (s, restriction) {
    var D = PL.delivery, base = { bore_mm: s.bore_mm, viscosity_cP: s.viscosity_cP, density_kg_m3: 1037, restriction: restriction || null };
    var r = s.mode === 'fixed_pressure' ? D.fixedPressure(Object.assign({ supply_dp_bar: s.supply_bar }, base)) : D.fixedFlow(Object.assign({ flow_mL_min: s.flow_mL_min }, base));
    return r;
  };
  /** Full-rule changeover duration at a bore (process seconds of whole steps). */
  Lab.ruleChangeover = function (bore) {
    var sch = C.scheduleFromRule('full', { bore_mm: bore }), t = 0, purge = 0, prime = 0;
    sch.forEach(function (p) { if (p.step === 'SPRAY_FIRST_PASS') return; var d = C.pyRound(p.dur_s / DT) * DT; t += d; if (p.step === 'FINAL_PURGE') purge += d; if (p.step === 'MIXED_FILL') prime += d; });
    return { changeover_s: t, purge_s: purge, prime_s: prime, z4_mL: C.z4Volume_mL(bore) };
  };
})();
