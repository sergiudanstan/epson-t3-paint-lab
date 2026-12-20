/* FabKit Paint-Lab-96 - colour change model (AUDIT §1).
 * One-to-one port of LC17/Route2/changeover.py (Zone, Doser, simulate, derive_times, build_phases,
 * acceptance) with the Booth84 FK480 overrides (Z4 from bore x 5575.93 mm, spray 90 mL/min).
 * 1-D radial-shell laminar transport, no CFD. Newtonian, equal viscosity, no diffusion.
 * Steppable: Line.step(cmd) advances one dt = 0.05 s with a live valve command.
 * Units: mL, mL/min, s, mm. Species order SP = [C1 new blue, C2 old grey, H hardener, S solvent, air].
 * Classic script: attaches to global PaintLab.changeover; module.exports in Node.
 */
(function (root) {
  'use strict';

  var SP = ['C1', 'C2', 'H', 'S', 'air'];
  var C1 = 0, C2 = 1, H = 2, S = 3, AIR = 4;
  var ZONES = ['Z1', 'Z2', 'Z3a', 'Z3b', 'Z4', 'Z5a', 'Z5b'];
  var VALVES = ['ACV_C1', 'ACV_C2', 'ACV_SOLV', 'DUMP_A', 'DVA', 'DVB', 'APV', 'SPV', 'GDV', 'BELL_TRIGGER'];
  var STEPS = ['COLOUR_PURGE_DUMP', 'COLOUR_FILL', 'FIRST_PURGE', 'CHOP', 'FINAL_PURGE', 'MIXED_FILL', 'SPRAY_FIRST_PASS'];
  var OLD = C2, NEW = C1;          // colour change C2 grey -> C1 blue

  /** Acceptance limits. ASSUMPTIONS (teaching values, basis 'assumed' in the inputs). Not measured. */
  var ACCEPTANCE_ASSUMED = {
    label: 'ASSUMPTION: teaching acceptance limits (inputs basis "assumed"), not measured',
    max_old_colour_frac_liquid: 0.005,   // 0.5 % old colour in the liquid at the bell
    max_solvent_frac_liquid: 0.01,       // 1 % solvent in the liquid at the bell
    max_air_frac: 0.01,                  // 1 % air in the bell stream
    ratio_tolerance_frac: 0.05,          // running A:B within +-5 % of 4:1
    ratio_window_mL: 50                  // running ratio over the last 50 mL through the bell
  };

  /** Process / transport constants (inputs_lc17_blue.json + Booth84 overrides). All 'assumed' unless noted. */
  var PROCESS = {
    dt_s: 0.05,
    mix_ratio_A_to_B: 4.0, dose_total_mL: 50.0, meter_K_mL_per_pulse: 0.119,
    spray_flow_mL_min: 32.0,             // Epson T3 mini-bell baseline flow
    solvent_purge_flow_mL_min: 600.0, colour_fill_flow_mL_min: 400.0, mixed_fill_flow_mL_min: 400.0,
    air_push_displacement_mL_min: 1200.0, bell_station_flow_mL_min: 300.0, first_pass_s: 12.0,
    n_radial_shells: 100, target_cell_volume_mL: 0.25,
    air_push_wall_film_frac: 0.08,       // ASSUMPTION
    chop_scrub_frac_per_cell_pass: 0.2,  // ASSUMPTION
    initial_mixed_fractions: [0, 0.8, 0.2, 0, 0]
  };
  var RULE = {
    stack_outlet_contamination_target_frac: 0.02, bell_feed_outlet_solvent_target_frac: 0.005,
    air_push_core_volumes: 1.0, chop_cycles: 3, chop_air_s: 0.6, chop_solvent_s: 0.6, margin_frac: 0.15,
    factors: [1.0, 3.9009]               // study.json rule: (final purge theta, mixed fill theta incl. margin)
  };
  /** Zone volumes (mL) at FK480; Z4 from the mixed-hose bore. */
  var VOLUMES_BASE_mL = { Z1: 8.69, Z2: 17.809, Z3a: 53.84, Z3b: 13.546, Z5a: 0.977, Z5b: 21.0309 };
  var MIXED_HOSE_LENGTH_mm = 3800.0;              // Epson T3 SCARA dress-pack routed centreline
  var DEFAULT_BORE_mm = 4.76;                     // assumed (3/16 in)
  /** Full reference split of FINAL_PURGE and MIXED_FILL (dump-valve leg : bell-feed leg), s. */
  var LEARNER_SPLIT = { purge: [19.2726, 17.1018], prime: [98.0616, 34.2035] };

  function round3(v) { return Math.round(v * 1000) / 1000; }
  /** Python round() (half to even) for the step count. */
  function pyRound(x) {
    var f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1; if (d < 0.5) return f;
    return (f % 2 === 0) ? f : f + 1;
  }

  function z4Volume_mL(bore_mm) { return round3(Math.PI / 4 * bore_mm * bore_mm * MIXED_HOSE_LENGTH_mm / 1000); }
  /** Zone volumes for a bore (mL). opts {bore_mm, overrides:{Zx: mL}} */
  function zoneVolumes(opts) {
    opts = opts || {};
    var v = {}, k;
    for (k in VOLUMES_BASE_mL) v[k] = VOLUMES_BASE_mL[k];
    v.Z4 = z4Volume_mL(opts.bore_mm == null ? DEFAULT_BORE_mm : opts.bore_mm);
    if (opts.overrides) for (k in opts.overrides) v[k] = +opts.overrides[k];
    return { Z1: v.Z1, Z2: v.Z2, Z3a: v.Z3a, Z3b: v.Z3b, Z4: v.Z4, Z5a: v.Z5a, Z5b: v.Z5b };
  }
  function nCellsFor(V, target) { return 16 * Math.min(8, Math.max(1, pyRound(V / (16 * target)))); }

  // ------------------------------------------------------------------ analytic laminar references
  function laminarRetained(th) { return th < 0.5 ? 1 - th : 1 / (4 * Math.max(th, 1e-12)); }
  function laminarOutletOld(th) { return th < 0.5 ? 1 : 1 / (4 * Math.pow(Math.max(th, 1e-12), 2)); }
  function thetaForOutlet(x) { return 1 / (2 * Math.sqrt(x)); }

  // ------------------------------------------------------------------ Zone
  /**
   * Pipe zone = N equal-area radial shells x Nx axial cells (ring buffer per shell) + 1 outlet hold-up cell per shell.
   * Cell storage r[((j*Nx)+p)*5 + s] (physical index p; logical L -> p = (head_j + L) % Nx).
   */
  function Zone(name, V, N, Nx, filmFrac, init, wellMixed) {
    this.name = name; this.V = +V; this.N = N; this.Nx = Nx; this.wellMixed = !!wellMixed;
    var j, s;
    var step = 1.0 / N, a = 1.0 / N;
    this.a = a;
    this.fLam = new Float64Array(N); this.fPlug = new Float64Array(N); this.fGas = new Float64Array(N);
    this.mFilm = pyRound(filmFrac * N);
    for (j = 0; j < N; j++) {
      var e0 = j * step, e1 = (j + 1 === N) ? 1.0 : (j + 1) * step;
      var sMid = 0.5 * (e0 + e1);
      this.fLam[j] = a * (2.0 * (1.0 - sMid));
      this.fPlug[j] = a;
      this.fGas[j] = j < N - this.mFilm ? a : 0;
    }
    var gs = 0; for (j = 0; j < N; j++) gs += this.fGas[j];
    for (j = 0; j < N; j++) this.fGas[j] /= gs;
    this.vcell = new Float64Array(N);
    for (j = 0; j < N; j++) this.vcell[j] = a * this.V / (Nx + 1);
    this.r = new Float64Array(N * Nx * 5);
    for (j = 0; j < N * Nx; j++) for (s = 0; s < 5; s++) this.r[j * 5 + s] = init[s];
    this.head = new Int32Array(N);
    this.bufVol = new Float64Array(N); this.bufSum = new Float64Array(N * 5);
    this.obVol = new Float64Array(N); this.obSum = new Float64Array(N * 5);
    for (j = 0; j < N; j++) { this.obVol[j] = this.vcell[j]; for (s = 0; s < 5; s++) this.obSum[j * 5 + s] = this.vcell[j] * init[s]; }
    this.newc = new Float64Array(N * 5); this.nArr = new Int32Array(N);
    this.mode = 'laminar';
    this.air = this.inventory()[AIR];
  }

  Zone.prototype.inventory = function (out) {
    out = out || new Float64Array(5);
    out.fill(0);
    var N = this.N, Nx = this.Nx, r = this.r, j, k, s;
    for (j = 0; j < N; j++) {
      var a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, base = j * Nx * 5;
      for (k = 0; k < Nx; k++) { var b = base + k * 5; a0 += r[b]; a1 += r[b + 1]; a2 += r[b + 2]; a3 += r[b + 3]; a4 += r[b + 4]; }
      var vc = this.vcell[j];
      out[0] += vc * a0; out[1] += vc * a1; out[2] += vc * a2; out[3] += vc * a3; out[4] += vc * a4;
    }
    for (j = 0; j < N; j++) for (s = 0; s < 5; s++) out[s] += this.bufSum[j * 5 + s];
    for (j = 0; j < N; j++) for (s = 0; s < 5; s++) out[s] += this.obSum[j * 5 + s];
    return out;
  };

  /** advance(vin[5] mL, gasDriven, scrub) -> out[5] mL (written into `out`). Exact port of Zone.advance. */
  Zone.prototype.advance = function (vin, gasDriven, scrub, out) {
    var N = this.N, Nx = this.Nx, j, s, k;
    out.fill(0);
    var tot = vin[0] + vin[1] + vin[2] + vin[3] + vin[4];
    if (tot <= 0) return out;
    var hasAir = this.air > 1e-6 * this.V;
    var inAir = vin[AIR] > 0.5 * tot;
    var mode;
    if (gasDriven && (hasAir || inAir) && this.mFilm > 0) mode = 'gas';
    else if (hasAir || inAir || this.wellMixed) mode = 'plug';
    else mode = 'laminar';
    this.mode = mode;
    var f = mode === 'laminar' ? this.fLam : (mode === 'gas' ? this.fGas : this.fPlug);
    var bufVol = this.bufVol, bufSum = this.bufSum, vcell = this.vcell, r = this.r, head = this.head;
    var obVol = this.obVol, obSum = this.obSum, newc = this.newc, nArr = this.nArr;
    var nmax = 0;
    for (j = 0; j < N; j++) {
      var fj = f[j];
      bufVol[j] += fj * tot;
      for (s = 0; s < 5; s++) bufSum[j * 5 + s] += fj * vin[s];
      var n = Math.floor(bufVol[j] / vcell[j] + 1e-9);
      nArr[j] = n; if (n > nmax) nmax = n;
    }
    if (nmax > 0) {
      for (j = 0; j < N; j++) {
        var bv = bufVol[j];
        for (s = 0; s < 5; s++) newc[j * 5 + s] = bv > 0 ? bufSum[j * 5 + s] / Math.max(bv, 1e-300) : 0;
      }
      for (j = 0; j < N; j++) {
        n = nArr[j];
        var vc = vcell[j], nn = Math.min(n, Nx), base = j * Nx * 5;
        if (nn > 0) {
          var h0 = head[j];
          var l0 = 0, l1 = 0, l2 = 0, l3 = 0, l4 = 0;
          for (k = 0; k < nn; k++) {
            var p = ((h0 - nn + k) % Nx + Nx) % Nx, b = base + p * 5;
            l0 += r[b] * vc; l1 += r[b + 1] * vc; l2 += r[b + 2] * vc; l3 += r[b + 3] * vc; l4 += r[b + 4] * vc;   // reduceat order
            r[b] = newc[j * 5]; r[b + 1] = newc[j * 5 + 1]; r[b + 2] = newc[j * 5 + 2]; r[b + 3] = newc[j * 5 + 3]; r[b + 4] = newc[j * 5 + 4];
          }
          obSum[j * 5] += l0; obSum[j * 5 + 1] += l1; obSum[j * 5 + 2] += l2; obSum[j * 5 + 3] += l3; obSum[j * 5 + 4] += l4;
          head[j] = ((h0 - nn) % Nx + Nx) % Nx;
        }
        var extra = Math.max(n - Nx, 0) * vc;
        if (extra > 0) for (s = 0; s < 5; s++) obSum[j * 5 + s] += extra * newc[j * 5 + s];
        obVol[j] += nn * vc + extra;
        if (n > 0) {
          var nv = n * vc;
          for (s = 0; s < 5; s++) bufSum[j * 5 + s] -= nv * newc[j * 5 + s];
          bufVol[j] -= nv;
        }
        if (bufVol[j] <= 1e-15) for (s = 0; s < 5; s++) bufSum[j * 5 + s] = 0;
        if (bufVol[j] < 0) bufVol[j] = 0;
      }
      if (mode === 'gas' && scrub > 0) this._filmExchange(1.0 - Math.pow(1.0 - scrub, nArr[0]));
    }
    for (j = 0; j < N; j++) {
      var e = Math.min(f[j] * tot, obVol[j]);
      var fr = obVol[j] > 1e-300 ? e / Math.max(obVol[j], 1e-300) : 0;
      for (s = 0; s < 5; s++) { var em = fr * obSum[j * 5 + s]; obSum[j * 5 + s] -= em; out[s] += em; }
      obVol[j] -= e;
    }
    if (this.wellMixed && !hasAir && !inAir) {
      var m = [0, 0, 0, 0, 0], vs = 0;
      for (j = 0; j < N; j++) {
        var bb = j * Nx * 5, q0 = 0, q1 = 0, q2 = 0, q3 = 0, q4 = 0;
        for (k = 0; k < Nx; k++) { var c = bb + k * 5; q0 += r[c]; q1 += r[c + 1]; q2 += r[c + 2]; q3 += r[c + 3]; q4 += r[c + 4]; }
        m[0] += vcell[j] * q0; m[1] += vcell[j] * q1; m[2] += vcell[j] * q2; m[3] += vcell[j] * q3; m[4] += vcell[j] * q4;
        vs += vcell[j];
      }
      var dn = vs * Nx;
      for (s = 0; s < 5; s++) m[s] /= dn;
      for (k = 0; k < N * Nx; k++) { var d = k * 5; r[d] = m[0]; r[d + 1] = m[1]; r[d + 2] = m[2]; r[d + 3] = m[3]; r[d + 4] = m[4]; }
    }
    this.air += vin[AIR] - out[AIR];
    return out;
  };

  /** ASSUMED chop scrub: liquid swap between wall-film shells and core liquid in the same axial cell. */
  Zone.prototype._filmExchange = function (eps) {
    var N = this.N, Nx = this.Nx, nf = N - this.mFilm, r = this.r, vcell = this.vcell, head = this.head;
    var L, j, s, any = false;
    var cn = new Float64Array(4), fn = new Float64Array(4);
    var Lc, Lf, X, p, b, liq;
    for (L = 0; L < Nx; L++) {
      Lc = 0; Lf = 0; cn.fill(0); fn.fill(0);
      for (j = 0; j < N; j++) {
        p = (head[j] + L) % Nx; b = (j * Nx + p) * 5;
        liq = r[b] + r[b + 1] + r[b + 2] + r[b + 3];
        var lv = vcell[j] * liq;
        if (j < nf) { Lc += lv; for (s = 0; s < 4; s++) cn[s] += vcell[j] * r[b + s]; }
        else { Lf += lv; for (s = 0; s < 4; s++) fn[s] += vcell[j] * r[b + s]; }
      }
      X = eps * Math.min(Lc, Lf);
      if (!(Lc > 1e-12 && Lf > 1e-12 && X > 0)) continue;
      any = true;
      for (s = 0; s < 4; s++) { cn[s] /= Math.max(Lc, 1e-300); fn[s] /= Math.max(Lf, 1e-300); }
      var kc = X / Math.max(Lc, 1e-300), kf = X / Math.max(Lf, 1e-300);
      for (j = 0; j < N; j++) {
        p = (head[j] + L) % Nx; b = (j * Nx + p) * 5;
        liq = r[b] + r[b + 1] + r[b + 2] + r[b + 3];
        var lvj = vcell[j] * liq;
        var coef = (j < nf ? kc : kf) * lvj / vcell[j];
        var nrm = j < nf ? fn : cn;
        for (s = 0; s < 4; s++) {
          var own = liq > 1e-15 ? r[b + s] / Math.max(liq, 1e-300) : 0;
          r[b + s] += coef * (nrm[s] - own);
        }
      }
    }
    return any;
  };

  /** Cross-section-average composition along the zone (inlet first), resampled to `bins` (default 16). Array of [5]. */
  Zone.prototype.profile = function (bins) {
    bins = bins || 16;
    var N = this.N, Nx = this.Nx, r = this.r, j, L, s;
    var m = new Float64Array(Nx * 5);
    for (j = 0; j < N; j++) {
      var h = this.head[j];
      for (L = 0; L < Nx; L++) { var b = (j * Nx + (h + L) % Nx) * 5; for (s = 0; s < 5; s++) m[L * 5 + s] += this.a * r[b + s]; }
    }
    var out = [];
    for (var q = 0; q < bins; q++) {
      var lo = Math.floor(q * Nx / bins), hi = Math.floor((q + 1) * Nx / bins), v = [0, 0, 0, 0, 0];
      if (hi <= lo) hi = lo + 1;
      for (L = lo; L < hi; L++) for (s = 0; s < 5; s++) v[s] += m[L * 5 + s];
      for (s = 0; s < 5; s++) v[s] /= (hi - lo);
      out.push(v);
    }
    return out;
  };

  // ------------------------------------------------------------------ Doser
  function Doser(ratio, dose, K) {
    this.K = K;
    this.pA = pyRound(dose * ratio / (1 + ratio) / K);
    this.pB = pyRound(dose / (1 + ratio) / K);
    this.tA = this.pA * K; this.tB = this.pB * K;
    this.phase = 'A'; this.done = 0; this.cumA = 0; this.cumB = 0;
  }
  Doser.prototype.take = function (q) {
    var qa = 0, qb = 0;
    while (q > 1e-15) {
      var tgt = this.phase === 'A' ? this.tA : this.tB;
      var d = Math.min(q, tgt - this.done);
      if (this.phase === 'A') qa += d; else qb += d;
      this.done += d; q -= d;
      if (this.done >= tgt - 1e-12) { this.phase = this.phase === 'A' ? 'B' : 'A'; this.done = 0; }
    }
    this.cumA += qa; this.cumB += qb;
    return [qa, qb];
  };
  Doser.prototype.pulses = function () { return [Math.floor(this.cumA / this.K + 1e-9), Math.floor(this.cumB / this.K + 1e-9)]; };

  // ------------------------------------------------------------------ schedules
  /** derive_times port. opts {bore_mm | volumes, factors:[theta_fp, theta_mf], naive} -> times (s). */
  function deriveTimes(opts) {
    opts = opts || {};
    var v = opts.volumes || zoneVolumes(opts);
    var p = PROCESS, br = RULE;
    var fct = opts.factors || br.factors, thFp = fct[0], thMf = fct[1];
    var Vd = v.Z3a + v.Z3b + v.Z4 + v.Z5a;
    var Qs = p.solvent_purge_flow_mL_min / 60, Qcf = p.colour_fill_flow_mL_min / 60, Qmf = p.mixed_fill_flow_mL_min / 60;
    var Qa = p.air_push_displacement_mL_min / 60, Qb = p.bell_station_flow_mL_min / 60;
    var phi = pyRound(p.air_push_wall_film_frac * p.n_radial_shells) / p.n_radial_shells;
    var t;
    if (opts.naive) {
      t = { colour_purge_s: v.Z1 / Qs, colour_fill_s: v.Z1 / Qcf, first_purge_s: Vd / Qa, first_purge_bell_s: v.Z5b / Qa,
            final_purge_s: Vd / Qs, final_purge_bell_s: v.Z5b / Qs, mixed_fill_s: Vd / Qmf, mixed_fill_bell_s: v.Z5b / Qb };
    } else {
      var k = 1.0 + br.margin_frac;
      var thSt = thetaForOutlet(br.stack_outlet_contamination_target_frac), thBf = thetaForOutlet(br.bell_feed_outlet_solvent_target_frac);
      var core = br.air_push_core_volumes * (1 - phi);
      t = { colour_purge_s: k * thSt * v.Z1 / Qs, colour_fill_s: k * thSt * v.Z1 / Qcf,
            first_purge_s: k * core * Vd / Qa, first_purge_bell_s: k * core * v.Z5b / Qa,
            final_purge_s: k * thFp * Vd / Qs, final_purge_bell_s: k * thBf * v.Z5b / Qs,
            mixed_fill_s: thMf * Vd / Qmf, mixed_fill_bell_s: k * thBf * v.Z5b / Qb };
    }
    t.chop_cycles = br.chop_cycles; t.chop_air_s = br.chop_air_s; t.chop_solvent_s = br.chop_solvent_s;
    t.spray_s = p.first_pass_s;
    return t;
  }

  /** build_phases port. times from deriveTimes -> schedule (array of phases). */
  function buildPhases(t, opts) {
    opts = opts || {};
    var p = PROCESS;
    var Qs = p.solvent_purge_flow_mL_min, Qcf = p.colour_fill_flow_mL_min, Qmf = p.mixed_fill_flow_mL_min;
    var Qa = p.air_push_displacement_mL_min, Qb = p.bell_station_flow_mL_min;
    var Qsp = opts.spray_flow_mL_min == null ? p.spray_flow_mL_min : opts.spray_flow_mL_min;
    function ph(step, sub, dur, valves, Q, driver, src, outlet) {
      return { step: step, sub: sub, dur_s: dur, valves: valves, Q_mL_min: Q, driver: driver, src: src, outlet: outlet };
    }
    var out = [
      ph('COLOUR_PURGE_DUMP', 'stack_solvent_to_dumpA', t.colour_purge_s, ['ACV_SOLV', 'DUMP_A'], Qs, 'stack', 'S', 'dumpA'),
      ph('COLOUR_FILL', 'new_colour_C1_to_dumpA', t.colour_fill_s, ['ACV_C1', 'DUMP_A'], Qcf, 'stack', 'C1', 'dumpA'),
      ph('FIRST_PURGE', 'air_to_GDV', t.first_purge_s, ['APV', 'GDV'], Qa, 'purge', 'air', 'gdv'),
      ph('FIRST_PURGE', 'air_through_bell_feed', t.first_purge_bell_s, ['APV', 'BELL_TRIGGER'], Qa, 'purge', 'air', 'station')
    ];
    for (var i = 0; i < t.chop_cycles; i++) {
      out.push(ph('CHOP', 'chop_air', t.chop_air_s, ['APV', 'GDV'], Qa, 'purge', 'air', 'gdv'));
      out.push(ph('CHOP', 'chop_solvent', t.chop_solvent_s, ['SPV', 'GDV'], Qs, 'purge', 'S', 'gdv'));
    }
    out.push(ph('FINAL_PURGE', 'solvent_to_GDV', t.final_purge_s, ['SPV', 'GDV'], Qs, 'purge', 'S', 'gdv'));
    out.push(ph('FINAL_PURGE', 'solvent_through_bell_feed', t.final_purge_bell_s, ['SPV', 'BELL_TRIGGER'], Qs, 'purge', 'S', 'station'));
    out.push(ph('MIXED_FILL', 'dose_to_GDV', t.mixed_fill_s, ['ACV_C1', 'GDV'], Qmf, 'dose', 'C1', 'gdv'));
    out.push(ph('MIXED_FILL', 'dose_through_bell_feed', t.mixed_fill_bell_s, ['ACV_C1', 'BELL_TRIGGER'], Qb, 'dose', 'C1', 'station'));
    out.push(ph('SPRAY_FIRST_PASS', 'spray_on_part', t.spray_s, ['ACV_C1', 'BELL_TRIGGER'], Qsp, 'dose', 'C1', 'part'));
    return out;
  }

  /** Saved cases. kind 'short' (naive one-line-volume rule) or 'full' (factor rule 1.0 / 3.9009). opts {bore_mm, spray_flow_mL_min} */
  function scheduleFromRule(kind, opts) {
    opts = opts || {};
    if (kind !== 'short' && kind !== 'full') throw new Error("kind must be 'short' or 'full'");
    var t = deriveTimes({ bore_mm: opts.bore_mm, volumes: opts.volumes, naive: kind === 'short' });
    return withMeta(buildPhases(t, opts), opts, kind);
  }

  /**
   * Learner schedule. purge_s = total FINAL_PURGE time, prime_s = total MIXED_FILL time (s), split dump-valve : bell-feed
   * in the full-reference proportion 19.2726 : 17.1018 and 98.0616 : 34.2035. Earlier steps keep the full rule durations
   * (at the chosen bore; at 4.76 mm these are the reference durations).
   */
  function scheduleFromLearner(o) {
    o = o || {};
    var t = deriveTimes({ bore_mm: o.bore_mm, volumes: o.volumes });
    var P = LEARNER_SPLIT;
    var ps = Math.max(0, +o.purge_s), pr = Math.max(0, +o.prime_s);
    t.final_purge_s = ps * P.purge[0] / (P.purge[0] + P.purge[1]);
    t.final_purge_bell_s = ps * P.purge[1] / (P.purge[0] + P.purge[1]);
    t.mixed_fill_s = pr * P.prime[0] / (P.prime[0] + P.prime[1]);
    t.mixed_fill_bell_s = pr * P.prime[1] / (P.prime[0] + P.prime[1]);
    return withMeta(buildPhases(t, o), o, 'learner');
  }

  /** Attach the line geometry the schedule was derived for (runSchedule uses it unless opts override). */
  function withMeta(phases, o, kind) {
    Object.defineProperty(phases, 'meta', { value: { kind: kind, bore_mm: o.bore_mm == null ? DEFAULT_BORE_mm : o.bore_mm, volumes: o.volumes || null }, enumerable: false });
    return phases;
  }

  /** Valve set implied by a live command (DVA/DVB are added by the doser while dosing). */
  function valvesFor(cmd) {
    var d = cmd.driver, s = cmd.src, o = cmd.outlet;
    if (d === 'idle') return [];
    if (d === 'stack') return [s === 'S' ? 'ACV_SOLV' : 'ACV_' + s, 'DUMP_A'];
    var out = o === 'gdv' ? 'GDV' : 'BELL_TRIGGER';
    if (d === 'purge') return [s === 'air' ? 'APV' : 'SPV', out];
    return ['ACV_C1', out];
  }

  // ------------------------------------------------------------------ Line (steppable simulator)
  /**
   * new Line(opts) opts {bore_mm=4.76, volumes, n_shells=100, residual_every=1}
   * step(cmd) cmd {driver:'stack'|'purge'|'dose'|'idle', src:'S'|'C1'|'air', outlet:'dumpA'|'gdv'|'station'|'part', Q_mL_min, step?, sub?, valves?}
   */
  function Line(opts) {
    opts = opts || {};
    var p = PROCESS;
    this.volumes = opts.volumes || zoneVolumes(opts);
    this.bore_mm = opts.bore_mm == null ? DEFAULT_BORE_mm : opts.bore_mm;
    this.dt = p.dt_s;
    this.N = opts.n_shells || p.n_radial_shells;
    this.residualEvery = opts.residual_every == null ? 1 : opts.residual_every;
    this.scrub = p.chop_scrub_frac_per_cell_pass;
    var a0 = [0, 1, 0, 0, 0];                 // A side = old colour C2
    var mixed0 = p.initial_mixed_fractions;
    this.Z = {};
    for (var i = 0; i < ZONES.length; i++) {
      var k = ZONES[i], V = this.volumes[k];
      this.Z[k] = new Zone(k, V, this.N, nCellsFor(V, p.target_cell_volume_mL), p.air_push_wall_film_frac,
        (k === 'Z1' || k === 'Z2') ? a0 : mixed0, k === 'Z3a');
    }
    this.doser = new Doser(p.mix_ratio_A_to_B, p.dose_total_mL, p.meter_K_mL_per_pulse);
    this.ratio = p.mix_ratio_A_to_B;
    this.initInv = this.inventoryTotal();
    this.injected = new Float64Array(5); this.waste = new Float64Array(5); this.part = new Float64Array(5);
    this.wasteBy = { dumpA: new Float64Array(5), gdv: new Float64Array(5), station: new Float64Array(5) };
    this.bellCumV = new Float64Array(8192); this.bellCumS = new Float64Array(8192 * 5); this.nb = 0;
    this.events = [];                          // bell samples {t_s, accepted, outlet, vec, old, solv, air, r_run, r_inst, r_int, k}
    this.t = 0; this.k = 0; this.maxResid = 0; this.lastResid = 0;
    this._tmp = [new Float64Array(5), new Float64Array(5), new Float64Array(5), new Float64Array(5), new Float64Array(5),
      new Float64Array(5), new Float64Array(5), new Float64Array(5), new Float64Array(5)];
  }

  Line.prototype.inventoryTotal = function () {
    var tot = new Float64Array(5), tmp = new Float64Array(5);
    for (var i = 0; i < ZONES.length; i++) { this.Z[ZONES[i]].inventory(tmp); for (var s = 0; s < 5; s++) tot[s] += tmp[s]; }
    return tot;
  };

  /** Relative mass residual max_s |init + injected - (inventory + waste + part)| / max(1, sum(init+injected)). */
  Line.prototype.massResidual = function () {
    var inv = this.inventoryTotal(), m = 0, sc = 0, s;
    for (s = 0; s < 5; s++) sc += this.initInv[s] + this.injected[s];
    sc = Math.max(1, sc);
    for (s = 0; s < 5; s++) m = Math.max(m, Math.abs(this.initInv[s] + this.injected[s] - (inv[s] + this.waste[s] + this.part[s])));
    this.lastResid = m / sc;
    if (this.lastResid > this.maxResid) this.maxResid = this.lastResid;
    return this.lastResid;
  };

  function grow(a, n) { var b = new Float64Array(n); b.set(a); return b; }

  /** Advance one dt (0.05 s). Returns the step state (see MODEL_API.md). */
  Line.prototype.step = function (cmd) {
    cmd = cmd || { driver: 'idle' };
    var Z = this.Z, T = this._tmp, s, i;
    var driver = cmd.driver || 'idle', src = cmd.src, outlet = cmd.outlet;
    var Q = cmd.Q_mL_min == null ? 0 : +cmd.Q_mL_min;
    var q = Q / 60.0 * this.dt;
    var valves = (cmd.valves || valvesFor(cmd)).slice();
    var bell = null, rInt = NaN;
    var gas = driver === 'purge' && src === 'air';
    var scrub = this.scrub;
    if (driver !== 'idle' && q > 0) {
      var srcIdx = SP.indexOf(src);
      if (driver === 'stack') {
        var vin = T[0]; vin.fill(0); vin[srcIdx] = q;
        for (s = 0; s < 5; s++) this.injected[s] += vin[s];
        var o = Z.Z1.advance(vin, false, scrub, T[1]);
        for (s = 0; s < 5; s++) { this.waste[s] += o[s]; this.wasteBy.dumpA[s] += o[s]; }
      } else {
        var vin3 = T[2]; vin3.fill(0);
        if (driver === 'purge') {
          vin3[srcIdx] = q;
          for (s = 0; s < 5; s++) this.injected[s] += vin3[s];
        } else if (driver === 'dose') {
          var ab = this.doser.take(q), qa = ab[0], qb = ab[1];
          if (qa > 0 && valves.indexOf('DVA') < 0) valves.push('DVA');
          if (qb > 0 && valves.indexOf('DVB') < 0) valves.push('DVB');
          var va = T[0]; va.fill(0); va[NEW] = qa;
          this.injected[NEW] += qa; this.injected[H] += qb;
          var o1 = Z.Z1.advance(va, false, scrub, T[1]);
          var o2 = Z.Z2.advance(o1, false, scrub, T[3]);
          for (s = 0; s < 5; s++) vin3[s] = o2[s];
          vin3[H] += qb;
          rInt = vin3[H] > 0 ? (vin3[C1] + vin3[C2]) / vin3[H] : Infinity;
        } else throw new Error('unknown driver ' + driver);
        var cur = vin3, bufs = [T[4], T[5], T[6], T[7]], zs = ['Z3a', 'Z3b', 'Z4', 'Z5a'];
        for (i = 0; i < 4; i++) cur = Z[zs[i]].advance(cur, gas, scrub, bufs[i]);
        if (outlet === 'gdv') {
          for (s = 0; s < 5; s++) { this.waste[s] += cur[s]; this.wasteBy.gdv[s] += cur[s]; }
        } else {
          bell = Z.Z5b.advance(cur, gas, scrub, T[8]);
          if (outlet === 'part') for (s = 0; s < 5; s++) this.part[s] += bell[s];
          else for (s = 0; s < 5; s++) { this.waste[s] += bell[s]; this.wasteBy.station[s] += bell[s]; }
        }
      }
    }
    this.t += this.dt; this.k += 1;
    if (this.residualEvery > 0 && (this.k % this.residualEvery === 0 || cmd._lastOfPhase)) this.massResidual();
    // bell stream acceptance
    var A = ACCEPTANCE_ASSUMED, res = null;
    var bsum = bell ? bell[0] + bell[1] + bell[2] + bell[3] + bell[4] : 0;
    if (bell && bsum > 1e-12) {
      this.nb += 1;
      if (this.nb >= this.bellCumV.length) { this.bellCumV = grow(this.bellCumV, this.bellCumV.length * 2); this.bellCumS = grow(this.bellCumS, this.bellCumS.length * 2); }
      var nb = this.nb, cv = this.bellCumV, cs = this.bellCumS;
      cv[nb] = cv[nb - 1] + bsum;
      for (s = 0; s < 5; s++) cs[nb * 5 + s] = cs[(nb - 1) * 5 + s] + bell[s];
      var liq = bell[0] + bell[1] + bell[2] + bell[3];
      var oldL = liq > 0 ? bell[OLD] / liq : 1, solvL = liq > 0 ? bell[S] / liq : 1, airF = bell[AIR] / bsum;
      var rInst = bell[H] > 0 ? (bell[C1] + bell[C2]) / bell[H] : Infinity;
      // searchsorted(side='right') - 1 on cv[0..nb] for cv[nb] - window
      var target = cv[nb] - A.ratio_window_mL, lo = 0, hi = nb + 1;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (cv[mid] <= target) lo = mid + 1; else hi = mid; }
      var li = Math.max(lo - 1, 0);
      var wC = cs[nb * 5 + C1] - cs[li * 5 + C1], wO = cs[nb * 5 + C2] - cs[li * 5 + C2], wH = cs[nb * 5 + H] - cs[li * 5 + H];
      var rRun = wH > 0 ? (wC + wO) / wH : Infinity;
      var okOld = oldL < A.max_old_colour_frac_liquid, okS = solvL < A.max_solvent_frac_liquid, okA = airF < A.max_air_frac;
      var okR = Math.abs(rRun / this.ratio - 1) <= A.ratio_tolerance_frac;
      var acc = okOld && okS && okA && okR;
      var fr = [bell[0] / bsum, bell[1] / bsum, bell[2] / bsum, bell[3] / bsum, bell[4] / bsum];
      this.events.push({ t_s: this.t, k: this.k, accepted: acc, outlet: outlet, vec: [bell[0], bell[1], bell[2], bell[3], bell[4]],
        old: oldL, solv: solvL, air: airF, r_run: rRun, r_inst: rInst, r_int: rInt, step: cmd.step || 'LIVE' });
      res = { vol_mL: bsum, frac: { C1: fr[0], C2: fr[1], H: fr[2], S: fr[3], air: fr[4] },
              old_colour_frac_liquid: oldL, solvent_frac_liquid: solvL, air_frac: airF,
              ratio_inst: rInst, ratio_running: rRun,
              flags: { old_ok: okOld, solvent_ok: okS, air_ok: okA, ratio_ok: okR, accepted: acc } };
    }
    var mp = this.doser.pulses();
    return {
      k: this.k, t_s: this.t, step: cmd.step || 'LIVE', sub: cmd.sub || '', driver: driver, src: src || null, outlet: outlet || null,
      Q_mL_min: Q, valves: valves, ratio_inst_integrator_inlet: rInt, bell: res,
      waste_mL: arr5(this.waste), waste_by_outlet_mL: { dumpA: arr5(this.wasteBy.dumpA), gdv: arr5(this.wasteBy.gdv), station: arr5(this.wasteBy.station) },
      to_part_mL: arr5(this.part), injected_mL: arr5(this.injected), meter_pulses: { MA: mp[0], MB: mp[1] },
      mass_residual_rel: this.lastResid
    };
  };
  function arr5(a) { return { C1: a[0], C2: a[1], H: a[2], S: a[3], air: a[4] }; }

  /** Composition profile of one zone (cross-section average, inlet first) in `bins` bins: [[C1,C2,H,S,air], ...]. */
  Line.prototype.profile = function (zone, bins) { return this.Z[zone].profile(bins || 16); };
  /** All zones: {Z1: profile, ...} */
  Line.prototype.profiles = function (bins) { var o = {}; for (var i = 0; i < ZONES.length; i++) o[ZONES[i]] = this.profile(ZONES[i], bins); return o; };
  /** Retained mL per zone per species. */
  Line.prototype.zoneInventory = function () {
    var o = {};
    for (var i = 0; i < ZONES.length; i++) o[ZONES[i]] = arr5(this.Z[ZONES[i]].inventory());
    return o;
  };

  /**
   * Acceptance summary over events so far (same definitions as changeover.py):
   * time_to_accept_s = start of the final unbroken run of accepted bell samples; first pass = samples with outlet 'part'.
   */
  Line.prototype.summary = function (stepBounds) {
    var ev = this.events, dt = this.dt, i, accT = null;
    for (i = ev.length - 1; i >= 0; i--) { if (!ev[i].accepted) break; accT = ev[i].t_s - dt; }
    var fp = ev.filter(function (e) { return e.outlet === 'part'; });
    var fpv = [0, 0, 0, 0, 0], rej = 0;
    fp.forEach(function (e) { for (var s = 0; s < 5; s++) fpv[s] += e.vec[s]; if (!e.accepted) rej += e.vec[0] + e.vec[1] + e.vec[2] + e.vec[3] + e.vec[4]; });
    function worst(key) { return fp.length ? Math.max.apply(null, fp.map(function (e) { return e[key]; })) : NaN; }
    function least(key) { return fp.length ? Math.min.apply(null, fp.map(function (e) { return e[key]; })) : null; }
    var self = this;
    var out = {
      colour_change: 'C2 -> C1',
      first_pass_PASS: fp.length > 0 && fp.every(function (e) { return e.accepted; }),
      first_pass_samples: fp.length,
      first_pass_mL: fpv[0] + fpv[1] + fpv[2] + fpv[3] + fpv[4],
      first_pass_old_colour_mL: fpv[OLD], first_pass_solvent_mL: fpv[S],
      first_pass_max_old_colour_frac: worst('old'), first_pass_max_solvent_frac: worst('solv'), first_pass_max_air_frac: worst('air'),
      first_pass_running_ratio_min: least('r_run'), first_pass_running_ratio_max: fp.length ? worst('r_run') : null,
      first_pass_rejected_mL: rej,
      time_to_accept_s: accT,
      waste_mL: arr5(this.waste),
      waste_by_outlet_mL: { dumpA: arr5(this.wasteBy.dumpA), gdv: arr5(this.wasteBy.gdv), station: arr5(this.wasteBy.station) },
      to_part_mL: arr5(this.part), injected_mL: arr5(this.injected), initial_inventory_mL: arr5(this.initInv),
      solvent_used_mL: this.injected[S], new_paint_wasted_mL: this.waste[NEW] + this.waste[H],
      old_colour_flushed_mL: this.waste[OLD], max_rel_mass_residual: this.maxResid,
      end_s: this.t,
      dose_targets: { A_pulses: this.doser.pA, B_pulses: this.doser.pB, A_mL: this.doser.tA, B_mL: this.doser.tB },
      acceptance_limits: ACCEPTANCE_ASSUMED
    };
    if (stepBounds && stepBounds.length >= 2) {
      out.step_windows_s = stepBounds;
      out.changeover_end_s = stepBounds[stepBounds.length - 2].t_end_s;
    }
    void self;
    return out;
  };

  /**
   * Run a whole schedule. opts {bore_mm, volumes, n_shells, residual_every=10, onStep(state, phase, i, ns)}
   * Returns {summary, step_bounds, line}
   */
  function runSchedule(schedule, opts) {
    opts = opts || {};
    var meta = schedule.meta || {};
    var line = opts.line || new Line({ bore_mm: opts.bore_mm != null ? opts.bore_mm : meta.bore_mm, volumes: opts.volumes || meta.volumes || undefined, n_shells: opts.n_shells,
      residual_every: opts.residual_every == null ? 10 : opts.residual_every });
    var bounds = [], dt = line.dt;
    for (var pi = 0; pi < schedule.length; pi++) {
      var ph = schedule[pi], ns = Math.max(0, pyRound(ph.dur_s / dt));
      var t0 = line.t, tStart = line.k * dt;   // nominal start
      var cmd = { driver: ph.driver, src: ph.src, outlet: ph.outlet, Q_mL_min: ph.Q_mL_min, valves: ph.valves, step: ph.step, sub: ph.sub };
      for (var i = 0; i < ns; i++) {
        cmd._lastOfPhase = (i === ns - 1);
        var st = line.step(cmd);
        if (opts.onStep) opts.onStep(st, ph, i, ns);
      }
      bounds.push({ step: ph.step, substep: ph.sub, t_start_s: round3(t0), t_end_s: round3(line.t), n_steps: ns });
      void tStart;
    }
    line.massResidual();
    return { summary: line.summary(bounds), step_bounds: bounds, line: line };
  }

  var api = {
    SP: SP, ZONES: ZONES, VALVES: VALVES, STEPS: STEPS, ACCEPTANCE_ASSUMED: ACCEPTANCE_ASSUMED, PROCESS: PROCESS, RULE: RULE,
    VOLUMES_BASE_mL: VOLUMES_BASE_mL, MIXED_HOSE_LENGTH_mm: MIXED_HOSE_LENGTH_mm, DEFAULT_BORE_mm: DEFAULT_BORE_mm,
    LEARNER_SPLIT: LEARNER_SPLIT,
    z4Volume_mL: z4Volume_mL, zoneVolumes: zoneVolumes, nCellsFor: nCellsFor,
    laminarRetained: laminarRetained, laminarOutletOld: laminarOutletOld, thetaForOutlet: thetaForOutlet,
    Zone: Zone, Doser: Doser, Line: Line, createLine: function (o) { return new Line(o); },
    deriveTimes: deriveTimes, buildPhases: buildPhases, scheduleFromRule: scheduleFromRule, scheduleFromLearner: scheduleFromLearner,
    valvesFor: valvesFor, runSchedule: runSchedule, pyRound: pyRound
  };
  root.PaintLab = root.PaintLab || {};
  root.PaintLab.changeover = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
