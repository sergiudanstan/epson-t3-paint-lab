/* FabKit Paint-Lab-96 - maintenance / health model (AUDIT §7).
 * Shaping-air ring: 40 axial bores d 2.8 mm on R = 40 mm, first at 4.5 deg, every 9 deg (Health91/check.py).
 * Geometry only: open area, open-area centroid offset, flow ratio at fixed flux, flux ratio at fixed flow.
 * No plume shift, defect, clogging time or maintenance interval is predicted (none exists in the sources).
 * Fault scenarios for the maintenance experiment: 'restriction' (paint-line series restriction = NEW MODEL
 * EXTENSION via delivery.js), 'blocked_ports' (N adjacent ports), 'none'. Scenario sizes are teaching assumptions.
 * Classic script: attaches to global PaintLab.health; module.exports in Node.
 */
(function (root) {
  'use strict';
  var D = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./delivery.js') : root.PaintLab.delivery;

  var RING = { n_ports: 40, radius_mm: 40, bore_r_mm: 1.4, phase_deg: 4.5, pitch_deg: 9, bore_length_mm: 12 };

  /** Port centres [{port (1-based), angle_deg, x_mm, y_mm}] in the bell_base frame. */
  function ports() {
    var out = [];
    for (var i = 0; i < RING.n_ports; i++) {
      var a = RING.phase_deg + i * 360 / RING.n_ports, r = a * Math.PI / 180;
      out.push({ port: i + 1, angle_deg: a, x_mm: RING.radius_mm * Math.cos(r), y_mm: RING.radius_mm * Math.sin(r) });
    }
    return out;
  }

  /**
   * Ring state for a set of blocked ports (0-based indices).
   * Returns {closed_count, open_count, open_mm2, mass_flow_ratio_if_flux_fixed, mass_flux_ratio_if_flow_fixed, centroid_offset_mm}
   */
  function ringState(blocked) {
    blocked = blocked || [];
    var P = ports(), set = {}, i, sx = 0, sy = 0, n = 0;
    for (i = 0; i < blocked.length; i++) set[blocked[i]] = true;
    for (i = 0; i < P.length; i++) if (!set[i]) { sx += P[i].x_mm; sy += P[i].y_mm; n++; }
    var f = n / RING.n_ports;
    return {
      closed_count: RING.n_ports - n, open_count: n,
      open_mm2: n * Math.PI * RING.bore_r_mm * RING.bore_r_mm,
      mass_flow_ratio_if_flux_fixed: f,
      mass_flux_ratio_if_flow_fixed: n > 0 ? 1 / f : Infinity,
      centroid_offset_mm: n > 0 ? (function (c) { return c < 1e-9 ? 0 : c; })(Math.hypot(sx / n, sy / n)) : NaN
    };
  }

  /** Health91 synthetic two-reading classifier (illustrative error bound 0.01 is assumed). */
  function classify(pairs, comparable, error) {
    if (!comparable) return 'incomparable';
    var def = pairs.map(function (p) { return p[0] - p[1] > 2 * error + 1e-12; });
    if (def.every(Boolean)) return 'repeat_deficit_cause_unknown';
    if (def.some(Boolean)) return 'inconsistent';
    return 'unresolved';
  }

  /** Teaching assumptions for the fault sizes (not from any study). */
  var FAULT_DEFAULTS = {
    restriction: { length_mm: 40, bore_mm: 1.6, label: 'teaching assumption: partly blocked fitting modelled as 40 mm of 1.6 mm bore (NEW MODEL EXTENSION)' },
    blocked_ports: { n: 4, start: 0, label: 'teaching assumption: N adjacent shaping-air ports blocked' }
  };

  /** Make a fault. kind 'restriction' {length_mm, bore_mm} | 'blocked_ports' {n, start} | 'none'. */
  function makeFault(kind, o) {
    o = o || {};
    if (kind === 'restriction') {
      var r = FAULT_DEFAULTS.restriction;
      return { kind: kind, restriction: { length_mm: o.length_mm == null ? r.length_mm : o.length_mm, bore_mm: o.bore_mm == null ? r.bore_mm : o.bore_mm }, blocked: [], label: r.label };
    }
    if (kind === 'blocked_ports') {
      var n = o.n == null ? FAULT_DEFAULTS.blocked_ports.n : o.n, st = o.start == null ? 0 : o.start, b = [];
      for (var i = 0; i < n; i++) b.push((st + i) % RING.n_ports);
      return { kind: kind, restriction: null, blocked: b, label: FAULT_DEFAULTS.blocked_ports.label };
    }
    if (kind === 'none') return { kind: 'none', restriction: null, blocked: [], label: 'no fault' };
    throw new Error('unknown fault kind ' + kind);
  }

  /** Deterministic hidden scenario from an integer seed (uniform over the three kinds; port start and N vary). */
  function randomFault(seed) {
    var s = Math.imul((seed >>> 0) ^ 0x9E3779B9, 0x85EBCA6B) >>> 0; s = (s ^ (s >>> 13)) >>> 0; if (!s) s = 1;
    function rnd() { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }
    rnd(); rnd(); rnd();
    var u = rnd(), kinds = ['restriction', 'blocked_ports', 'none'];
    var kind = kinds[Math.min(2, Math.floor(u * 3))];
    if (kind === 'blocked_ports') return makeFault(kind, { n: 2 + Math.floor(rnd() * 7), start: Math.floor(rnd() * 40) });
    return makeFault(kind);
  }

  /**
   * Readings available to the learner for a (hidden) fault.
   * opts {delivery_mode:'fixed_flow'|'fixed_pressure', flow_mL_min=90, bore_mm=4.76, viscosity_cP=40, supply_dp_bar (fixed_pressure;
   *       default = clean-line drop at flow_mL_min), inspected=false}
   * Returns {paint_supply_pressure_bar, paint_flow_mL_min, shaping_air_flow_ratio, air_ring_centroid_offset_mm|null, ...}
   */
  function readings(fault, opts) {
    opts = opts || {};
    fault = fault || makeFault('none');
    var mode = opts.delivery_mode || 'fixed_flow';
    var base = { flow_mL_min: opts.flow_mL_min == null ? 32 : opts.flow_mL_min, bore_mm: opts.bore_mm, viscosity_cP: opts.viscosity_cP };
    var clean = D.fixedFlow(base);
    var paint;
    if (mode === 'fixed_flow') {
      paint = D.fixedFlow({ flow_mL_min: base.flow_mL_min, bore_mm: base.bore_mm, viscosity_cP: base.viscosity_cP, restriction: fault.restriction });
    } else {
      var dp = opts.supply_dp_bar == null ? clean.dp_total_bar : opts.supply_dp_bar;
      paint = D.fixedPressure({ supply_dp_bar: dp, bore_mm: base.bore_mm, viscosity_cP: base.viscosity_cP, restriction: fault.restriction });
    }
    var ring = ringState(fault.blocked);
    return {
      delivery_mode: mode,
      paint_supply_pressure_bar: paint.dp_total_bar,
      paint_flow_mL_min: paint.flow_mL_min,
      clean_supply_pressure_bar: clean.dp_total_bar,
      shaping_air_flow_ratio: ring.mass_flow_ratio_if_flux_fixed,
      air_ring_centroid_offset_mm: opts.inspected ? ring.centroid_offset_mm : null,
      open_ports: opts.inspected ? ring.open_count : null,
      notes: 'CALCULATED from line resistance and port geometry. Shaping-air ratio assumes fixed supply pressure (fixed flux per open port). ' +
             'No plume shift, defect or clogging time is predicted.'
    };
  }

  /** Check a learner diagnosis: guess in {'restriction','blocked_ports','none'}. */
  function checkDiagnosis(fault, guess) { return { correct: fault.kind === guess, actual: fault.kind }; }

  var api = { RING: RING, FAULT_DEFAULTS: FAULT_DEFAULTS, ports: ports, ringState: ringState, classify: classify,
              makeFault: makeFault, randomFault: randomFault, readings: readings, checkDiagnosis: checkDiagnosis };
  root.PaintLab = root.PaintLab || {};
  root.PaintLab.health = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
