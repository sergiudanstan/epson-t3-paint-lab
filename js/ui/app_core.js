/* FabKit Robotic Painting Lab - application core: helpers, colour scales, map painting, process clock engine.
 * Classic script (works from file://). Attaches window.Lab. Needs window.PaintLab (models) and window.PaintLabUI (stage).
 */
(function () {
  'use strict';
  var Lab = window.Lab = window.Lab || {};
  var PL = window.PaintLab;

  /* ------------------------------------------------------------------ DOM helpers */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  /** number formatting that never prints NaN/undefined */
  function f(v, d) { if (!fin(v)) return '–'; d = d == null ? 1 : d; return v.toFixed(d); }
  function pct(v, d) { return fin(v) ? (100 * v).toFixed(d == null ? 2 : d) + ' %' : '–'; }
  /** percentage (value already in %): two significant digits below 1 %, one decimal above */
  function pc(v) {
    if (!fin(v)) return '–';
    var a = Math.abs(v);
    if (a === 0) return '0 %';
    if (a < 0.001) return (v < 0 ? '> −' : '< ') + '0.001 %';
    return (a < 1 ? (+v.toPrecision(2)).toString() : v.toFixed(1)) + ' %';
  }
  Lab.pc = pc;
  function clockText(s) {
    if (!fin(s) || s < 0) s = 0;
    var m = Math.floor(s / 60), r = s - 60 * m;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
  }
  var TAGS = { CALCULATED: 'calc', ASSUMPTION: 'assume', ILLUSTRATION: 'illu', REFERENCE: 'ref' };
  function tag(kind, title) {
    var t = title || (PL.labels && PL.labels[kind]) || '';
    return '<span class="ev ev-' + TAGS[kind] + '" title="' + esc(t) + '">' + kind + '</span>';
  }
  Lab.$ = $; Lab.el = el; Lab.esc = esc; Lab.f = f; Lab.pct = pct; Lab.fin = fin; Lab.clockText = clockText; Lab.tag = tag;

  /* ------------------------------------------------------------------ constants */
  Lab.CELL = 1;
  Lab.NEW_COLOURS = [
    { name: 'Blue', hex: '#257de0' }, { name: 'Red', hex: '#d8413a' }, { name: 'Green', hex: '#2e9f62' }, { name: 'Yellow', hex: '#e7b21c' }
  ];
  Lab.OLD_GREY = '#7d8796';
  Lab.REF = {
    zone_mean_um_eq: 122.41,       // REFERENCE: Epson T3 baseline ROI mean (32 mL/min, 180 mm stand-off, 52 mm pitch)
    p10_target_frac: 0.60,         // ASSUMPTION: teaching target
    edge_target_frac: 0.95         // ASSUMPTION: teaching target
  };
  Lab.REF.p10_target_um_eq = Math.round(Lab.REF.zone_mean_um_eq * Lab.REF.p10_target_frac * 10) / 10;   // 73.4
  Lab.CROP = { x0: -140, x1: 140, z0: -100, z1: 100 };

  /* ------------------------------------------------------------------ colour scales (fixed, shared by every map) */
  var DOSE_MAX = 240;
  var DOSE_STOPS = [[0, [14, 26, 38]], [30, [27, 58, 120]], [70, [37, 110, 210]], [110, [70, 190, 220]], [150, [105, 234, 190]], [190, [255, 200, 110]], [240, [255, 110, 80]]];
  function ramp(stops, v) {
    if (v <= stops[0][0]) return stops[0][1];
    for (var s = 1; s < stops.length; s++) if (v <= stops[s][0]) {
      var a = stops[s - 1], b = stops[s], t = (v - a[0]) / (b[0] - a[0]);
      return [a[1][0] + (b[1][0] - a[1][0]) * t, a[1][1] + (b[1][1] - a[1][1]) * t, a[1][2] + (b[1][2] - a[1][2]) * t];
    }
    return stops[stops.length - 1][1];
  }
  var DIFF_STOPS = [[-120, [120, 90, 255]], [-60, [70, 100, 200]], [-8, [30, 44, 58]], [8, [30, 44, 58]], [60, [220, 150, 60]], [120, [255, 200, 110]]];
  var COMP_STOPS = [[-3, [20, 40, 60]], [-2, [60, 90, 150]], [-1, [180, 150, 90]], [0, [255, 110, 80]]];
  Lab.scale = {
    DOSE_MAX: DOSE_MAX,
    dose: function (v) { return ramp(DOSE_STOPS, v); },
    diff: function (v) { return ramp(DIFF_STOPS, Math.max(-120, Math.min(120, v))); },
    comp: function (share) { return ramp(COMP_STOPS, Math.log10(Math.max(1e-3, Math.min(1, share)))); },
    css: function (kind) {
      var st = kind === 'dose' ? DOSE_STOPS : kind === 'diff' ? DIFF_STOPS : COMP_STOPS, lo = st[0][0], hi = st[st.length - 1][0];
      return 'linear-gradient(90deg,' + st.map(function (s) { return 'rgb(' + s[1].map(Math.round).join(',') + ') ' + (100 * (s[0] - lo) / (hi - lo)).toFixed(1) + '%'; }).join(',') + ')';
    }
  };
  Lab.legendHTML = function (kind) {
    if (kind === 'dose') return '<div class="legend"><div class="legend-bar" style="background:' + Lab.scale.css('dose') + '"></div>' +
      '<div class="legend-ticks"><span>0</span><span>60</span><span>120</span><span>180</span><span>240+</span></div>' +
      '<div class="legend-unit">µm-eq wet volume per area at 100 % retention · fixed scale for every map</div></div>';
    if (kind === 'diff') return '<div class="legend"><div class="legend-bar" style="background:' + Lab.scale.css('diff') + '"></div>' +
      '<div class="legend-ticks"><span>−120</span><span>−60</span><span>0</span><span>+60</span><span>+120</span></div>' +
      '<div class="legend-unit">B minus A, µm-eq · fixed scale</div></div>';
    if (kind === 'comp') return '<div class="legend"><div class="legend-bar" style="background:' + Lab.scale.css('comp') + '"></div>' +
      '<div class="legend-ticks"><span>≤0.1 %</span><span>1 %</span><span>10 %</span><span>100 %</span></div>' +
      '<div class="legend-unit">share of the landed liquid that is old colour or solvent (log scale)</div></div>';
    return '<div class="legend"><div class="legend-unit">' + tag('ILLUSTRATION') + 'Cosmetic colour. Opacity = 1 − exp(−dose / 14 µm-eq). Not a finish prediction.</div></div>';
  };

  /* ------------------------------------------------------------------ panel grid + map painting */
  var gridCache = null;
  Lab.grid = function () { return gridCache || (gridCache = PL.geometry.makeMask(Lab.CELL)); };
  function hexRGB(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  Lab.hexRGB = hexRGB;
  function mkCanvas() { var g = Lab.grid(), c = document.createElement('canvas'); c.width = g.nx; c.height = g.nz; return c; }
  Lab.mkCanvas = mkCanvas;
  /**
   * Paint a panel map into a canvas (row 0 = top of panel).
   * kind 'dose' | 'finish' | 'comp' | 'diff'. src {dose (um-eq or raw mm with scale), old, solv, colour}
   */
  Lab.paintMap = function (cv, kind, src) {
    var g = Lab.grid(), nx = g.nx, nz = g.nz, ctx = cv.getContext('2d'), im = ctx.createImageData(nx, nz), d = im.data;
    var D = src.dose, k = src.k || 1, O = src.old, Sv = src.solv, B = src.base, mask = g.mask;
    var col = hexRGB(src.colour || '#257de0'), grey = hexRGB(Lab.OLD_GREY);
    for (var i = 0; i < nz; i++) {
      var row = (nz - 1 - i) * nx, mrow = i * nx;
      for (var j = 0; j < nx; j++) {
        var id = mrow + j, p = 4 * (row + j);
        if (!mask[id] || !D) { d[p + 3] = 0; continue; }
        var v = D[id] * k, c, a = 255;
        if (kind === 'dose') c = Lab.scale.dose(v);
        else if (kind === 'diff') { c = Lab.scale.diff(v - (B ? B[id] : 0)); }
        else if (kind === 'comp') {
          if (v < 0.5) { d[p + 3] = 0; continue; }
          var sh = ((O ? O[id] : 0) + (Sv ? Sv[id] : 0)) * k / v; c = Lab.scale.comp(sh);
        } else {
          var og = O && v > 0 ? Math.min(1, O[id] * k / v) : 0;
          c = [col[0] + (grey[0] - col[0]) * og, col[1] + (grey[1] - col[1]) * og, col[2] + (grey[2] - col[2]) * og];
          a = Math.round(255 * (1 - Math.exp(-v / 14)));
        }
        d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = a;
      }
    }
    ctx.putImageData(im, 0, 0);
    return cv;
  };
  /** cell value of a um-eq map at (x,z) or null outside the front face */
  Lab.cellAt = function (map, x, z, k) {
    var g = Lab.grid(), j = Math.floor((x - g.x0_mm) / g.cell_mm), i = Math.floor((z - g.z0_mm) / g.cell_mm);
    if (!map || j < 0 || i < 0 || j >= g.nx || i >= g.nz) return null;
    var id = i * g.nx + j; return g.mask[id] ? map[id] * (k || 1) : null;
  };

  /* ------------------------------------------------------------------ reference run (live model at the reference settings) */
  var refRun = null;
  Lab.reference = function () {
    if (refRun) return refRun;
    var dep = PL.spray.createDeposit({ path: PL.geometry.makePath({}), cell_mm: Lab.CELL, flow_mL_min: 32, fan: 1, standoff_mm: 180 }).runAll();
    refRun = { map: dep.doseMap(), stats: dep.stats(), budget: dep.budget() };
    return refRun;
  };

  /* ------------------------------------------------------------------ process clock engine
   * One tick = one 0.05 s model step. The process clock counts ticks (integer) plus extra process seconds
   * (inspections). Replay speed only sets how many ticks run per real second; it never changes a result.
   */
  var DT = 0.05;
  var E = Lab.engine = {
    job: null, paused: false, speed: 1, skipping: false, ticks: 0, extra_s: 0, acc: 0, last: 0, listeners: [],
    MAX_TICKS_PER_S: 1200, FRAME_BUDGET_MS: 12,
    clock: function () { return E.ticks * DT + E.extra_s; },
    on: function (fn) { E.listeners.push(fn); },
    emit: function () { for (var i = 0; i < E.listeners.length; i++) E.listeners[i](); },
    reset: function () { E.job = null; E.paused = false; E.skipping = false; E.ticks = 0; E.extra_s = 0; E.acc = 0; E.emit(); },
    addTime: function (s) { E.extra_s += s; E.emit(); },
    /** job {name, total, done, tick() -> finished?, render(), onDone()} */
    start: function (job) { job.done = job.done || 0; E.job = job; E.paused = false; E.skipping = false; E.acc = 0; E.emit(); },
    pause: function () { if (E.job) { E.paused = true; E.skipping = false; E.emit(); } },
    resume: function () { if (E.job) { E.paused = false; E.emit(); } },
    /** end the job where it is (Stop) */
    stop: function () { var j = E.job; if (!j) return; E.job = null; E.skipping = false; if (j.onStop) j.onStop(); else if (j.onDone) j.onDone(); if (j.render) j.render(); E.emit(); },
    skip: function () { if (E.job) { E.skipping = true; E.paused = false; E.emit(); } },
    setSpeed: function (s) { E.speed = s; E.acc = 0; E.emit(); },
    _runTicks: function (n, budget) {
      var j = E.job, t0 = performance.now(), k = 0;
      while (k < n && E.job === j) {
        var finished = j.tick(); j.done++; E.ticks++; k++;
        if (finished) { E.job = null; E.skipping = false; if (j.render) j.render(); if (j.onDone) j.onDone(); E.emit(); return k; }
        if ((k & 7) === 0 && performance.now() - t0 > budget) break;
      }
      return k;
    },
    frame: function (now) {
      var dt = E.last ? Math.min(0.25, (now - E.last) / 1000) : 0; E.last = now;
      var j = E.job;
      if (j && !E.paused) {
        if (E.skipping) E._runTicks(1e9, E.FRAME_BUDGET_MS);
        else {
          E.acc += dt * Math.min(E.speed / DT, E.MAX_TICKS_PER_S);
          var n = Math.floor(E.acc); E.acc -= n;
          if (n > 0) { var ran = E._runTicks(n, E.FRAME_BUDGET_MS); if (ran < n) E.acc = 0; }
        }
        if (E.job === j && j.render) j.render();
        E.emit();
      }
    },
    /** synchronous run to the end (tests / hooks only) */
    finishNow: function () { while (E.job) E._runTicks(1e9, 1e9); }
  };
  function loop(now) { try { E.frame(now); } catch (err) { if (window.console) console.error(err); E.job = null; E.emit(); } requestAnimationFrame(loop); }
  requestAnimationFrame(loop);
  Lab.DT = DT;

  /* ------------------------------------------------------------------ small SVG scatter */
  Lab.scatter = function (pts, o) {
    // pts [{x, y, ok, label}], o {xlab, ylab, w, h}
    var W = o.w || 300, H = o.h || 150, L = 44, R = 10, T = 10, Bm = 30;
    if (!pts.length) return '<div class="scatter-empty">' + esc(o.empty || 'Your attempts will appear here.') + '</div>';
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    if (o.x0 != null) x0 = Math.min(x0, o.x0); if (o.y0 != null) y0 = Math.min(y0, o.y0);
    var px = (x1 - x0) || Math.abs(x1) || 1, py = (y1 - y0) || Math.abs(y1) || 1;
    x0 -= px * 0.08; x1 += px * 0.08; y0 -= py * 0.1; y1 += py * 0.1;
    function X(v) { return L + (v - x0) / (x1 - x0) * (W - L - R); }
    function Y(v) { return H - Bm - (v - y0) / (y1 - y0) * (H - T - Bm); }
    var s = '<svg class="scatter" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.aria || 'Scatter of your attempts') + '">';
    s += '<line x1="' + L + '" y1="' + (H - Bm) + '" x2="' + (W - R) + '" y2="' + (H - Bm) + '" class="ax"/><line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - Bm) + '" class="ax"/>';
    s += '<text x="' + L + '" y="' + (H - 16) + '" class="tk">' + f(x0 + px * 0.08, o.xd || 0) + '</text><text x="' + (W - R) + '" y="' + (H - 16) + '" class="tk" text-anchor="end">' + f(x1 - px * 0.08, o.xd || 0) + '</text>';
    s += '<text x="' + (L - 4) + '" y="' + (H - Bm) + '" class="tk" text-anchor="end">' + f(y0 + py * 0.1, o.yd || 0) + '</text><text x="' + (L - 4) + '" y="' + (T + 8) + '" class="tk" text-anchor="end">' + f(y1 - py * 0.1, o.yd || 0) + '</text>';
    s += '<text x="' + ((L + W - R) / 2) + '" y="' + (H - 3) + '" class="lb" text-anchor="middle">' + esc(o.xlab) + '</text>';
    s += '<text x="10" y="' + ((T + H - Bm) / 2) + '" class="lb" text-anchor="middle" transform="rotate(-90 10 ' + ((T + H - Bm) / 2) + ')">' + esc(o.ylab) + '</text>';
    pts.forEach(function (p, i) {
      var cx = X(p.x), cy = Y(p.y);
      if (p.ok === false) s += '<g class="pt bad"><line x1="' + (cx - 4) + '" y1="' + (cy - 4) + '" x2="' + (cx + 4) + '" y2="' + (cy + 4) + '"/><line x1="' + (cx - 4) + '" y1="' + (cy + 4) + '" x2="' + (cx + 4) + '" y2="' + (cy - 4) + '"/></g>';
      else s += '<circle class="pt ' + (p.ok ? 'good' : 'neutral') + '" cx="' + cx + '" cy="' + cy + '" r="4.5"/>';
      s += '<text class="tk" x="' + (cx + 6) + '" y="' + (cy - 5) + '">' + (i + 1) + '</text>';
    });
    return s + '</svg>';
  };
})();
