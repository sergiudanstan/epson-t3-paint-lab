/* FabKit Robotic Painting Learning Lab - paint line flow schematic.
 * Colour valves -> Z1 stack/A line -> Z2 meter -> hardener joins -> Z3a integrator -> Z3b static mixer
 * -> Z4 long mixed hose -> Z5a gun dump tee -> Z5b bell feed -> bell. Waste: dump A, gun dump valve, station.
 * Canvas 2D for the line, DOM for legend and readouts. Classic script; attaches PaintLabUI.LineView.
 */
(function () {
  'use strict';
  var UI = window.PaintLabUI = window.PaintLabUI || {};
  var MONO = 'ui-monospace, "Cascadia Mono", Consolas, monospace';
  var SPECIES = ['New colour', 'Old colour', 'Hardener', 'Solvent', 'Air'];
  var DEF_COLORS = ['#257de0', '#7d8796', '#00b894', '#f2a600', '#ee7fac']; // AUDIT 1.7, cosmetic
  var C = { stage: '#091017', card: '#101c26', line: '#2a3a48', wall: '#3a4d5e', empty: '#0c151d', text: '#f0f6fb', muted: '#a3b6c5', mint: '#69ead6', amber: '#ffbf78' };
  var VALVE_LABEL = { ACV_C2: 'Old colour', ACV_C1: 'New colour', ACV_SOLV: 'Solvent', DUMP_A: 'Dump A', DVA: 'Dose A', DVB: 'Dose B', SPV: 'Solvent purge', APV: 'Air purge', GDV: 'Gun dump', BELL_TRIGGER: 'Trigger' };

  function hexRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; var n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

  /* ---- module definitions in local units (baseline y = 0, x from 0 to w) ---- */
  function meanderPts(x0, x1, amp, pitch) {
    var pts = [[0, 0], [x0, 0]], ncol = Math.floor((x1 - x0) / pitch) + 1, r = pitch / 2, j, a;
    if (ncol % 2 === 0) ncol--;
    for (j = 0; j < ncol; j++) {
      var x = x0 + j * pitch, down = j % 2 === 0;
      var ys = j === 0 ? 0 : (down ? -amp : amp), ye = j === ncol - 1 ? 0 : (down ? amp : -amp);
      pts.push([x, ys]); pts.push([x, ye]);
      if (j < ncol - 1) for (a = 1; a < 10; a++) { var t = Math.PI - a / 10 * Math.PI; pts.push([x + r + r * Math.cos(t), ye + (down ? 1 : -1) * r * Math.sin(t)]); }
    }
    return { pts: pts, endX: x0 + (ncol - 1) * pitch };
  }

  function buildModules() {
    var hoseM = meanderPts(14, 262, 50, 20);
    hoseM.pts.push([hoseM.endX + 14, 0]); hoseM.pts.push([290, 0]);
    return [
      { id: 'stack', w: 236, zone: 'Z1', name: 'COLOUR STACK', segs: [{ p: [[150, -86], [150, 0]], t: 14 }, { p: [[150, 0], [236, 0]], t: 12 }], lab: [158, -34], labW: 76, top: 98, bot: 132,
        supplies: [{ sp: 1, valve: 'ACV_C2', y: -74, label: 'OLD COLOUR' }, { sp: 0, valve: 'ACV_C1', y: -48, label: 'NEW COLOUR' }, { sp: 3, valve: 'ACV_SOLV', y: -22, label: 'SOLVENT' }],
        waste: { x: 198, key: 'dumpA', valve: 'DUMP_A', label: 'DUMP A' } },
      { id: 'meter', w: 160, zone: 'Z2', name: 'METER', segs: [{ p: [[0, 0], [30, 0]], t: 12 }, { p: [[30, 0], [92, 0]], t: 30 }, { p: [[92, 0], [160, 0]], t: 12 }], lab: [28, -40], labW: 128, top: 64, bot: 34,
        box: [24, -21, 74, 42, 'meter'], inline: [{ valve: 'DVA', x: 128 }] },
      { id: 'mix', w: 236, zone: 'Z3a', name: 'INTEGRATOR', segs: [{ p: [[0, 0], [112, 0]], t: 12 }, { p: [[112, 0], [206, 0]], t: 42 }, { p: [[206, 0], [236, 0]], t: 12 }], lab: [114, -40], labW: 118, top: 124, bot: 30,
        drops: [{ sp: 2, valve: 'DVB', x: 18, top: -112, label: 'HARDENER' }, { sp: 3, valve: 'SPV', x: 56, top: -98, label: 'SOLVENT' }, { sp: 4, valve: 'APV', x: 92, top: -84, label: 'AIR' }] },
      { id: 'mixer', w: 150, zone: 'Z3b', name: 'STATIC MIXER', segs: [{ p: [[0, 0], [16, 0]], t: 12 }, { p: [[16, 0], [134, 0]], t: 24 }, { p: [[134, 0], [150, 0]], t: 12 }], lab: [14, -40], labW: 132, top: 64, bot: 24, elements: [16, 134] },
      { id: 'hose', w: 290, zone: 'Z4', name: 'MIXED HOSE', segs: [{ p: hoseM.pts, t: 7 }], lab: [12, -92], labW: 270, top: 108, bot: 72 },
      { id: 'gdv', w: 124, zone: 'Z5a', name: 'DUMP TEE', segs: [{ p: [[0, 0], [124, 0]], t: 12 }], lab: [8, -40], labW: 112, top: 64, bot: 132, box: [26, -17, 66, 34, 'block'],
        waste: { x: 62, key: 'gdv', valve: 'GDV', label: 'GUN DUMP' } },
      { id: 'bell', w: 214, zone: 'Z5b', name: 'BELL FEED', segs: [{ p: [[0, 0], [120, 0]], t: 12 }], lab: [8, -44], labW: 104, top: 70, bot: 132, inline: [{ valve: 'BELL_TRIGGER', x: 22 }], bell: 120,
        waste: { x: 140, key: 'station', valve: null, label: 'STATION' }, part: 196 }
    ];
  }

  function LineView(container, options) {
    if (!(this instanceof LineView)) return new LineView(container, options);
    var o = this.options = options || {};
    this.container = container;
    this.colors = (o.speciesColors || DEF_COLORS).map(hexRgb);
    this.colorHex = (o.speciesColors || DEF_COLORS).slice();
    this.names = o.speciesNames || SPECIES;
    this.state = { zones: [], valves: {}, outlet: null, flows: {}, bell: [0, 0, 0, 0, 0], waste: { dumpA: [0, 0, 0, 0, 0], gdv: [0, 0, 0, 0, 0], station: [0, 0, 0, 0, 0] }, part: [0, 0, 0, 0, 0] };
    this.modules = buildModules();
    this._t0 = performance.now(); this._raf = 0; this._anim = 0;

    var root = this.root = document.createElement('div'); root.className = 'plui-line';
    var cv = this.canvas = document.createElement('canvas'); cv.className = 'plui-line-canvas';
    cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', o.ariaLabel || 'Paint line schematic from colour valves to the bell, filled with the current fluid in each zone.');
    root.appendChild(cv);
    var foot = document.createElement('div'); foot.className = 'plui-line-foot';
    // legend
    var leg = document.createElement('div'); leg.className = 'plui-legend';
    var self = this;
    this.names.forEach(function (n, i) { var s = document.createElement('span'); s.className = 'plui-legend-item'; s.innerHTML = '<i style="background:' + self.colorHex[i] + '"></i>' + n; leg.appendChild(s); });
    var note = document.createElement('span'); note.className = 'plui-legend-note'; note.textContent = 'Colours are cosmetic'; leg.appendChild(note);
    foot.appendChild(leg);
    // bell readout
    var bell = this.bellEl = document.createElement('div'); bell.className = 'plui-readout plui-readout-bell';
    bell.innerHTML = '<div class="plui-readout-h"></div><div class="plui-stack"></div><div class="plui-readout-v"></div>';
    bell.firstChild.textContent = o.bellLabel || 'At the bell';
    foot.appendChild(bell);
    // waste counters
    var wb = this.wasteEl = document.createElement('div'); wb.className = 'plui-waste';
    this._wasteRows = {};
    [['dumpA', 'Dump A'], ['gdv', 'Gun dump'], ['station', 'Station'], ['part', 'To part']].forEach(function (p) {
      var r = document.createElement('div'); r.className = 'plui-waste-row' + (p[0] === 'part' ? ' is-part' : '');
      r.innerHTML = '<span class="plui-waste-k">' + p[1] + '</span><div class="plui-stack plui-stack-sm"></div><span class="plui-waste-v">0.0 mL</span>';
      wb.appendChild(r); self._wasteRows[p[0]] = r;
    });
    foot.appendChild(wb);
    root.appendChild(foot);
    container.appendChild(root);
    this.ctx = cv.getContext('2d');
    this.resize();
    if (window.ResizeObserver) { this._ro = new ResizeObserver(function () { self.resize(); }); this._ro.observe(container); }
    else window.addEventListener('resize', this._onWinResize = function () { self.resize(); });
  }

  LineView.prototype.update = function (state) {
    if (state) for (var k in state) if (Object.prototype.hasOwnProperty.call(state, k)) this.state[k] = state[k];
    this._zoneMap = {};
    var zs = this.state.zones || [];
    for (var i = 0; i < zs.length; i++) this._zoneMap[zs[i].id] = zs[i];
    this._updateDom();
    this._schedule();
    this._ensureAnim();
  };

  LineView.prototype._anyFlow = function () { var f = this.state.flows || {}; for (var k in f) if (f[k] > 0) return true; return false; };
  LineView.prototype._ensureAnim = function () {
    var self = this;
    if (this._anim || !this._anyFlow() || this.options.animate === false) return;
    var last = 0;
    function tick(now) {
      if (!self._anyFlow() || !self.root.isConnected) { self._anim = 0; return; }
      if (now - last > 32) { last = now; self.draw(); }
      self._anim = requestAnimationFrame(tick);
    }
    this._anim = requestAnimationFrame(tick);
  };
  LineView.prototype._schedule = function () {
    if (this._raf) return; var self = this;
    this._raf = requestAnimationFrame(function () { self._raf = 0; self.draw(); });
  };

  /* ---- layout: pack modules into rows ---- */
  LineView.prototype.resize = function () {
    var w = Math.max(280, this.root.clientWidth || this.container.clientWidth || 800);
    var mods = this.modules, total = 0, i;
    for (i = 0; i < mods.length; i++) total += mods[i].w;
    var pad = 10, avail = w - 2 * pad, s, rows;
    if (total * 0.78 <= avail) { s = Math.min(1.15, avail / total); rows = [mods.slice()]; }
    else {
      // fewest rows wins; among equal row counts the largest scale wins (scale floor 0.62)
      var best = null;
      for (var sc = 1; sc >= 0.62 - 1e-9; sc -= 0.02) {
        var maxW = 0; mods.forEach(function (m) { maxW = Math.max(maxW, m.w * sc); });
        if (maxW > avail) continue;
        var rr = this._pack(avail, sc);
        if (!best || rr.length < best.rows.length) best = { s: sc, rows: rr };
      }
      if (!best) { s = avail / 290; best = { s: s, rows: this._pack(avail, s) }; }
      s = best.s; rows = best.rows;
    }
    this.s = s;
    var y = 0;
    this.layout = [];
    for (var r = 0; r < rows.length; r++) {
      var rw = 0, top = 0, bot = 0;
      rows[r].forEach(function (m) { rw += m.w * s; top = Math.max(top, m.top); bot = Math.max(bot, m.bot); });
      var x = pad + Math.max(0, (avail - rw) / 2);
      for (var j = 0; j < rows[r].length; j++) {
        var m = rows[r][j];
        this.layout.push({ m: m, ox: x, oy: y + top * s + 6, row: r, first: j === 0, last: j === rows[r].length - 1 });
        x += m.w * s;
      }
      y += (top + bot) * s + 12;
    }
    this.rows = rows.length;
    this.w = w; this.h = Math.round(y);
    var dpr = this.dpr = Math.min(this.options.maxDpr || 2, window.devicePixelRatio || 1);
    this.canvas.style.height = this.h + 'px';
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(this.h * dpr);
    this._geom();
    this.draw();
  };
  LineView.prototype._pack = function (avail, s) {
    var rows = [[]], cw = 0;
    this.modules.forEach(function (m) {
      if (cw + m.w * s > avail + 0.5 && rows[rows.length - 1].length) { rows.push([]); cw = 0; }
      rows[rows.length - 1].push(m); cw += m.w * s;
    });
    return rows;
  };

  /* precompute screen polylines with cumulative arc length */
  LineView.prototype._geom = function () {
    var s = this.s;
    this.layout.forEach(function (L) {
      var segs = [], total = 0;
      L.m.segs.forEach(function (sg) {
        var pts = sg.p.map(function (p) { return [L.ox + p[0] * s, L.oy + p[1] * s]; });
        for (var i = 0; i < pts.length - 1; i++) {
          var len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
          if (len < 1e-6) continue;
          segs.push({ a: pts[i], b: pts[i + 1], s0: total, len: len, t: sg.t * s });
          total += len;
        }
      });
      L.segs = segs; L.total = total;
    });
  };

  function mix(colors, f) {
    var r = 0, g = 0, b = 0, t = 0;
    for (var i = 0; i < 5; i++) { var v = f && f[i] > 0 ? f[i] : 0; r += colors[i][0] * v; g += colors[i][1] * v; b += colors[i][2] * v; t += v; }
    if (t <= 1e-9) return null;
    return 'rgb(' + Math.round(r / t) + ',' + Math.round(g / t) + ',' + Math.round(b / t) + ')';
  }
  function sum(a) { var t = 0; if (a) for (var i = 0; i < a.length; i++) t += +a[i] || 0; return t; }

  LineView.prototype.draw = function () {
    var ctx = this.ctx, s = this.s, S = this.state, self = this, now = performance.now();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.stage; ctx.fillRect(0, 0, this.w, this.h);
    ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    var V = S.valves || {}, flows = S.flows || {}, zm = this._zoneMap || {};
    var lastBin = function (zid) { var z = zm[zid]; return z && z.bins && z.bins.length ? z.bins[z.bins.length - 1] : null; };
    var firstBin = function (zid) { var z = zm[zid]; return z && z.bins && z.bins.length ? z.bins[0] : null; };

    this.layout.forEach(function (L) {
      var m = L.m, X = function (x) { return L.ox + x * s; }, Y = function (y) { return L.oy + y * s; };
      var zone = zm[m.zone], q = +flows[m.zone] || 0;

      /* supplies into the colour stack */
      if (m.supplies) m.supplies.forEach(function (sp) {
        var open = !!V[sp.valve];
        self._pipe([[X(4), Y(sp.y)], [X(150), Y(sp.y)]], 6 * s, self.colors[sp.sp], open ? 1 : 0.45);
        if (open && q > 0) self._flowDash([[X(4), Y(sp.y)], [X(150), Y(sp.y)]], now, q);
        self._valve(X(104), Y(sp.y), 'h', open);
        self._txt(sp.label, X(4), Y(sp.y) - 9, open ? C.text : C.muted, 'left', 9);
      });
      /* drops into the integrator inlet: hardener, solvent purge, air purge */
      if (m.drops) m.drops.forEach(function (d) {
        var open = !!V[d.valve];
        self._pipe([[X(d.x), Y(d.top)], [X(d.x), Y(-6)]], 6 * s, self.colors[d.sp], open ? 1 : 0.45);
        if (open && q > 0) self._flowDash([[X(d.x), Y(d.top)], [X(d.x), Y(-6)]], now, q);
        self._valve(X(d.x), Y(-44), 'v', open);
        self._txt(d.label, X(d.x) + 6, Y(d.top) + 1, open ? C.text : C.muted, 'left', 9);
      });

      /* waste branch */
      if (m.waste) {
        var w = m.waste, active = S.outlet === w.key;
        var src = m.id === 'stack' ? lastBin('Z1') : m.id === 'gdv' ? lastBin('Z5a') : lastBin('Z5b');
        var y0 = m.id === 'bell' ? 8 : 6, bp = [[X(w.x), Y(y0)], [X(w.x), Y(70)]];
        self._pipe(bp, 7 * s, null, 1, active ? src : null);
        var upQ = m.id === 'stack' ? flows.Z1 : m.id === 'gdv' ? flows.Z5a : flows.Z5b;
        if (active && upQ > 0) self._flowDash(bp, now, upQ);
        if (w.valve) self._valve(X(w.x), Y(38), 'v', !!V[w.valve]);
        self._cup(X(w.x), Y(72), s, (S.waste || {})[w.key], w.label, active);
      }

      /* zone pipe with bins */
      self._zonePipe(L, zone);
      if (q > 0) self._flowDash(L.segs.map(function (sg) { return sg.a; }).concat([L.segs[L.segs.length - 1].b]), now, q);

      /* bodies drawn over the fluid: meter, gun block, mixer elements */
      if (m.box) {
        var b = m.box; ctx.strokeStyle = '#8aa0b2'; ctx.lineWidth = 1.4;
        ctx.strokeRect(X(b[0]), Y(b[1]), b[2] * s, b[3] * s);
        if (b[4] === 'meter') {
          ctx.strokeStyle = 'rgba(9,16,23,0.55)'; ctx.lineWidth = 1.2;
          var cx = X(b[0] + b[2] / 2), cy = Y(0), rr = 9 * s;
          ctx.beginPath(); ctx.arc(cx - rr * 0.8, cy, rr, 0, 2 * Math.PI); ctx.stroke();
          ctx.beginPath(); ctx.arc(cx + rr * 0.8, cy, rr, 0, 2 * Math.PI); ctx.stroke();
        }
      }
      if (m.elements) {
        var e0 = m.elements[0], e1 = m.elements[1], n = 8, ew = (e1 - e0) / n;
        ctx.strokeStyle = 'rgba(9,16,23,0.6)'; ctx.lineWidth = 1.4;
        for (var i = 0; i < n; i++) {
          var xa = X(e0 + i * ew), xb = X(e0 + (i + 1) * ew), ht = 10 * s, dir = i % 2 ? 1 : -1;
          ctx.beginPath(); ctx.moveTo(xa, Y(0) - dir * ht); ctx.bezierCurveTo(xa + (xb - xa) * 0.5, Y(0) - dir * ht, xa + (xb - xa) * 0.5, Y(0) + dir * ht, xb, Y(0) + dir * ht); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(xb, Y(-11)); ctx.lineTo(xb, Y(11)); ctx.stroke();
        }
      }
      if (m.inline) m.inline.forEach(function (iv) { self._valve(X(iv.x), Y(0), 'h', !!V[iv.valve], true); self._txt(VALVE_LABEL[iv.valve].toUpperCase(), X(iv.x), Y(20), V[iv.valve] ? C.mint : C.muted, 'center', 9); });

      /* bell + part */
      if (m.bell !== undefined) {
        var bx = X(m.bell), bcol = mix(self.colors, S.bell) || '#1a2631';
        ctx.beginPath(); ctx.moveTo(bx, Y(-9)); ctx.lineTo(bx + 20 * s, Y(-24)); ctx.lineTo(bx + 20 * s, Y(24)); ctx.lineTo(bx, Y(9)); ctx.closePath();
        ctx.fillStyle = bcol; ctx.fill(); ctx.strokeStyle = '#dfe8ee'; ctx.lineWidth = 1.4; ctx.stroke();
        self._txt('BELL', bx + 10 * s, Y(-34), C.text, 'center', 9);
        var px = X(m.part), onPart = S.outlet === 'part';
        ctx.fillStyle = onPart ? '#cfd8df' : '#3a4b59'; ctx.fillRect(px, Y(-44), 6 * s, 88 * s);
        self._txt('PART', px + 3 * s, Y(-54), onPart ? C.text : C.muted, 'center', 9);
        if (onPart && bcol) {
          var g = ctx.createLinearGradient(bx + 20 * s, 0, px, 0);
          g.addColorStop(0, bcol.replace('rgb(', 'rgba(').replace(')', ',0.75)')); g.addColorStop(1, bcol.replace('rgb(', 'rgba(').replace(')', ',0.2)'));
          ctx.beginPath(); ctx.moveTo(bx + 20 * s, Y(-22)); ctx.lineTo(px, Y(-40)); ctx.lineTo(px, Y(40)); ctx.lineTo(bx + 20 * s, Y(22)); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
        }
        self._txt(sum(S.part).toFixed(1) + ' mL', px + 3 * s, Y(56), onPart ? C.text : C.muted, 'center', 9.5);
      }

      /* zone label */
      var lab = zone && zone.label ? zone.label : m.name;
      var vol = zone && zone.volume_mL != null ? (+zone.volume_mL).toFixed(zone.volume_mL < 10 ? 2 : 1) + ' mL' : '';
      if (zone && zone.note) vol += ' · ' + zone.note;
      var lines = self._wrap(m.zone + ' · ' + String(lab).toUpperCase(), Math.max(40, m.labW * s), 9.5), ly = Y(m.lab[1]) - 12 * (lines.length - 1);
      lines.forEach(function (tx, li) { self._txt(tx, X(m.lab[0]), ly + 12 * li, q > 0 ? C.mint : C.text, 'left', 9.5); });
      if (vol) self._txt(vol, X(m.lab[0]), Y(m.lab[1]) + 12, C.muted, 'left', 9.5);

      /* wrap markers */
      if (L.last && L.row < self.rows - 1) self._arrow(X(m.w) + 1, Y(0), 'out');
      if (L.first && L.row > 0) self._arrow(X(0) - 1, Y(0), 'in');
    });
  };

  /* fluid-filled pipe along a zone polyline: wall, empty bore, then bins by arc length */
  LineView.prototype._zonePipe = function (L, zone) {
    var ctx = this.ctx, segs = L.segs, i, j, self = this;
    if (!segs.length) return;
    // wall + empty bore
    segs.forEach(function (sg) { ctx.strokeStyle = C.wall; ctx.lineWidth = sg.t + 4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(sg.a[0], sg.a[1]); ctx.lineTo(sg.b[0], sg.b[1]); ctx.stroke(); });
    segs.forEach(function (sg) { ctx.strokeStyle = C.empty; ctx.lineWidth = sg.t; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(sg.a[0], sg.a[1]); ctx.lineTo(sg.b[0], sg.b[1]); ctx.stroke(); });
    ctx.lineCap = 'butt';
    var bins = zone && zone.bins, n = bins ? bins.length : 0;
    if (!n) return;
    var tot = L.total, cols = new Array(n);
    for (j = 0; j < n; j++) cols[j] = mix(self.colors, bins[j]);
    var colorAt = function (sArc) { var b = Math.min(n - 1, Math.max(0, Math.floor(sArc / tot * n))); return cols[b]; };
    for (i = 0; i < segs.length; i++) {
      var sg = segs[i], ft = Math.max(1, sg.t - 1.5), ux = (sg.b[0] - sg.a[0]) / sg.len, uy = (sg.b[1] - sg.a[1]) / sg.len;
      var jb = Math.max(0, Math.floor(sg.s0 / tot * n)), je = Math.min(n - 1, Math.floor((sg.s0 + sg.len) / tot * n - 1e-9));
      ctx.lineWidth = ft;
      for (j = jb; j <= je; j++) {
        if (!cols[j]) continue;
        var a = Math.max(sg.s0, j / n * tot) - sg.s0, b = Math.min(sg.s0 + sg.len, (j + 1) / n * tot) - sg.s0;
        a = Math.max(0, a - 0.6); b = Math.min(sg.len, b + 0.6);
        ctx.strokeStyle = cols[j]; ctx.beginPath();
        ctx.moveTo(sg.a[0] + ux * a, sg.a[1] + uy * a); ctx.lineTo(sg.a[0] + ux * b, sg.a[1] + uy * b); ctx.stroke();
      }
      // fill the joint at the segment end with the colour there
      if (i < segs.length - 1) { var cj = colorAt(sg.s0 + sg.len); if (cj) { ctx.fillStyle = cj; ctx.beginPath(); ctx.arc(sg.b[0], sg.b[1], Math.min(ft, segs[i + 1].t - 1.5) / 2, 0, 2 * Math.PI); ctx.fill(); } }
    }
    // subtle bore highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1;
    segs.forEach(function (sg) { if (Math.abs(sg.a[1] - sg.b[1]) < 0.01 && sg.t > 6) { ctx.beginPath(); ctx.moveTo(sg.a[0], sg.a[1] - sg.t * 0.28); ctx.lineTo(sg.b[0], sg.b[1] - sg.t * 0.28); ctx.stroke(); } });
  };

  /* simple pipe: pure colour (rgb array) at alpha, or composition bin */
  LineView.prototype._pipe = function (pts, t, rgb, alpha, bin) {
    var ctx = this.ctx;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.strokeStyle = C.wall; ctx.lineWidth = t + 3; ctx.stroke();
    var col = rgb ? rgba(rgb, alpha) : (bin ? mix(this.colors, bin) : null);
    ctx.strokeStyle = col || C.empty; ctx.lineWidth = Math.max(1, t - 1); ctx.stroke();
    ctx.lineCap = 'butt';
  };
  LineView.prototype._flowDash = function (pts, now, q) {
    var ctx = this.ctx, sp = 14 + 10 * Math.log10(1 + q / 30);
    ctx.save(); ctx.setLineDash([2, 9]); ctx.lineDashOffset = -(now / 1000) * sp * 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.6; ctx.stroke(); ctx.restore();
  };
  LineView.prototype._valve = function (x, y, dir, open, big) {
    var ctx = this.ctx, r = (big ? 8 : 6.5) * Math.max(0.8, this.s);
    ctx.beginPath();
    if (dir === 'h') { ctx.moveTo(x - r, y - r * 0.8); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x + r, y - r * 0.8); ctx.lineTo(x - r, y + r * 0.8); }
    else { ctx.moveTo(x - r * 0.8, y - r); ctx.lineTo(x + r * 0.8, y + r); ctx.lineTo(x - r * 0.8, y + r); ctx.lineTo(x + r * 0.8, y - r); }
    ctx.closePath();
    if (open) { ctx.save(); ctx.shadowColor = 'rgba(105,234,214,0.8)'; ctx.shadowBlur = 8; ctx.fillStyle = C.mint; ctx.fill(); ctx.restore(); ctx.strokeStyle = '#d9fff8'; }
    else { ctx.fillStyle = '#16222c'; ctx.fill(); ctx.strokeStyle = '#7f93a3'; }
    ctx.lineWidth = 1.2; ctx.stroke();
  };
  LineView.prototype._cup = function (x, y, s, vol, label, active) {
    var ctx = this.ctx, w0 = 22 * s, w1 = 16 * s, h = 30 * s, tot = sum(vol);
    ctx.beginPath(); ctx.moveTo(x - w0, y); ctx.lineTo(x - w1, y + h); ctx.lineTo(x + w1, y + h); ctx.lineTo(x + w0, y); ctx.closePath();
    ctx.fillStyle = '#0c151d'; ctx.fill();
    if (tot > 0) {
      var lvl = (1 - Math.exp(-tot / 120)) * h, acc = 0;
      ctx.save(); ctx.clip();
      for (var i = 0; i < 5; i++) {
        var v = +vol[i] || 0; if (v <= 0) continue;
        var hh = lvl * v / tot;
        ctx.fillStyle = rgba(this.colors[i], 0.95); ctx.fillRect(x - w0, y + h - acc - hh, 2 * w0, hh + 0.5); acc += hh;
      }
      ctx.restore();
    }
    ctx.strokeStyle = active ? C.amber : '#7f93a3'; ctx.lineWidth = active ? 1.8 : 1.2;
    ctx.beginPath(); ctx.moveTo(x - w0, y); ctx.lineTo(x - w1, y + h); ctx.lineTo(x + w1, y + h); ctx.lineTo(x + w0, y); ctx.stroke();
    this._txt(label, x, y + h + 11, active ? C.amber : C.muted, 'center', 9);
    this._txt(tot.toFixed(1) + ' mL', x, y + h + 23, active ? C.text : C.muted, 'center', 9.5);
  };
  LineView.prototype._arrow = function (x, y, kind) {
    var ctx = this.ctx;
    ctx.fillStyle = C.muted;
    ctx.beginPath();
    if (kind === 'out') { ctx.moveTo(x, y - 6); ctx.lineTo(x + 8, y); ctx.lineTo(x, y + 6); }
    else { ctx.moveTo(x - 8, y - 6); ctx.lineTo(x, y); ctx.lineTo(x - 8, y + 6); }
    ctx.closePath(); ctx.fill();
  };
  LineView.prototype._wrap = function (t, maxW, size) {
    var ctx = this.ctx; ctx.font = '600 ' + Math.max(8.5, size || 10) + 'px ' + MONO;
    var words = t.split(' '), out = [], cur = '';
    words.forEach(function (wd) { var nx = cur ? cur + ' ' + wd : wd; if (cur && ctx.measureText(nx).width > maxW) { out.push(cur); cur = wd; } else cur = nx; });
    if (cur) out.push(cur);
    return out;
  };
  LineView.prototype._txt = function (t, x, y, col, align, size) {
    var ctx = this.ctx; ctx.font = '600 ' + Math.max(8.5, size || 10) + 'px ' + MONO;
    ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = col; ctx.fillText(t, x, y);
  };

  LineView.prototype._stackHtml = function (f, scale) {
    var t = sum(f), html = '', self = this;
    if (t <= 0) return '<span class="plui-stack-empty"></span>';
    f.forEach(function (v, i) { if (v > 0) html += '<span style="width:' + (v / t * 100 * (scale || 1)).toFixed(3) + '%;background:' + self.colorHex[i] + '"></span>'; });
    return html;
  };
  LineView.prototype._updateDom = function () {
    var S = this.state, self = this, b = S.bell || [0, 0, 0, 0, 0], t = sum(b);
    this.bellEl.querySelector('.plui-stack').innerHTML = this._stackHtml(b);
    var parts = [];
    if (t > 0) b.forEach(function (v, i) { var p = v / t * 100; if (p >= 0.05) parts.push('<span><i style="background:' + self.colorHex[i] + '"></i>' + self.names[i] + ' ' + (p >= 10 ? p.toFixed(0) : p.toFixed(1)) + '%</span>'); });
    this.bellEl.querySelector('.plui-readout-v').innerHTML = parts.length ? parts.join('') : '<span>Empty</span>';
    var W = S.waste || {}, maxT = 0;
    ['dumpA', 'gdv', 'station'].forEach(function (k) { maxT = Math.max(maxT, sum(W[k])); });
    maxT = Math.max(maxT, sum(S.part), 1e-9);
    ['dumpA', 'gdv', 'station', 'part'].forEach(function (k) {
      var v = k === 'part' ? S.part : W[k], r = self._wasteRows[k], tot = sum(v);
      r.querySelector('.plui-stack').innerHTML = v ? self._stackHtml(v, tot / maxT) : '';
      r.querySelector('.plui-waste-v').textContent = tot.toFixed(1) + ' mL';
      r.classList.toggle('is-active', S.outlet === k);
    });
  };

  LineView.prototype.destroy = function () {
    if (this._ro) this._ro.disconnect();
    if (this._onWinResize) window.removeEventListener('resize', this._onWinResize);
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._anim) cancelAnimationFrame(this._anim);
    if (this.root.parentNode) this.root.parentNode.removeChild(this.root);
  };

  LineView.SPECIES = SPECIES;
  LineView.DEFAULT_COLORS = DEF_COLORS;
  LineView.VALVES = VALVE_LABEL;
  UI.LineView = LineView;
})();
