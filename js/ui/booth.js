/* Epson T3 SCARA Horizontal Robotic Painting Lab - "Your run" live booth stage.
 * Axonometric (parallel projection) Canvas 2D drawing in real mm world coordinates.
 * World frame: x lateral (right), y depth away from robot, z up, floor z = 0.
 * Horizontal part ET3-260 sits flat at z = 850 mm; Epson T3-B401S SCARA base at (0, -255, 940) mm.
 * Classic script; attaches PaintLabUI.Booth, PaintLabUI.panelGeom, PaintLabUI.robotSolve.
 */
(function () {
  'use strict';
  var UI = window.PaintLabUI = window.PaintLabUI || {};
  var Geom = window.PaintLab && window.PaintLab.geometry;

  /* ---------- shared horizontal part geometry ET3-260 (identical block in panelview.js) ---------- */
  if (!UI.panelGeom) {
    UI.panelGeom = (function () {
      var holes = [], slots = [];
      [-124, 124].forEach(function (x) { [-84, 0, 84].forEach(function (z) { holes.push({ x: x, z: z, r: 4.5 }); }); });
      [-84, -72, -60, 60, 72, 84].forEach(function (z) {
        [-58, 58].forEach(function (x) { slots.push({ x: x, z: z, h: 34.0, r: 3.0, kind: 'vent' }); });
      });
      var G = {
        x0: -140, x1: 140, z0: -100, z1: 100, faceZ: 850, thickness: 16, cornerR: 6,
        holes: holes, slots: slots,
        roi: { x0: -115, x1: 115, z0: -65, z1: 65 },
        centre: { x0: -25, x1: 25, z0: -25, z1: 25 },
        edges: [{ x0: -140, x1: -115, z0: -65, z1: 65 }, { x0: 115, x1: 140, z0: -65, z1: 65 }],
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

  /* ---------- Epson T3-B401S SCARA analytic IK wrapper ---------- */
  function robotSolve(lipX, lipY, standoff_mm) {
    if (Geom && Geom.solveScaraIK) return Geom.solveScaraIK(lipX, lipY, standoff_mm);
    return {
      base: [0, -255, 940], shoulder: [0, -255, 1185], elbow: [160, -95, 1185],
      elbowTop: [160, -95, 1255], wrist: [lipX, lipY, 1255],
      flange: [lipX, lipY, 850 + (standoff_mm || 180) + 90],
      lip: [lipX, lipY, 850 + (standoff_mm || 180)], reachOk: true, j1_deg: 0, j2_deg: 0, j3_mm: -90
    };
  }
  UI.robotSolve = robotSolve;

  function hexA(hex, a) {
    var h = (hex || '#69ead6').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16); return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  var VIEWS = {
    threeQuarter: { yaw: -38, elev: 28, label: 'Three-quarter' },
    front: { yaw: 0, elev: 68, label: 'Top-down part' },
    side: { yaw: -90, elev: 10, label: 'Side · stand-off' }
  };
  var YAW_MIN = -110, YAW_MAX = 50, ELEV_MIN = 4, ELEV_MAX = 78;

  var C = {
    stage: '#091017', grid: '#16222d', gridMajor: '#22323f', line: '#2a3a48', text: '#f0f6fb', muted: '#a3b6c5',
    mint: '#69ead6', amber: '#ffbf78', panel: '#cfd8df', panelEdge: '#7f93a3', hole: '#0b141b',
    epsonWhite: '#eef2f5', epsonShade: '#c6d1da', epsonGrey: '#384552', epsonBlue: '#0d63b8',
    bellTeal: '#1a8ba6', outline: '#0a1218'
  };

  /* ================================ Booth ================================ */
  function Booth(container, options) {
    if (!(this instanceof Booth)) return new Booth(container, options);
    var o = this.options = options || {};
    this.container = container;
    this.colors = Object.assign({}, C, o.colors || {});
    this.state = { bell: { x: -110, z: -52 }, standoff_mm: 180, spraying: false, footprint: null, panelTexture: null, pathTrace: [], paintColor: '#257de0', ghostPath: [] };
    this.cam = { yaw: VIEWS.threeQuarter.yaw, elev: VIEWS.threeQuarter.elev };
    this.view = 'threeQuarter';
    this._raf = 0;

    var root = this.root = document.createElement('div');
    root.className = 'plui-booth';
    var wrap = this.wrap = document.createElement('div'); wrap.className = 'plui-booth-canvaswrap';
    var cv = this.canvas = document.createElement('canvas');
    cv.className = 'plui-booth-canvas'; cv.tabIndex = 0;
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', o.ariaLabel || 'Epson T3 SCARA horizontal paint booth: robot, downward rotary bell and horizontal vented part ET3-260. Drag or use arrow keys to orbit; keys 1 2 3 pick a view.');
    wrap.appendChild(cv); root.appendChild(wrap);
    this.ctx = cv.getContext('2d');

    if (o.controls !== false) {
      var bar = this.bar = document.createElement('div'); bar.className = 'plui-viewbar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Booth view');
      var self = this; this._btns = {};
      Object.keys(VIEWS).forEach(function (k, i) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'plui-btn plui-btn-sm';
        b.textContent = VIEWS[k].label; b.setAttribute('data-view', k); b.title = 'View ' + (i + 1);
        b.addEventListener('click', function () { self.setView(k); });
        bar.appendChild(b); self._btns[k] = b;
      });
      root.appendChild(bar);
    }
    if (o.caption !== false) {
      var cap = this.captionEl = document.createElement('div'); cap.className = 'plui-caption';
      cap.innerHTML = typeof o.caption === 'string' ? o.caption :
        '<span class="plui-tag plui-tag-illu">Live SCARA IK</span> Epson T3-B401S (L1 = 225 mm, L2 = 175 mm, Z-stroke 150 mm) spraying downward (−z) onto horizontal part ET3-260 (280 × 200 mm at z = 850 mm).';
      root.appendChild(cap);
    }
    container.appendChild(root);
    this._bindInput();
    this._markView();
    this.resize();
    var selfR = this;
    if (window.ResizeObserver) { this._ro = new ResizeObserver(function () { selfR.resize(); }); this._ro.observe(container); }
    else window.addEventListener('resize', this._onWinResize = function () { selfR.resize(); });
  }

  Booth.VIEWS = VIEWS;
  Booth.prototype.setView = function (name) {
    var v = VIEWS[name]; if (!v) return;
    this.view = name; this.cam.yaw = v.yaw; this.cam.elev = v.elev;
    this._markView(); this._schedule();
    if (this.options.onViewChange) this.options.onViewChange(name, { yaw: this.cam.yaw, elev: this.cam.elev });
  };
  Booth.prototype.setCamera = function (yaw, elev) {
    this.cam.yaw = Math.max(YAW_MIN, Math.min(YAW_MAX, yaw));
    this.cam.elev = Math.max(ELEV_MIN, Math.min(ELEV_MAX, elev));
    this.view = null; this._markView(); this._schedule();
  };
  Booth.prototype.getCamera = function () { return { view: this.view, yaw: this.cam.yaw, elev: this.cam.elev }; };
  Booth.prototype._markView = function () {
    if (!this._btns) return;
    for (var k in this._btns) { var on = k === this.view; this._btns[k].classList.toggle('is-active', on); this._btns[k].setAttribute('aria-pressed', on ? 'true' : 'false'); }
  };

  Booth.prototype._bindInput = function () {
    var self = this, cv = this.canvas, drag = null;
    cv.addEventListener('pointerdown', function (e) {
      drag = { x: e.clientX, y: e.clientY, yaw: self.cam.yaw, elev: self.cam.elev, type: e.pointerType };
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      cv.classList.add('is-dragging');
    });
    cv.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dy = drag.type === 'touch' ? 0 : (e.clientY - drag.y);
      self.setCamera(drag.yaw - (e.clientX - drag.x) * 0.35, drag.elev + dy * 0.25);
    });
    function end() { drag = null; cv.classList.remove('is-dragging'); }
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('keydown', function (e) {
      var k = e.key, used = true;
      if (k === 'ArrowLeft') self.setCamera(self.cam.yaw + 5, self.cam.elev);
      else if (k === 'ArrowRight') self.setCamera(self.cam.yaw - 5, self.cam.elev);
      else if (k === 'ArrowUp') self.setCamera(self.cam.yaw, self.cam.elev + 4);
      else if (k === 'ArrowDown') self.setCamera(self.cam.yaw, self.cam.elev - 4);
      else if (k === '1') self.setView('threeQuarter');
      else if (k === '2') self.setView('front');
      else if (k === '3') self.setView('side');
      else used = false;
      if (used) e.preventDefault();
    });
  };

  Booth.prototype.update = function (state) {
    if (state) for (var k in state) if (Object.prototype.hasOwnProperty.call(state, k)) this.state[k] = state[k];
    this._schedule();
  };
  Booth.prototype._schedule = function () {
    if (this._raf) return; var self = this;
    this._raf = requestAnimationFrame(function () { self._raf = 0; self.draw(); });
  };

  Booth.prototype.resize = function () {
    var o = this.options, w = Math.max(240, this.wrap.clientWidth || this.container.clientWidth || 640);
    var h = Math.round(Math.min(o.maxHeight || 560, Math.max(300, w * 9 / 16)));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.style.height = h + 'px';
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.draw();
  };

  Booth.prototype._proj = function () {
    var yaw = this.cam.yaw * Math.PI / 180, elev = this.cam.elev * Math.PI / 180;
    var cy = Math.cos(yaw), sy = Math.sin(yaw), ce = Math.cos(elev), se = Math.sin(elev);
    // Camera basis in world (x right, y away, z up)
    var rx = cy, ry = sy, rz = 0;
    var ux = -sy * se, uy = cy * se, uz = ce;
    var cx = 0, cy0 = -70, cz = 1040; // scene focus center (mm)
    var s = Math.min(this.w / 820, this.h / 560);
    var ox = this.w * 0.52, oy = this.h * 0.54;
    return function (p) {
      var dx = p[0] - cx, dy = p[1] - cy0, dz = p[2] - cz;
      return [ox + (dx * rx + dy * ry + dz * rz) * s, oy - (dx * ux + dy * uy + dz * uz) * s];
    };
  };

  Booth.prototype.draw = function () {
    if (!this.w) return;
    var ctx = this.ctx, C = this.colors, G = UI.panelGeom, st = this.state;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.stage; ctx.fillRect(0, 0, this.w, this.h);

    var P = this._proj();
    function poly(pts, fill, stroke, lw) {
      ctx.beginPath();
      for (var i = 0; i < pts.length; i++) { var q = P(pts[i]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
    }
    function seg(a, b, stroke, lw, dash) {
      var p1 = P(a), p2 = P(b);
      ctx.beginPath(); if (dash) ctx.setLineDash(dash);
      ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]);
      ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1.5; ctx.stroke();
      if (dash) ctx.setLineDash([]);
    }
    function box(x0, x1, y0, y1, z0, z1, topCol, sideCol, frontCol, stroke) {
      poly([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], frontCol, stroke, 1);
      poly([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], sideCol, stroke, 1);
      poly([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], sideCol, stroke, 1);
      poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], topCol, stroke, 1);
    }

    // 1) Downdraft table grating surface at z = 820 mm
    var tx0 = -240, tx1 = 240, ty0 = -165, ty1 = 165, tz = 820;
    poly([[tx0, ty0, tz], [tx1, ty0, tz], [tx1, ty1, tz], [tx0, ty1, tz]], '#111b24', C.gridMajor, 1.4);
    for (var gx = -220; gx <= 220; gx += 20) seg([gx, ty0, tz], [gx, ty1, tz], C.grid, 0.9);
    for (var gy = -140; gy <= 140; gy += 40) seg([tx0, gy, tz], [tx1, gy, tz], C.grid, 0.9);

    // 4 locating pins under horizontal part ET3-260
    [[-124, -84], [124, -84], [-124, 84], [124, 84]].forEach(function (pt) {
      seg([pt[0], pt[1], tz], [pt[0], pt[1], G.faceZ - G.thickness], '#9bb0c0', 3.0);
    });

    // 2) Horizontal part ET3-260 (flat at z = 850 mm)
    var fz = G.faceZ, bz = fz - G.thickness;
    // Side rim thickness
    poly([[G.x0, G.z0, bz], [G.x1, G.z0, bz], [G.x1, G.z0, fz], [G.x0, G.z0, fz]], '#5b6c7a', C.outline, 1);
    poly([[G.x1, G.z0, bz], [G.x1, G.z1, bz], [G.x1, G.z1, fz], [G.x1, G.z0, fz]], '#4a5a66', C.outline, 1);
    poly([[G.x0, G.z0, bz], [G.x0, G.z1, bz], [G.x0, G.z1, fz], [G.x0, G.z0, fz]], '#4a5a66', C.outline, 1);

    // Top face with exact openings cutout + live painted finish texture (affine mapped onto horizontal top plane!)
    var mapTop = function (x, y) { return P([x, y, fz]); };
    ctx.save();
    ctx.beginPath();
    G.outlinePath(ctx, mapTop);
    G.openingsPath(ctx, mapTop);
    ctx.fillStyle = C.panel;
    ctx.fill('evenodd');
    ctx.clip('evenodd');
    if (st.panelTexture) {
      // Affine map canvas (0..w, 0..h) -> top face corners (x0,y1), (x1,y1), (x0,y0)
      var pTL = P([G.x0, G.z1, fz]), pTR = P([G.x1, G.z1, fz]), pBL = P([G.x0, G.z0, fz]);
      var tw = st.panelTexture.width, th = st.panelTexture.height;
      ctx.save();
      ctx.transform((pTR[0] - pTL[0]) / tw, (pTR[1] - pTL[1]) / tw, (pBL[0] - pTL[0]) / th, (pBL[1] - pTL[1]) / th, pTL[0], pTL[1]);
      ctx.drawImage(st.panelTexture, 0, 0);
      ctx.restore();
    }
    ctx.restore();
    ctx.beginPath(); G.outlinePath(ctx, mapTop); ctx.strokeStyle = C.panelEdge; ctx.lineWidth = 1.4; ctx.stroke();

    // Ghost baseline path & live traced path on the horizontal part top face
    if (st.ghostPath && st.ghostPath.length > 1) {
      ctx.beginPath();
      st.ghostPath.forEach(function (pt, idx) { var q = P([pt[0], pt[1], fz + 1]); if (idx) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
      ctx.strokeStyle = 'rgba(163,182,197,0.35)'; ctx.lineWidth = 1.2; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
    }
    if (st.pathTrace && st.pathTrace.length > 1) {
      ctx.beginPath();
      st.pathTrace.forEach(function (pt, idx) { var q = P([pt[0], pt[1], fz + 1.5]); if (idx) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
      ctx.strokeStyle = C.mint; ctx.lineWidth = 1.8; ctx.stroke();
    }

    // 3) Solve Epson T3-B401S SCARA IK
    var bx = st.bell ? st.bell.x : 0, by = st.bell ? st.bell.z : 0;
    var so = st.standoff_mm || 180;
    var ik = robotSolve(bx, by, so);

    // 4) Spray footprint ring & translucent downward cone
    var fp = st.footprint || { R0_mm: 44, sigma_mm: 14 };
    var rOuter = fp.R0_mm + 1.5 * fp.sigma_mm;
    var pLip = P(ik.lip), pAim = P([bx, by, fz]);
    if (st.spraying) {
      // Translucent spray cone from bell lip down to horizontal part
      var ringPts = [];
      for (var k = 0; k < 28; k++) {
        var a = k / 28 * Math.PI * 2;
        ringPts.push(P([bx + rOuter * Math.cos(a), by + rOuter * Math.sin(a), fz + 1]));
      }
      ctx.beginPath();
      ringPts.forEach(function (q, i) { if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
      ctx.closePath();
      ctx.fillStyle = hexA(st.paintColor || '#257de0', 0.24); ctx.fill();
      ctx.strokeStyle = hexA(st.paintColor || '#257de0', 0.72); ctx.lineWidth = 1.2; ctx.stroke();

      // Cone envelope lines
      var leftPt = ringPts[0], rightPt = ringPts[0];
      ringPts.forEach(function (q) { if (q[0] < leftPt[0]) leftPt = q; if (q[0] > rightPt[0]) rightPt = q; });
      ctx.beginPath(); ctx.moveTo(pLip[0] - 8, pLip[1]); ctx.lineTo(leftPt[0], leftPt[1]); ctx.lineTo(rightPt[0], rightPt[1]); ctx.lineTo(pLip[0] + 8, pLip[1]); ctx.closePath();
      var grad = ctx.createLinearGradient(pLip[0], pLip[1], pAim[0], pAim[1]);
      grad.addColorStop(0, hexA(st.paintColor || '#257de0', 0.45));
      grad.addColorStop(1, hexA(st.paintColor || '#257de0', 0.08));
      ctx.fillStyle = grad; ctx.fill();
    } else {
      seg(ik.lip, [bx, by, fz], 'rgba(255,191,120,0.65)', 1.2, [3, 3]);
    }
    // Stand-off dimension callout on side view
    if (this.view === 'side' || Math.abs(this.cam.yaw + 90) < 15) {
      seg([bx + 35, by, fz], [bx + 35, by, ik.lip[2]], C.amber, 1.4);
      var midSo = P([bx + 42, by, fz + so / 2]);
      ctx.fillStyle = C.amber; ctx.font = '600 12px ui-monospace, monospace';
      ctx.fillText(Math.round(so) + ' mm stand-off', midSo[0] + 4, midSo[1] + 4);
    }

    // 5) Draw Epson T3-B401S SCARA Robot
    // Pedestal & built-in controller base at (0, -255, 940)
    box(-70, 70, -335, -195, 760, 940, '#2a3642', '#1d2730', '#222d37', C.outline);
    box(-74, 74, -390, -200, 940, 1155, C.epsonWhite, C.epsonShade, '#dce4ea', C.outline);
    // Blue Epson T3 accent band
    poly([[-75, -385, 1110], [-75, -260, 1110], [-75, -260, 1132], [-75, -385, 1132]], C.epsonBlue, null);

    // Helper: thick rounded SCARA link segment
    function drawLink(a, b, widthPx, fill, stroke) {
      var p1 = P(a), p2 = P(b);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]);
      ctx.strokeStyle = stroke || C.outline; ctx.lineWidth = widthPx + 3; ctx.stroke();
      ctx.strokeStyle = fill; ctx.lineWidth = widthPx; ctx.stroke();
    }

    // Arm #1 (L1 = 225 mm, shoulder -> elbow)
    drawLink(ik.shoulder, ik.elbow, 22, C.epsonWhite, C.outline);
    // J2 vertical collar
    drawLink(ik.elbow, ik.elbowTop, 18, C.epsonGrey, C.outline);
    // Arm #2 (L2 = 175 mm, elbowTop -> wrist)
    drawLink(ik.elbowTop, ik.wrist, 20, C.epsonWhite, C.outline);

    // Corrugated black cable conduit arching from rear controller top -> Arm #2 top
    var c0 = P([0, -340, 1155]), c1 = P([0, -330, 1340]), c2 = P([(ik.elbowTop[0] + ik.wrist[0]) / 2, (ik.elbowTop[1] + ik.wrist[1]) / 2, 1365]), c3 = P([ik.elbowTop[0] * 0.4 + ik.wrist[0] * 0.6, ik.elbowTop[1] * 0.4 + ik.wrist[1] * 0.6, 1280]);
    ctx.beginPath(); ctx.moveTo(c0[0], c0[1]); ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], c3[0], c3[1]);
    ctx.strokeStyle = '#141a20'; ctx.lineWidth = 7; ctx.stroke();
    ctx.strokeStyle = '#33414e'; ctx.lineWidth = 2; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]);

    // Vertical Z-quill (J3 chrome shaft) from Arm #2 down to flange
    drawLink([ik.wrist[0], ik.wrist[1], ik.wrist[2] + 55], ik.flange, 7, '#d4dde4', C.outline);
    // Mini rotary bell atomizer (teal manifold + flared bell cup)
    drawLink(ik.flange, [ik.lip[0], ik.lip[1], ik.lip[2] + 38], 16, C.bellTeal, C.outline);
    drawLink([ik.lip[0], ik.lip[1], ik.lip[2] + 38], ik.lip, 13, '#8fa0ad', C.outline);

    // Joint telemetry HUD
    ctx.fillStyle = C.muted; ctx.font = '12px ui-monospace, monospace';
    ctx.fillText('Epson T3-B401S  J1 ' + ik.j1_deg.toFixed(1) + '°  J2 ' + ik.j2_deg.toFixed(1) + '°  Z ' + ik.j3_mm.toFixed(0) + ' mm  Stand-off ' + Math.round(so) + ' mm', 14, 22);
    if (!ik.reachOk) {
      ctx.fillStyle = '#ff6b6b'; ctx.fillText('OUT OF REACH', this.w - 110, 22);
    }
  };

  Booth.prototype.destroy = function () {
    if (this._ro) this._ro.disconnect();
    if (this._onWinResize) window.removeEventListener('resize', this._onWinResize);
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this.root.parentNode) this.root.parentNode.removeChild(this.root);
  };

  UI.Booth = Booth;
})();
