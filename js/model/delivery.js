/* FabKit Paint-Lab-96 - delivery model (AUDIT §2).
 * Hagen-Poiseuille in a straight smooth bore: laminar, Newtonian, no fittings/bends/mixer/compliance.
 *   dp = 128 mu L Q / (pi d^4)     (Pa; mu Pa s, L m, Q m^3/s, d m)
 * Fixed-flow mode: Q given -> dp. Fixed-pressure mode: dp given -> Q = pi d^4 dp / (128 mu L).
 * Series restriction (short reduced bore, Poiseuille in series) = NEW MODEL EXTENSION, not a saved study.
 * Classic script: attaches to global PaintLab.delivery; module.exports in Node.
 */
(function (root) {
  'use strict';

  var CONST = {
    hose_length_m: 3.8,                  // Epson T3 SCARA dress-pack routed centreline
    bore_mm: 4.76,                       // assumed 3/16 in
    flow_mL_min: 32,
    // Reference material (the only coating data in the project): 40 cP, 1037 kg/m3.
    // Cited as 'abecote Clear PUD 5:1' via a URL; the datasheet field giving these values is UNCONFIRMED.
    // It is NOT the simulated 4:1 blue (no rheology data exists for that).
    ref_viscosity_cP: 40, ref_density_kg_m3: 1037,
    ref_material_note: 'reference fluid 40 cP / 1037 kg/m3 (source datasheet unconfirmed; not the 4:1 blue)',
    re_laminar_limit: 2000,
    lab_range: { bore_mm: [4.0, 6.0], flow_mL_min: [30, 150], viscosity_cP: [20, 80] },
    viscosity_label: 'teaching value, no material data (only 40 cP is a reference value)'
  };

  /** Hydraulic resistance (Pa per m^3/s) of a straight bore. */
  function resistance(mu_Pa_s, length_m, bore_mm) {
    var d = bore_mm / 1000;
    return 128 * mu_Pa_s * length_m / (Math.PI * d * d * d * d);
  }

  function norm(o) {
    o = o || {};
    var mu_cP = o.viscosity_cP == null ? CONST.ref_viscosity_cP : +o.viscosity_cP;
    return {
      bore_mm: o.bore_mm == null ? CONST.bore_mm : +o.bore_mm,
      length_m: o.length_m == null ? CONST.hose_length_m : +o.length_m,
      mu: mu_cP / 1000, mu_cP: mu_cP,
      rho: o.density_kg_m3 == null ? CONST.ref_density_kg_m3 : +o.density_kg_m3,
      restriction: o.restriction || null   // {length_mm, bore_mm}  NEW MODEL EXTENSION
    };
  }

  function restrictionResistance(p) {
    var r = p.restriction;
    if (!r || !(r.length_mm > 0)) return 0;
    return resistance(p.mu, r.length_mm / 1000, r.bore_mm);
  }

  function describe(p, Q_m3s, dpTotal) {
    var d = p.bore_mm / 1000, A = Math.PI * d * d / 4;
    var v = Q_m3s / A;
    var Re = p.rho * v * d / p.mu;
    var dpHose = resistance(p.mu, p.length_m, p.bore_mm) * Q_m3s;
    var out = {
      bore_mm: p.bore_mm, length_m: p.length_m, viscosity_cP: p.mu_cP, density_kg_m3: p.rho,
      flow_mL_min: Q_m3s * 6e7, mean_velocity_m_s: v,
      Re: Re, wall_shear_per_s: 8 * v / d,
      dp_hose_Pa: dpHose, dp_hose_bar: dpHose / 1e5,
      dp_total_Pa: dpTotal, dp_total_bar: dpTotal / 1e5, drop_bar: dpTotal / 1e5,
      volume_mL: 1e6 * p.length_m * A, residence_s: v > 0 ? p.length_m / v : Infinity, mean_seconds: v > 0 ? p.length_m / v : Infinity,
      laminar: Re < CONST.re_laminar_limit,
      warning: Re >= CONST.re_laminar_limit ? 'Re above 2000: laminar formula not valid' : null,
      viscosity_label: Math.abs(p.mu_cP - CONST.ref_viscosity_cP) < 1e-12 ? CONST.ref_material_note : CONST.viscosity_label,
      model: 'straight smooth bore, laminar Newtonian (Hagen-Poiseuille); excludes fittings, bends, valves, mixer, compliance'
    };
    if (p.restriction && p.restriction.length_mm > 0) {
      var dr = p.restriction.bore_mm / 1000, vr = Q_m3s / (Math.PI * dr * dr / 4);
      out.restriction = {
        length_mm: p.restriction.length_mm, bore_mm: p.restriction.bore_mm,
        dp_Pa: restrictionResistance(p) * Q_m3s, Re: p.rho * vr * dr / p.mu,
        label: 'NEW MODEL EXTENSION: Poiseuille resistance in series (no saved study)'
      };
      if (out.restriction.Re >= CONST.re_laminar_limit) out.warning = 'Re in restriction above 2000: laminar formula not valid';
    }
    return out;
  }

  /** Fixed-flow mode. opts {flow_mL_min, bore_mm, length_m, viscosity_cP, density_kg_m3, restriction:{length_mm,bore_mm}} */
  function fixedFlow(opts) {
    var p = norm(opts);
    var Q = (opts && opts.flow_mL_min != null ? +opts.flow_mL_min : CONST.flow_mL_min) * 1e-6 / 60;   // mL/min -> m^3/s
    var R = resistance(p.mu, p.length_m, p.bore_mm) + restrictionResistance(p);
    var out = describe(p, Q, R * Q);
    out.mode = 'fixed_flow';
    return out;
  }

  /** Fixed-pressure mode. opts {supply_dp_bar, ...same as fixedFlow}. Returns the flow the pressure drives. */
  function fixedPressure(opts) {
    var p = norm(opts);
    var dp = (opts && opts.supply_dp_bar != null ? +opts.supply_dp_bar : 0) * 1e5;
    var R = resistance(p.mu, p.length_m, p.bore_mm) + restrictionResistance(p);
    var Q = dp / R;
    var out = describe(p, Q, dp);
    out.mode = 'fixed_pressure';
    return out;
  }

  var api = { CONST: CONST, resistance: resistance, fixedFlow: fixedFlow, fixedPressure: fixedPressure };
  root.PaintLab = root.PaintLab || {};
  root.PaintLab.delivery = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
