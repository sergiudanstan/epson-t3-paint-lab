/* Epson T3 SCARA Horizontal Paint Lab - spray deposition model.
 * Closed-form expected value of the ballistic ring-launch Monte Carlo for downward (-z) spraying
 * onto a horizontal part (ET3-260 at z = 850 mm):
 * Because gravity acts along the spray axis (-z), flight time satisfies v_z*T + 0.5*g*T^2 = standoff,
 * and lateral gravity droop = 0 (footprint is axisymmetric around (x_bell, y_bell)).
 *   K(r) = exp(-(r - R0)^2 / (2 s^2)) * I0e(r R0 / s^2) / (2 pi s^2)
 * Dose unit: um-eq = wet volume per area at 100 % retention (mm^3/mm^2 * 1000).
 * Classic script: attaches to global PaintLab.spray; module.exports in Node.
 */
(function (root) {
  'use strict';
  var G = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./geometry.js') : root.PaintLab.geometry;

  var CONST = {
    axial_speed_mm_s: 7500,     // downward axial launch speed (-z)
    radial_mm_s: 600,           // radial launch velocity at mini-bell lip
    tangential_mm_s: 950,       // swirl velocity
    noise_sigma_mm_s: 620,      // isotropic lateral Gaussian velocity dispersion
    lip_radius_mm: 24.0,        // compact 48 mm OD mini-bell for Epson T3 (3 kg payload)
    g_mm_s2: 9810,              // gravity acts along -z (accelerates droplets toward horizontal part)
    standoff_mm: 180,           // baseline bell lip (z = 1030) to horizontal part top face (z = 850)
    flow_mL_min: 32,            // baseline metered paint flow
    fan: 1.0,
    lab_range: { flow_mL_min: [10, 80], standoff_mm: [120, 260], fan: [0.6, 1.2] },
    saved_cases: 'baseline: 180 mm stand-off, fan 1.0, flow 32 mL/min, pitch 52 mm, speed 1x; horizontal downward spray (zero lateral gravity droop)'
  };

  function besselI0e(x) {
    x = Math.abs(x);
    if (x < 15) {
      var q = x * x / 4, term = 1, sum = 1;
      for (var k = 1; k < 200; k++) { term *= q / (k * k); sum += term; if (term < sum * 1e-17) break; }
      return sum * Math.exp(-x);
    }
    var s = 1, t = 1;
    for (var j = 1; j < 30; j++) {
      var nt = t * (2 * j - 1) * (2 * j - 1) / (j * 8 * x);
      if (Math.abs(nt) > Math.abs(t)) break;
      t = nt; s += t;
      if (Math.abs(t) < 1e-17) break;
    }
    return s / Math.sqrt(2 * Math.PI * x);
  }

  /**
   * Downward horizontal-spray footprint kernel.
   * Flight time T solves 0.5*g*T^2 + v_z*T - s = 0 -> T = (-v_z + sqrt(v_z^2 + 2*g*s)) / g.
   * Lateral droop = 0 (gravity is parallel to bell axis -z).
   */
  function kernel(opts) {
    opts = opts || {};
    var s = opts.standoff_mm == null ? CONST.standoff_mm : +opts.standoff_mm;
    var f = opts.fan == null ? CONST.fan : +opts.fan;
    var vz = CONST.axial_speed_mm_s, g = CONST.g_mm_s2;
    var T = (-vz + Math.sqrt(vz * vz + 2 * g * s)) / g;
    var R0 = Math.hypot(CONST.lip_radius_mm + T * CONST.radial_mm_s * f, T * CONST.tangential_mm_s * f);
    var sig = T * CONST.noise_sigma_mm_s * f;
    var drop = 0; // downward spray onto horizontal part -> zero lateral gravity droop
    var rcut = R0 + 6.5 * sig;
    var norm = 1 / (2 * Math.PI * sig * sig);
    function density(r) {
      if (sig <= 0) return 0;
      var d = r - R0;
      return norm * Math.exp(-d * d / (2 * sig * sig)) * besselI0e(r * R0 / (sig * sig));
    }
    return { flight_s: T, R0_mm: R0, sigma_mm: sig, drop_mm: drop, rcut_mm: rcut, standoff_mm: s, fan: f, density: density };
  }

  function buildLUT(k, n) {
    n = n || 16384;
    var u2 = k.rcut_mm * k.rcut_mm, du = u2 / (n - 1), lut = new Float64Array(n + 1);
    for (var i = 0; i < n; i++) lut[i] = k.density(Math.sqrt(i * du));
    lut[n] = 0;
    return { lut: lut, du: du, inv_du: 1 / du, n: n, u2: u2 };
  }

  function poseFactorsFromIntervals(W) {
    var n = W.length + 1, out = new Float64Array(n);
    for (var i = 0; i < n; i++) out[i] = 0.5 * (W[Math.max(0, i - 1)] + W[Math.min(i, W.length - 1)]);
    return out;
  }

  function poseTimeWeights(path) {
    var n = path.n, w = new Float64Array(n), t = path.t_s;
    for (var i = 0; i < n; i++) {
      var a = i > 0 ? t[i] - t[i - 1] : 0, b = i < n - 1 ? t[i + 1] - t[i] : 0;
      w[i] = 0.5 * (a + b);
    }
    return w;
  }

  function gaussWeights(sigma) {
    var rad = Math.floor(4 * sigma + 0.5), w = new Float64Array(2 * rad + 1), s = 0;
    for (var i = -rad; i <= rad; i++) { w[i + rad] = Math.exp(-0.5 * i * i / (sigma * sigma)); s += w[i + rad]; }
    for (i = 0; i < w.length; i++) w[i] /= s;
    return { w: w, rad: rad };
  }
  function reflectIdx(i, n) {
    var p = 2 * n;
    i = ((i % p) + p) % p;
    return i < n ? i : p - 1 - i;
  }
  function gaussianFilter(field, nx, nz, sigma) {
    var gw = gaussWeights(sigma), w = gw.w, rad = gw.rad;
    var tmp = new Float64Array(nx * nz), out = new Float64Array(nx * nz), i, j, k, s;
    for (i = 0; i < nz; i++) {
      var row = i * nx;
      for (j = 0; j < nx; j++) {
        s = 0;
        for (k = -rad; k <= rad; k++) s += w[k + rad] * field[row + reflectIdx(j + k, nx)];
        tmp[row + j] = s;
      }
    }
    for (j = 0; j < nx; j++) {
      for (i = 0; i < nz; i++) {
        s = 0;
        for (k = -rad; k <= rad; k++) s += w[k + rad] * tmp[reflectIdx(i + k, nz) * nx + j];
        out[i * nx + j] = s;
      }
    }
    return out;
  }
  function smoothMasked(field, mask, nx, nz, sigma_cells) {
    var m = new Float64Array(nx * nz);
    for (var i = 0; i < m.length; i++) m[i] = mask[i];
    var a = gaussianFilter(field, nx, nz, sigma_cells), b = gaussianFilter(m, nx, nz, sigma_cells);
    for (i = 0; i < a.length; i++) a[i] = a[i] / Math.max(0.01, b[i]);
    return a;
  }

  var maskCache = {};

  function percentile(arr, q) {
    var a = Float64Array.from(arr).sort(), n = a.length;
    if (!n) return NaN;
    var pos = (q / 100) * (n - 1), lo = Math.floor(pos), hi = Math.min(n - 1, lo + 1), f = pos - lo;
    return a[lo] + (a[hi] - a[lo]) * f;
  }

  function createDeposit(opts) {
    opts = opts || {};
    var path = opts.path || G.baselinePath();
    var cell = opts.cell_mm || 1;
    var k = kernel({ standoff_mm: opts.standoff_mm, fan: opts.fan });
    var L = buildLUT(k, opts.lut_size);
    var grid = maskCache[cell] || (maskCache[cell] = G.makeMask(cell));
    var nx = grid.nx, nz = grid.nz, onF = grid.on_frac, flatF = grid.flat_frac, A = cell * cell;
    var n = path.n, tw = poseTimeWeights(path);
    var flow = new Float64Array(n), i;
    var fl = opts.flow_mL_min == null ? CONST.flow_mL_min : opts.flow_mL_min;
    for (i = 0; i < n; i++) flow[i] = typeof fl === 'number' ? fl : +fl[i];
    var w = new Float64Array(n), sprayedTotal = 0;
    for (i = 0; i < n; i++) { w[i] = flow[i] / 60 * 1000 * tw[i]; sprayedTotal += w[i]; }
    var names = opts.species ? Object.keys(opts.species) : [];
    var spW = names.map(function (nm) { var a = opts.species[nm], o = new Float64Array(n); for (var q = 0; q < n; q++) o[q] = +a[q]; return o; });
    var dose = new Float64Array(nx * nz);
    var layers = names.map(function () { return new Float64Array(nx * nz); });
    var state = { count: 0, sprayed: 0, on: 0, open: 0 };
    var lut = L.lut, invdu = L.inv_du, nl = L.n, u2 = L.u2, rcut = k.rcut_mm, drop = k.drop_mm;
    var x0 = grid.x0_mm, z0 = grid.z0_mm;
    var colW = new Float64Array(names.length);

    function deposit(p) {
      var wi = w[p];
      state.sprayed += wi;
      if (wi === 0) return;
      var px = path.x_mm[p], pz = path.z_mm[p] - drop;
      var i0 = Math.max(0, Math.floor((pz - rcut - z0) / cell)), i1 = Math.min(nz - 1, Math.floor((pz + rcut - z0) / cell));
      var onS = 0, opS = 0, nlay = layers.length, q;
      for (q = 0; q < nlay; q++) colW[q] = spW[q][p];
      for (var ii = i0; ii <= i1; ii++) {
        var dz = z0 + (ii + 0.5) * cell - pz, rem = u2 - dz * dz;
        if (rem <= 0) continue;
        var half = Math.sqrt(rem);
        var j0 = Math.max(0, Math.ceil((px - half - x0) / cell - 0.5)), j1 = Math.min(nx - 1, Math.floor((px + half - x0) / cell - 0.5));
        var base = ii * nx, dz2 = dz * dz;
        for (var jj = j0; jj <= j1; jj++) {
          var id = base + jj, ff = flatF[id];
          if (ff === 0) continue;
          var dx = x0 + (jj + 0.5) * cell - px;
          var uu = (dx * dx + dz2) * invdu, iu = uu | 0;
          if (iu >= nl) continue;
          var kv = lut[iu] + (lut[iu + 1] - lut[iu]) * (uu - iu);
          var of = onF[id];
          if (of > 0) {
            var dv = wi * kv * of;
            dose[id] += dv; onS += dv;
            for (q = 0; q < nlay; q++) layers[q][id] += dv * colW[q];
          }
          if (ff > of) opS += kv * (ff - of);
        }
      }
      state.on += onS * A;
      state.open += wi * opS * A;
    }

    var dep = {
      kernel: k, path: path, grid: grid, cell_mm: cell, nx: nx, nz: nz, x0_mm: x0, z0_mm: z0,
      flow_mL_min: flow, pose_volume_mm3: w, species: names,
      get count() { return state.count; },
      advanceTo: function (count) {
        count = Math.min(n, Math.max(0, count | 0));
        var added = 0;
        while (state.count < count) { deposit(state.count); state.count++; added++; }
        return added;
      },
      runAll: function () { this.advanceTo(n); return this; },
      reset: function () {
        dose.fill(0); layers.forEach(function (l) { l.fill(0); });
        state.count = 0; state.sprayed = 0; state.on = 0; state.open = 0;
      },
      doseMap: function () { var o = new Float64Array(dose.length); for (var q = 0; q < o.length; q++) o[q] = dose[q] * 1000; return o; },
      layerMap: function (name) {
        var li = names.indexOf(name); if (li < 0) throw new Error('no species ' + name);
        var o = new Float64Array(dose.length), l = layers[li]; for (var q = 0; q < o.length; q++) o[q] = l[q] * 1000; return o;
      },
      _raw: { dose: dose, layers: layers },
      budget: function () {
        var sp = state.sprayed / 1000, on = state.on / 1000, op = state.open / 1000;
        var spL = {};
        names.forEach(function (nm, li) { var s = 0, l = layers[li]; for (var q = 0; q < l.length; q++) s += l[q]; spL[nm] = s * A / 1000; });
        return {
          sprayed_mL: sp, on_panel_mL: on, through_openings_mL: op, past_edge_mL: sp - on - op, lost_mL: sp - on,
          lost_percent: sp > 0 ? 100 * (sp - on) / sp : 0, species_on_panel_mL: spL, total_planned_mL: sprayedTotal / 1000
        };
      },
      stats: function (o) {
        o = o || {};
        var sm = o.smooth_mm == null ? 2 : o.smooth_mm;
        var src = o.layer ? layers[names.indexOf(o.layer)] : dose;
        var f = new Float64Array(src.length), q;
        for (q = 0; q < f.length; q++) f[q] = src[q] * 1000;
        if (sm > 0) f = smoothMasked(f, grid.mask, nx, nz, sm / cell);
        var roi = [], cs = 0, cn = 0, es = 0, en = 0;
        for (var ii = 0; ii < nz; ii++) {
          var z = z0 + (ii + 0.5) * cell;
          for (var jj = 0; jj < nx; jj++) {
            var id = ii * nx + jj; if (!grid.mask[id]) continue;
            var x = x0 + (jj + 0.5) * cell, v = f[id];
            if (G.inROI(x, z)) { roi.push(v); if (G.inCentre(x, z)) { cs += v; cn++; } }
            if (G.inEdge(x, z)) { es += v; en++; }
          }
        }
        var m = 0; for (q = 0; q < roi.length; q++) m += roi[q]; m /= roi.length;
        var vv = 0; for (q = 0; q < roi.length; q++) vv += (roi[q] - m) * (roi[q] - m); vv /= roi.length;
        return {
          roi_mean_um_eq: m, roi_p10_um_eq: percentile(roi, 10), roi_p90_um_eq: percentile(roi, 90), roi_cv: Math.sqrt(vv) / m,
          centre_mean_um_eq: cs / cn, edge_mean_um_eq: es / en, n_roi_cells: roi.length, smooth_mm: sm,
          unit: 'um-eq wet volume per area at 100 % retention (not film thickness)'
        };
      },
      probe: function (x, z) {
        var on = G.maskAt(x, z), s = 0, sl = names.map(function () { return 0; });
        for (var p = 0; p < state.count; p++) {
          var r = Math.hypot(x - path.x_mm[p], z - (path.z_mm[p] - drop));
          if (r >= rcut) continue;
          var kv = k.density(r) * w[p];
          s += kv; for (var q = 0; q < names.length; q++) sl[q] += kv * spW[q][p];
        }
        var jj = Math.floor((x - x0) / cell), ii = Math.floor((z - z0) / cell), cv = null;
        if (jj >= 0 && jj < nx && ii >= 0 && ii < nz) cv = dose[ii * nx + jj] * 1000;
        var fr = {}; names.forEach(function (nm, q) { fr[nm] = s > 0 ? sl[q] / s : 0; });
        return {
          x_mm: x, z_mm: z, on_panel: on, dose_um_eq_point: on ? s * 1000 : 0, dose_um_eq_point_if_plane: s * 1000,
          dose_um_eq_cell: cv, species_frac: fr
        };
      }
    };
    return dep;
  }

  function computeDose(opts) { return createDeposit(opts).runAll(); }

  function rangeLabel(o) {
    o = o || {};
    var f = o.fan == null ? 1 : o.fan, s = o.standoff_mm == null ? 180 : o.standoff_mm, q = o.flow_mL_min == null ? 32 : o.flow_mL_min;
    var saved = Math.abs(s - 180) < 1e-9 && [1, 0.85, 0.7].some(function (v) { return Math.abs(f - v) < 1e-9; }) && (q === 32 || q === 16);
    var inR = q >= 10 && q <= 80 && s >= 120 && s <= 260 && f >= 0.6 && f <= 1.2;
    return saved ? 'REFERENCE setting (baseline Epson T3 cell)' : (inR ? 'model extrapolation, kernel unchanged' : 'outside lab range');
  }

  var api = {
    CONST: CONST, besselI0e: besselI0e, kernel: kernel, createDeposit: createDeposit, computeDose: computeDose,
    poseFactorsFromIntervals: poseFactorsFromIntervals, poseTimeWeights: poseTimeWeights,
    gaussianFilter: gaussianFilter, smoothMasked: smoothMasked, percentile: percentile, rangeLabel: rangeLabel
  };
  root.PaintLab = root.PaintLab || {};
  root.PaintLab.spray = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
