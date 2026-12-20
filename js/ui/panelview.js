/* FabKit Robotic Painting Learning Lab - front-on panel inspection view.
 * Canvas 2D. Panel coordinates in mm: x right (-240..240), z up (1062..1822).
 * Classic script; attaches PaintLabUI.PanelView (and PaintLabUI.panelGeom if booth.js is not loaded).
 */
(function () {
  'use strict';
  var UI = window.PaintLabUI = window.PaintLabUI || {};

  /* ---------- shared panel geometry (identical block in booth.js) ---------- */
  if (!UI.panelGeom) {
    UI.panelGeom = (function () {
      var holes = [], slots = [];
      [-215, 215].forEach(function (x) { [1088, 1428, 1796].forEach(function (z) { holes.push({ x: x, z: z, r: 5.1 }); }); });
      var vz = [1130, 1151, 1172];
      for (var k = 0; k < 10; k++) vz.push(1510 + 18 * k);
      [-96, 96].forEach(function (x) { vz.forEach(function (z) { slots.push({ x: x, z: z, h: 73.4, r: 4.1, kind: 'vent' }); }); });
      [-95, 95].forEach(function (x) { slots.push({ x: x, z: 1750, h: 43, r: 9, kind: 'handle' }); });
      var G = {
        x0: -240, x1: 240, z0: 1062, z1: 1822, faceY: 178, backY: 222, cornerR: 6,
        holes: holes, slots: slots,
        roi: { x0: -200, x1: 200, z0: 1160, z1: 1450 },
        centre: { x0: -30, x1: 30, z0: 1249, z1: 1359 },
        edges: [{ x0: -240, x1: -200, z0: 1160, z1: 1450 }, { x0: 200, x1: 240, z0: 1160, z1: 1450 }],
        outlinePath: function (ctx, map) {
          var r = G.cornerR, pts = [], i, a;
          var cs = [[G.x1 - r, G.z1 - r, 0], [G.x0 + r, G.z1 - r, 90], [G.x0 + r, G.z0 + r, 180], [G.x1 - r, G.z0 + r, 270]];
          for (i = 0; i < 4; i++) for (a = 0; a <= 90; a += 30) {
            var t = (cs[i][2] + a) * Math.PI / 180; pts.push(map(cs[i][0] + r * Math.cos(t), cs[i][1] + r * Math.sin(t)));
          }
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
          ctx.closePath();
        },
        openingsPath: function (ctx, map) {
          var i, a, p;
          function circle(cx, cz, r, n) {
            for (var j = 0; j <= n; j++) {
              var t = j / n * 2 * Math.PI; p = map(cx + r * Math.cos(t), cz + r * Math.sin(t));
              if (j === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
            }
            ctx.closePath();
          }
          for (i = 0; i < holes.length; i++) circle(holes[i].x, holes[i].z, holes[i].r, 16);
          for (i = 0; i < slots.length; i++) {
            var s = slots[i], n = 8, first = true;
            for (a = -90; a <= 90; a += 180 / n) { var t = a * Math.PI / 180; p = map(s.x + s.h + s.r * Math.cos(t), s.z + s.r * Math.sin(t)); if (first) { ctx.moveTo(p[0], p[1]); first = false; } else ctx.lineTo(p[0], p[1]); }
            for (a = 90; a <= 270; a += 180 / n) { var t2 = a * Math.PI / 180; p = map(s.x - s.h + s.r * Math.cos(t2), s.z + s.r * Math.sin(t2)); ctx.lineTo(p[0], p[1]); }
            ctx.closePath();
          }
        },
        solidAt: function (x, z) {
          if (x < G.x0 || x > G.x1 || z < G.z0 || z > G.z1) return false;
          var i;
          for (i = 0; i < holes.length; i++) { var dx = x - holes[i].x, dz = z - holes[i].z; if (dx * dx + dz * dz < holes[i].r * holes[i].r) return false; }
          for (i = 0; i < slots.length; i++) { var s = slots[i], q = Math.max(0, Math.abs(x - s.x) - s.h), w = z - s.z; if (q * q + w * w < s.r * s.r) return false; }
          return true;
        }
      };
      return G;
    })();
  }

  var C = { stage: '#091017', card: '#101c26', line: '#2a3a48', text: '#f0f6fb', muted: '#a3b6c5', mint: '#69ead6', amber: '#ffbf78', panel: '#c9d3db', hole: '#05090d' };
  var MONO = 'ui-monospace, "Cascadia Mono", Consolas, monospace';

  function PanelView(container, options) {
    if (!(this instanceof PanelView)) return new PanelView(container, options);
    var o = this.options = options || {};
    var G = UI.panelGeom;
    this.container = container;
    this.colors = Object.assign({}, C, o.colors || {});
    this.extent = o.view || { x0: G.x0, x1: G.x1, z0: G.z0, z1: G.z1 };
    this.state = { map: null, mapExtent: null, mapB: null, mapBExtent: null, compare: !!o.compare, labels: o.labels || ['Your run', 'Baseline'],
      zones: o.zones !== undefined ? o.zones : true, path: null, bell: null, probeReadout: null, showPath: true };
    var p0 = o.probe || { x_mm: 0, z_mm: 0 };
    this.probe = { x_mm: p0.x_mm, z_mm: p0.z_mm };
    this._raf = 0;

    var root = this.root = document.createElement('div'); root.className = 'plui-panelview';
    var cv = this.canvas = document.createElement('canvas'); cv.className = 'plui-panelview-canvas'; cv.tabIndex = 0;
    cv.setAttribute('role', 'application');
    cv.setAttribute('aria-label', o.ariaLabel || 'Panel inspection. Click or drag to place the probe; arrow keys move it 5 mm, with Shift 20 mm.');
    root.appendChild(cv);
    var live = this.liveEl = document.createElement('div'); live.className = 'plui-sr'; live.setAttribute('aria-live', 'polite'); root.appendChild(live);
    container.appendChild(root);
    this.ctx = cv.getContext('2d');
    this._bind();
    this.resize();
    var self = this;
    if (window.ResizeObserver) { this._ro = new ResizeObserver(function () { self.resize(); }); this._ro.observe(container); }
    else window.addEventListener('resize', this._onWinResize = function () { self.resize(); });
  }

  PanelView.prototype.update = function (state) {
    if (state) for (var k in state) if (Object.prototype.hasOwnProperty.call(state, k)) {
      if (k === 'probe' && state.probe) { this.probe = { x_mm: state.probe.x_mm, z_mm: state.probe.z_mm }; continue; }
      if (k === 'view' && state.view) { this.extent = state.view; this._needLayout = true; continue; }
      if (k === 'compare' && !!state.compare !== !!this.state.compare) this._needLayout = true;
      this.state[k] = state[k];
    }
    if (this._needLayout) { this._needLayout = false; this.resize(); return; }
    this._schedule();
  };
  PanelView.prototype._schedule = function () {
    if (this._raf) return; var self = this;
    this._raf = requestAnimationFrame(function () { self._raf = 0; self.draw(); });
  };
  PanelView.prototype.getProbe = function () { return { x_mm: this.probe.x_mm, z_mm: this.probe.z_mm }; };
  PanelView.prototype.setProbe = function (x, z, silent) {
    var E = this.extent;
    this.probe.x_mm = Math.round(Math.max(E.x0, Math.min(E.x1, x)) * 10) / 10;
    this.probe.z_mm = Math.round(Math.max(E.z0, Math.min(E.z1, z)) * 10) / 10;
    if (!silent && this.options.onProbe) this.options.onProbe({ x_mm: this.probe.x_mm, z_mm: this.probe.z_mm });
    this.liveEl.textContent = 'Probe x ' + Math.round(this.probe.x_mm) + ' mm, z ' + Math.round(this.probe.z_mm) + ' mm';
    this._schedule();
  };

  PanelView.prototype.resize = function () {
    var o = this.options, w = Math.max(220, this.root.clientWidth || this.container.clientWidth || 400);
    var E = this.extent, ew = E.x1 - E.x0, eh = E.z1 - E.z0, n = this.state.compare ? 2 : 1;
    var padL = 40, padR = 10, padT = 24, padB = 26, gap = n > 1 ? 18 : 0;
    var maxH = o.maxHeight || Math.max(300, Math.min(680, (window.innerHeight || 800) * 0.72));
    var k = Math.min((w - n * (padL + padR) - gap) / (n * ew), (maxH - padT - padB) / eh);
    k = Math.max(0.1, k);
    var pw = ew * k, ph = eh * k, totalW = n * (padL + pw + padR) + gap;
    var x0 = Math.max(0, (w - totalW) / 2);
    this.k = k; this.panels = [];
    for (var i = 0; i < n; i++) this.panels.push({ ox: x0 + i * (padL + pw + padR + gap) + padL, oy: padT, w: pw, h: ph });
    this.w = w; this.h = Math.round(ph + padT + padB);
    var dpr = this.dpr = Math.min(o.maxDpr || 2, window.devicePixelRatio || 1);
    this.canvas.style.height = this.h + 'px';
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(this.h * dpr);
    this.draw();
  };

  PanelView.prototype._map = function (P) {
    var E = this.extent, k = this.k;
    return function (x, z) { return [P.ox + (x - E.x0) * k, P.oy + (E.z1 - z) * k]; };
  };
  PanelView.prototype._toMM = function (cx, cy) {
    var E = this.extent, k = this.k;
    for (var i = 0; i < this.panels.length; i++) {
      var P = this.panels[i];
      if (cx >= P.ox - 30 && cx <= P.ox + P.w + 30) return { i: i, x: E.x0 + (cx - P.ox) / k, z: E.z1 - (cy - P.oy) / k };
    }
    return null;
  };

  PanelView.prototype._bind = function () {
    var self = this, cv = this.canvas, dragging = false;
    function at(e) { var r = cv.getBoundingClientRect(); var m = self._toMM(e.clientX - r.left, e.clientY - r.top); if (m) self.setProbe(m.x, m.z); }
    cv.addEventListener('pointerdown', function (e) { dragging = true; try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } at(e); });
    cv.addEventListener('pointermove', function (e) { if (dragging) at(e); });
    cv.addEventListener('pointerup', function () { dragging = false; });
    cv.addEventListener('pointercancel', function () { dragging = false; });
    cv.addEventListener('keydown', function (e) {
      var s = e.shiftKey ? 20 : 5, p = self.probe, used = true;
      if (e.key === 'ArrowLeft') self.setProbe(p.x_mm - s, p.z_mm);
      else if (e.key === 'ArrowRight') self.setProbe(p.x_mm + s, p.z_mm);
      else if (e.key === 'ArrowUp') self.setProbe(p.x_mm, p.z_mm + s);
      else if (e.key === 'ArrowDown') self.setProbe(p.x_mm, p.z_mm - s);
      else used = false;
      if (used) e.preventDefault();
    });
  };

  PanelView.prototype.draw = function () {
    var ctx = this.ctx, Cc = this.colors, S = this.state;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = Cc.stage; ctx.fillRect(0, 0, this.w, this.h);
    for (var i = 0; i < this.panels.length; i++) {
      var map = i === 0 ? S.map : S.mapB, ext = i === 0 ? S.mapExtent : S.mapBExtent;
      this._drawPanel(this.panels[i], map, ext, S.labels && S.labels[i], i);
    }
  };

  PanelView.prototype._drawPanel = function (P, img, ext, title, idx) {
    var ctx = this.ctx, Cc = this.colors, S = this.state, G = UI.panelGeom, E = this.extent, k = this.k, self = this;
    var map = this._map(P);
    ctx.save();
    ctx.beginPath(); ctx.rect(P.ox, P.oy, P.w, P.h); ctx.clip();
    ctx.fillStyle = '#0d1720'; ctx.fillRect(P.ox, P.oy, P.w, P.h);
    // panel material with openings cut out
    ctx.beginPath(); G.outlinePath(ctx, map); G.openingsPath(ctx, map);
    ctx.save(); ctx.clip('evenodd');
    ctx.fillStyle = Cc.panel; ctx.fillRect(P.ox, P.oy, P.w, P.h);
    if (img && img.width) {
      var e = ext || { x0: G.x0, x1: G.x1, z0: G.z0, z1: G.z1 };
      var a = map(e.x0, e.z1), b = map(e.x1, e.z0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(img, a[0], a[1], b[0] - a[0], b[1] - a[1]);
    }
    ctx.restore();
    ctx.beginPath(); G.openingsPath(ctx, map); ctx.fillStyle = Cc.hole; ctx.fill();
    ctx.strokeStyle = 'rgba(5,9,13,0.9)'; ctx.lineWidth = 0.8; ctx.stroke();
    ctx.beginPath(); G.outlinePath(ctx, map); ctx.strokeStyle = '#7f93a3'; ctx.lineWidth = 1.2; ctx.stroke();

    // zones
    var z = S.zones;
    if (z) {
      var want = function (n) { return z === true || (z && z[n]); };
      var rect = function (r, col, dash, lw) { var p = map(r.x0, r.z1), q = map(r.x1, r.z0); ctx.setLineDash(dash); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.strokeRect(p[0], p[1], q[0] - p[0], q[1] - p[1]); ctx.setLineDash([]); };
      if (want('edges')) G.edges.forEach(function (r) {
        var p = map(r.x0, r.z1), q = map(r.x1, r.z0);
        ctx.fillStyle = 'rgba(255,191,120,0.13)'; ctx.fillRect(p[0], p[1], q[0] - p[0], q[1] - p[1]);
        rect(r, 'rgba(255,191,120,0.85)', [2, 3], 1);
      });
      if (want('roi')) rect(G.roi, Cc.mint, [6, 4], 1.4);
      if (want('centre')) rect(G.centre, '#ffffff', [3, 3], 1.4);
      if (want('roi') && P.w > 150) { var t = map(G.roi.x0, G.roi.z1); this._text('ROI', t[0] + 3, t[1] - 6, Cc.mint, 'left'); }
    }
    // bell path
    if (S.path && S.path.length > 1 && S.showPath !== false) {
      ctx.beginPath();
      S.path.forEach(function (p, j) { var q = map(p[0], p[1]); if (j === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]); });
      ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(9,16,23,0.85)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.strokeStyle = Cc.mint; ctx.lineWidth = 1.5; ctx.stroke();
    }
    if (S.bell && idx === 0) {
      var bp = map(S.bell.x, S.bell.z);
      ctx.beginPath(); ctx.arc(bp[0], bp[1], Math.max(4, 32.5 * k), 0, 2 * Math.PI);
      ctx.fillStyle = 'rgba(255,191,120,0.25)'; ctx.fill(); ctx.strokeStyle = Cc.amber; ctx.lineWidth = 1.6; ctx.stroke();
    }
    // probe
    var pp = map(this.probe.x_mm, this.probe.z_mm);
    ctx.strokeStyle = 'rgba(9,16,23,0.9)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(pp[0] - 11, pp[1]); ctx.lineTo(pp[0] + 11, pp[1]); ctx.moveTo(pp[0], pp[1] - 11); ctx.lineTo(pp[0], pp[1] + 11); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath(); ctx.arc(pp[0], pp[1], 5, 0, 2 * Math.PI); ctx.stroke();
    ctx.restore();

    // readout chip near the probe (outside clip so it can overhang slightly)
    var ro = S.probeReadout, txt = Math.round(this.probe.x_mm) + ', ' + Math.round(this.probe.z_mm) + ' mm';
    var val = Array.isArray(ro) ? ro[idx] : (idx === 0 ? ro : null);
    ctx.font = '600 10.5px ' + MONO;
    var tw = Math.max(ctx.measureText(txt).width, val ? ctx.measureText(val).width : 0) + 12, th = val ? 30 : 17;
    var bx = pp[0] + 12, by = pp[1] - th - 8;
    if (bx + tw > P.ox + P.w) bx = pp[0] - 12 - tw;
    bx = Math.max(P.ox - 36, Math.min(bx, P.ox + P.w + 8 - tw));
    if (by < P.oy) by = pp[1] + 10;
    if (bx < pp[0] + 6 && bx + tw > pp[0] - 6 && by < pp[1] + 8 && by + th > pp[1] - 8) by = pp[1] + 12; // never cover the crosshair
    ctx.fillStyle = 'rgba(16,28,38,0.94)'; ctx.strokeStyle = Cc.line; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.rect(bx, by, tw, th); ctx.fill(); ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = Cc.muted; ctx.fillText(txt, bx + 6, by + 9);
    if (val) { ctx.fillStyle = Cc.text; ctx.fillText(val, bx + 6, by + 22); }

    // axes ticks
    ctx.strokeStyle = Cc.line; ctx.lineWidth = 1; ctx.strokeRect(P.ox - 0.5, P.oy - 0.5, P.w + 1, P.h + 1);
    var step = k * 100 >= 34 ? 100 : 200, v;
    ctx.font = '10px ' + MONO; ctx.fillStyle = Cc.muted;
    for (v = Math.ceil(E.x0 / step) * step; v <= E.x1; v += step) {
      var tx = map(v, E.z0)[0];
      ctx.beginPath(); ctx.moveTo(tx, P.oy + P.h); ctx.lineTo(tx, P.oy + P.h + 4); ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(String(v), tx, P.oy + P.h + 6);
    }
    for (v = Math.ceil(E.z0 / step) * step; v <= E.z1; v += step) {
      var ty = map(E.x0, v)[1];
      ctx.beginPath(); ctx.moveTo(P.ox - 4, ty); ctx.lineTo(P.ox, ty); ctx.stroke();
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(String(v), P.ox - 6, ty);
    }
    ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText('x mm', P.ox + P.w, P.oy + P.h + 15);
    if (title) this._text(String(title).toUpperCase(), P.ox, P.oy - 12, idx === 0 ? Cc.mint : Cc.muted, 'left');
    this._text('z mm', P.ox - 6, P.oy - 12, Cc.muted, 'right');
    void self;
  };
  PanelView.prototype._text = function (t, x, y, col, align) {
    var ctx = this.ctx; ctx.font = '600 10.5px ' + MONO; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = col; ctx.fillText(t, x, y);
  };
  PanelView.prototype.destroy = function () {
    if (this._ro) this._ro.disconnect();
    if (this._onWinResize) window.removeEventListener('resize', this._onWinResize);
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this.root.parentNode) this.root.parentNode.removeChild(this.root);
  };

  UI.PanelView = PanelView;
})();
