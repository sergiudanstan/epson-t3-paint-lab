/* Epson T3 SCARA Horizontal Paint Lab - geometry model.
 * Horizontal part ET3-260 (top face z = 850 mm), analytic opening rule, mask, zones,
 * clamped cubic spline 3-pass serpentine XY path, and Epson T3-B401S SCARA inverse kinematics.
 * Units: mm, s. Axes: x lateral (part centre x = 0), y depth away from robot (part centre y = 0), z up.
 * Classic script: attaches to global PaintLab.geometry; module.exports in Node.
 */
(function (root) {
  'use strict';

  var PANEL = {
    name: 'ET3-260',
    x_min_mm: -140, x_max_mm: 140,
    y_min_mm: -100, y_max_mm: 100,
    // Compatibility aliases so shared 2D inspection code can treat (x, z) <-> (x, y) cleanly
    z_min_mm: -100, z_max_mm: 100,
    width_mm: 280, height_mm: 200,
    face_z_mm: 850,                 // horizontal top face plane (mm above floor)
    thickness_mm: 16,               // plate thickness (bottom at z = 834 mm)
    flat_half_width_mm: 136.0,
    flat_y_min_mm: -96.0, flat_y_max_mm: 96.0,
    flat_z_min_mm: -96.0, flat_z_max_mm: 96.0
  };

  // Analytic opening rule for horizontal vented housing cover ET3-260
  var HOLE_X_MM = 124, HOLE_Y_MM = [-84, 0, 84], HOLE_R_MM = 4.5;
  var SLOT_X_MM = 58, SLOT_Y_MM = [-84, -72, -60, 60, 72, 84], SLOT_HALF_MM = 34.0, SLOT_R_MM = 3.0;

  function openings() {
    var out = [], s, i;
    for (s = -1; s <= 1; s += 2) {
      for (i = 0; i < HOLE_Y_MM.length; i++) {
        out.push({ kind: 'hole', cx_mm: s * HOLE_X_MM, cy_mm: HOLE_Y_MM[i], cz_mm: HOLE_Y_MM[i], r_mm: HOLE_R_MM });
      }
      for (i = 0; i < SLOT_Y_MM.length; i++) {
        out.push({ kind: 'slot', cx_mm: s * SLOT_X_MM, cy_mm: SLOT_Y_MM[i], cz_mm: SLOT_Y_MM[i], half_len_mm: SLOT_HALF_MM, r_mm: SLOT_R_MM, name: 'vent' });
      }
    }
    return out;
  }

  function inFlat(x, y) {
    return Math.abs(x) < PANEL.flat_half_width_mm && y > PANEL.flat_y_min_mm && y < PANEL.flat_y_max_mm;
  }

  function maskAt(x, y) {
    if (!inFlat(x, y)) return false;
    var ax = Math.abs(x), i, d, dy;
    d = ax - HOLE_X_MM;
    for (i = 0; i < HOLE_Y_MM.length; i++) {
      dy = y - HOLE_Y_MM[i];
      if (!(d * d + dy * dy > HOLE_R_MM * HOLE_R_MM)) return false;
    }
    d = Math.max(0, Math.abs(ax - SLOT_X_MM) - SLOT_HALF_MM);
    for (i = 0; i < SLOT_Y_MM.length; i++) {
      dy = y - SLOT_Y_MM[i];
      if (!(d * d + dy * dy > SLOT_R_MM * SLOT_R_MM)) return false;
    }
    return true;
  }

  function cellTypeAt(x, y) { return maskAt(x, y) ? 2 : (inFlat(x, y) ? 1 : 0); }

  function overlap(a0, a1, b0, b1) { return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)); }

  function openingShapes() {
    return openings().map(function (o) {
      return { cx: o.cx_mm, cz: o.cy_mm, half: o.kind === 'hole' ? 0 : o.half_len_mm, r: o.r_mm };
    });
  }

  function makeMask(cell_mm, rows) {
    cell_mm = cell_mm || 1;
    rows = rows || 32;
    var nx = Math.round(PANEL.width_mm / cell_mm), nz = Math.round(PANEL.height_mm / cell_mm);
    var mask = new Uint8Array(nx * nz), type = new Uint8Array(nx * nz), cnt = 0;
    var onFrac = new Float64Array(nx * nz), flatFrac = new Float64Array(nx * nz);
    var shapes = openingShapes(), A = cell_mm * cell_mm;
    var fw = PANEL.flat_half_width_mm;
    for (var i = 0; i < nz; i++) {
      var zc0 = PANEL.y_min_mm + i * cell_mm, zc1 = zc0 + cell_mm, z = zc0 + 0.5 * cell_mm;
      var fz = overlap(zc0, zc1, PANEL.flat_y_min_mm, PANEL.flat_y_max_mm) / cell_mm;
      var near = shapes.filter(function (s) { return s.cz + s.r > zc0 && s.cz - s.r < zc1; });
      for (var j = 0; j < nx; j++) {
        var xc0 = PANEL.x_min_mm + j * cell_mm, xc1 = xc0 + cell_mm, x = xc0 + 0.5 * cell_mm, id = i * nx + j;
        var t = cellTypeAt(x, z);
        type[id] = t;
        if (t === 2) { mask[id] = 1; cnt++; }
        var ff = fz * overlap(xc0, xc1, -fw, fw) / cell_mm;
        flatFrac[id] = ff;
        var open = 0;
        if (ff > 0 && near.length) {
          for (var k = 0; k < near.length; k++) {
            var s = near[k];
            if (s.cx + s.half + s.r <= xc0 || s.cx - s.half - s.r >= xc1) continue;
            if (s.half > 0) open += overlap(xc0, xc1, s.cx - s.half, s.cx + s.half) * overlap(zc0, zc1, s.cz - s.r, s.cz + s.r);
            for (var a = 0; a < rows; a++) {
              var zz = zc0 + (a + 0.5) * cell_mm / rows, dz = zz - s.cz;
              if (dz * dz >= s.r * s.r) continue;
              var w = Math.sqrt(s.r * s.r - dz * dz);
              if (s.half > 0) open += (overlap(xc0, xc1, s.cx + s.half, s.cx + s.half + w) + overlap(xc0, xc1, s.cx - s.half - w, s.cx - s.half)) * cell_mm / rows;
              else open += overlap(xc0, xc1, s.cx - w, s.cx + w) * cell_mm / rows;
            }
          }
        }
        onFrac[id] = Math.max(0, ff - open / A);
      }
    }
    return {
      cell_mm: cell_mm, nx: nx, nz: nz, ny: nz,
      x0_mm: PANEL.x_min_mm, z0_mm: PANEL.y_min_mm, y0_mm: PANEL.y_min_mm,
      mask: mask, type: type, count_on: cnt, on_frac: onFrac, flat_frac: flatFrac
    };
  }

  // Evaluation zones on the horizontal top face (x, y)
  var ZONES = {
    roi: { x_abs_lt_mm: 115, z_min_mm: -65, z_max_lt_mm: 65 },
    centre: { x_abs_le_mm: 25, z_centre_mm: 0, z_half_le_mm: 25 },
    edge: { x_abs_ge_mm: 115, z_min_mm: -65, z_max_lt_mm: 65 }
  };
  function inROI(x, y) { return Math.abs(x) < 115 && y >= -65 && y < 65; }
  function inCentre(x, y) { return inROI(x, y) && Math.abs(x) <= 25 && Math.abs(y) <= 25; }
  function inEdge(x, y) { return Math.abs(x) >= 115 && y >= -65 && y < 65; }

  // ------------------------------------------------------------------ Epson T3 SCARA path (horizontal XY plane)
  // Baseline knots: [t_s, x_mm, y_mm], 3-pass serpentine raster over ET3-260
  var KNOTS = [
    [0.0, -110, -52], [0.4, -98, -52], [2.8, 92, -52],
    [3.3, 118, -46], [3.8, 126, -26], [4.3, 118, -6], [4.8, 92, 0],
    [7.2, -92, 0],
    [7.7, -118, 6], [8.2, -126, 26], [8.7, -118, 46], [9.2, -92, 52],
    [11.6, 92, 52], [12.0, 110, 52]
  ];
  var BASE_PITCH_MM = 52, CENTRE_Y_MM = 0, DT_S = 0.05;
  var STANDOFF_MM = 180;
  var LIP_Z_MM = PANEL.face_z_mm + STANDOFF_MM; // 1030 mm

  function clampedSpline(t, y, d0, dn) {
    var n = t.length, h = new Float64Array(n - 1), i;
    d0 = d0 || 0; dn = dn || 0;
    for (i = 0; i < n - 1; i++) h[i] = t[i + 1] - t[i];
    var a = new Float64Array(n), b = new Float64Array(n), c = new Float64Array(n), r = new Float64Array(n);
    b[0] = 2 * h[0]; c[0] = h[0]; r[0] = 6 * ((y[1] - y[0]) / h[0] - d0);
    for (i = 1; i < n - 1; i++) {
      a[i] = h[i - 1]; b[i] = 2 * (h[i - 1] + h[i]); c[i] = h[i];
      r[i] = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1]);
    }
    a[n - 1] = h[n - 2]; b[n - 1] = 2 * h[n - 2]; r[n - 1] = 6 * (dn - (y[n - 1] - y[n - 2]) / h[n - 2]);
    var cp = new Float64Array(n), rp = new Float64Array(n), M = new Float64Array(n);
    cp[0] = c[0] / b[0]; rp[0] = r[0] / b[0];
    for (i = 1; i < n; i++) {
      var den = b[i] - a[i] * cp[i - 1];
      cp[i] = c[i] / den; rp[i] = (r[i] - a[i] * rp[i - 1]) / den;
    }
    M[n - 1] = rp[n - 1];
    for (i = n - 2; i >= 0; i--) M[i] = rp[i] - cp[i] * M[i + 1];
    return function (tt) {
      var k = 0;
      if (tt <= t[0]) k = 0; else if (tt >= t[n - 1]) k = n - 2;
      else { var lo = 0, hi = n - 1; while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (t[mid] <= tt) lo = mid; else hi = mid; } k = lo; }
      var hk = h[k], A = t[k + 1] - tt, B = tt - t[k];
      return M[k] * A * A * A / (6 * hk) + M[k + 1] * B * B * B / (6 * hk) + (y[k] / hk - M[k] * hk / 6) * A + (y[k + 1] / hk - M[k + 1] * hk / 6) * B;
    };
  }

  // Epson T3-B401S SCARA kinematic constants (mm, deg)
  var ROBOT = {
    model: 'Epson T3-B401S',
    type: '4-axis SCARA',
    base: [0, -255, 940],           // pedestal top mounting surface (mm)
    L1: 225,                        // Arm #1 length (mm)
    L2: 175,                        // Arm #2 length (mm)
    reach_mm: 400,
    z_stroke_mm: 150,               // J3 vertical quill stroke (mm)
    j1_limit_deg: 132,
    j2_limit_deg: 141,
    arm1_z_mm: 1185,                // Arm #1 midplane height
    arm2_z_mm: 1255,                // Arm #2 midplane height
    quill_top_flange_z_mm: 1210,    // flange z at J3 = 0 (top of stroke)
    bell_length_mm: 90              // flange to rotary bell lip (downward -z)
  };

  /** Analytic 2-link planar SCARA IK for Epson T3-B401S. lip = [x, y, z] in mm. */
  function solveScaraIK(x_mm, y_mm, standoff_mm) {
    var so = standoff_mm == null ? STANDOFF_MM : standoff_mm;
    var lipZ = PANEL.face_z_mm + so;
    var flangeZ = lipZ + ROBOT.bell_length_mm;
    var j3_mm = flangeZ - ROBOT.quill_top_flange_z_mm; // in [-150, 0]
    var dx = x_mm - ROBOT.base[0], dy = y_mm - ROBOT.base[1];
    var r2 = dx * dx + dy * dy, r = Math.sqrt(r2);
    var L1 = ROBOT.L1, L2 = ROBOT.L2;
    var minR = Math.abs(L1 - L2) + 1e-3, maxR = L1 + L2 - 1e-3;
    var reachOk = r >= minR && r <= maxR && j3_mm >= -ROBOT.z_stroke_mm - 1e-6 && j3_mm <= 1e-6;
    var rc = Math.max(minR, Math.min(maxR, r));
    var cos2 = Math.max(-1, Math.min(1, (rc * rc - L1 * L1 - L2 * L2) / (2 * L1 * L2)));
    // Right-handed elbow-right (j2 > 0 bends left toward -x, j2 < 0 bends right toward +x)
    var q2 = Math.acos(cos2); // positive elbow-right in XY
    var phi = Math.atan2(dy, dx);
    var beta = Math.atan2(L2 * Math.sin(q2), L1 + L2 * Math.cos(q2));
    var q1 = phi - beta; // angle from +x axis
    // Relative to +y forward axis for Epson J1 specification:
    var j1_deg = (q1 - Math.PI / 2) * 180 / Math.PI;
    var j2_deg = q2 * 180 / Math.PI;
    if (Math.abs(j1_deg) > ROBOT.j1_limit_deg || Math.abs(j2_deg) > ROBOT.j2_limit_deg) reachOk = false;
    var elbowX = ROBOT.base[0] + L1 * Math.cos(q1);
    var elbowY = ROBOT.base[1] + L1 * Math.sin(q1);
    var wristX = elbowX + L2 * Math.cos(q1 + q2);
    var wristY = elbowY + L2 * Math.sin(q1 + q2);
    return {
      base: ROBOT.base.slice(),
      shoulder: [ROBOT.base[0], ROBOT.base[1], ROBOT.arm1_z_mm],
      elbow: [elbowX, elbowY, ROBOT.arm1_z_mm],
      elbowTop: [elbowX, elbowY, ROBOT.arm2_z_mm],
      wrist: [wristX, wristY, ROBOT.arm2_z_mm],
      flange: [wristX, wristY, flangeZ],
      lip: [wristX, wristY, lipZ],
      q1_rad: q1, q2_rad: q2,
      j1_deg: j1_deg, j2_deg: j2_deg, j3_mm: j3_mm,
      reachOk: reachOk
    };
  }

  /**
   * Lab path generator for horizontal part ET3-260.
   * Note: z_mm is an alias of y_mm (second in-plane coordinate on the horizontal panel) so the
   * inspection & spray deposition pipeline stays cleanly compatible with 2D panel maps.
   */
  function makePath(opts) {
    opts = opts || {};
    var pitch = opts.pitch_mm == null ? BASE_PITCH_MM : +opts.pitch_mm;
    var sp = opts.speedScale == null ? 1 : +opts.speedScale;
    var standoff = opts.standoff_mm == null ? STANDOFF_MM : +opts.standoff_mm;
    var dtTarget = opts.dt_s || DT_S;
    if (!(sp > 0)) throw new Error('speedScale must be > 0');
    var kt = [], kx = [], ky = [], i, knots = [];
    for (i = 0; i < KNOTS.length; i++) {
      kt.push(KNOTS[i][0] / sp);
      kx.push(KNOTS[i][1]);
      ky.push(CENTRE_Y_MM + (KNOTS[i][2] - CENTRE_Y_MM) * (pitch / BASE_PITCH_MM));
      knots.push([kt[i], kx[i], ky[i]]);
    }
    var fx = clampedSpline(kt, kx), fy = clampedSpline(kt, ky);
    var T = kt[kt.length - 1];
    var n = Math.ceil(T / dtTarget - 1e-9) + 1;
    var step = T / (n - 1);
    var t = new Float64Array(n), x = new Float64Array(n), y = new Float64Array(n), zHeight = new Float64Array(n);
    var allReachOk = true;
    for (i = 0; i < n; i++) {
      var tt = (i === n - 1) ? T : i * step;
      t[i] = tt; x[i] = fx(tt); y[i] = fy(tt); zHeight[i] = PANEL.face_z_mm + standoff;
      if (!solveScaraIK(x[i], y[i], standoff).reachOk) allReachOk = false;
    }
    var inRange = pitch >= 30 && pitch <= 80 && sp >= 0.5 && sp <= 2.0;
    var saved = Math.abs(pitch - BASE_PITCH_MM) < 1e-9 && (Math.abs(sp - 1) < 1e-9 || Math.abs(sp - 1.25) < 1e-9);
    return {
      n: n, t_s: t, x_mm: x, y_mm: y, z_mm: y, lip_z_mm: zHeight,
      dt_s: step, duration_s: T, pitch_mm: pitch, speedScale: sp, knots: knots,
      in_lab_range: inRange, reach_ok: allReachOk, saved_case: saved,
      note: saved ? 'baseline Epson T3 SCARA path' : 'model range, SCARA analytic IK verified'
    };
  }

  function baselinePath() { return makePath({ pitch_mm: BASE_PITCH_MM, speedScale: 1 }); }

  var api = {
    PANEL: PANEL, ROBOT: ROBOT, ZONES: ZONES, KNOTS: KNOTS,
    LIP_Z_MM: LIP_Z_MM, BASE_PITCH_MM: BASE_PITCH_MM, DT_S: DT_S,
    STANDOFF_MM: STANDOFF_MM,
    openings: openings, inFlat: inFlat, maskAt: maskAt, cellTypeAt: cellTypeAt, makeMask: makeMask,
    inROI: inROI, inCentre: inCentre, inEdge: inEdge,
    clampedSpline: clampedSpline, solveScaraIK: solveScaraIK,
    makePath: makePath, baselinePath: baselinePath
  };
  root.PaintLab = root.PaintLab || {};
  root.PaintLab.geometry = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
