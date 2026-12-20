/* FabKit Robotic Painting Learning Lab - fixed HD reference player.
 * Mounts the fixed reference render (assets/booth-hd.mp4) with Play/Pause, Replay, Full screen,
 * a poster fallback when autoplay is blocked, and an optional overlay drawn from window.BOOTH_HD.
 * The video NEVER changes with the learner's settings; the label says so permanently.
 * Classic script; attaches PaintLabUI.ReferencePlayer.
 */
(function () {
  'use strict';
  var UI = window.PaintLabUI = window.PaintLabUI || {};
  var LABEL = 'Reference run · fixed render · does not change with your settings';

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  function ReferencePlayer(container, options) {
    if (!(this instanceof ReferencePlayer)) return new ReferencePlayer(container, options);
    var o = this.options = options || {};
    var base = o.base != null ? o.base : 'assets/';
    this.container = container;
    this.data = o.data || window.BOOTH_HD || null;
    this.overlayOn = o.overlay !== false;
    this._raf = 0; this._vfc = 0;

    var root = this.root = el('div', 'plui-ref');
    var media = this.media = el('div', 'plui-ref-media');
    var v = this.video = document.createElement('video');
    v.className = 'plui-ref-video';
    v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true; v.controls = o.nativeControls !== false;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('loop', '');
    if (o.autoplay !== false) { v.autoplay = true; v.setAttribute('autoplay', ''); }
    if (v.controls) v.setAttribute('controls', '');
    v.setAttribute('preload', 'metadata');
    v.setAttribute('poster', o.poster || base + 'booth-hd.jpg');
    v.setAttribute('src', o.src || base + 'booth-hd.mp4');
    if (o.id) v.id = o.id;
    media.appendChild(v);
    var cv = this.canvas = el('canvas', 'plui-ref-overlay'); cv.setAttribute('aria-hidden', 'true');
    media.appendChild(cv);
    var lab = this.labelEl = el('div', 'plui-ref-label'); lab.textContent = o.label || LABEL; media.appendChild(lab);
    var fb = this.fallback = el('div', 'plui-ref-fallback');
    var fbBtn = el('button', 'plui-btn plui-btn-big', '&#9654; Play reference'); fbBtn.type = 'button';
    var fbMsg = this.fallbackMsg = el('div', 'plui-ref-fallback-msg', 'Autoplay is blocked here. Press play to watch the fixed reference run.');
    fb.appendChild(fbBtn); fb.appendChild(fbMsg); fb.hidden = true;
    media.appendChild(fb);
    root.appendChild(media);

    var bar = el('div', 'plui-ref-controls'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Reference video controls');
    var bPlay = this.btnPlay = el('button', 'plui-btn', 'Pause'); bPlay.type = 'button';
    var bRe = el('button', 'plui-btn', 'Replay'); bRe.type = 'button';
    var bFs = el('button', 'plui-btn', 'Full screen'); bFs.type = 'button';
    var bOv = this.btnOverlay = el('button', 'plui-btn', 'Overlay'); bOv.type = 'button';
    var time = this.timeEl = el('span', 'plui-ref-time', '0.0 / 12.0 s');
    [bPlay, bRe, bFs, bOv, time].forEach(function (b) { bar.appendChild(b); });
    root.appendChild(bar);
    container.appendChild(root);
    this.ctx = cv.getContext('2d');

    var self = this;
    bPlay.addEventListener('click', function () { if (v.paused) self.play(); else self.pause(); });
    bRe.addEventListener('click', function () { self.replay(); });
    bFs.addEventListener('click', function () { self.fullscreen(); });
    bOv.addEventListener('click', function () { self.setOverlay(!self.overlayOn); });
    fbBtn.addEventListener('click', function () { self.play(); });
    v.addEventListener('play', function () { self._sync(); fb.hidden = true; });
    v.addEventListener('playing', function () { fb.hidden = true; });
    v.addEventListener('pause', function () { self._sync(); self.draw(); });
    v.addEventListener('seeked', function () { self.draw(); });
    v.addEventListener('loadedmetadata', function () { self.resize(); });
    v.addEventListener('error', function () { fb.hidden = false; fbMsg.textContent = 'The reference video could not be loaded. The poster shows the same booth.'; self._showPoster(); });
    this._setOverlayBtn();
    if (window.ResizeObserver) { this._ro = new ResizeObserver(function () { self.resize(); }); this._ro.observe(media); }
    else window.addEventListener('resize', this._onWinResize = function () { self.resize(); });
    document.addEventListener('fullscreenchange', this._onFs = function () { self.resize(); });
    this.resize();
    if (o.autoplay !== false) {
      var pr = v.play();
      if (pr && pr.catch) pr.catch(function () { fb.hidden = false; self._sync(); });
    } else { fb.hidden = false; fbMsg.textContent = 'Press play to watch the fixed reference run.'; }
    this._sync();
  }

  ReferencePlayer.LABEL = LABEL;
  ReferencePlayer.prototype._showPoster = function () {
    if (this._posterImg) return;
    var img = this._posterImg = document.createElement('img');
    img.className = 'plui-ref-poster'; img.alt = 'Reference booth poster'; img.src = this.video.getAttribute('poster');
    this.media.insertBefore(img, this.canvas);
  };
  ReferencePlayer.prototype.play = function () { var self = this, p = this.video.play(); if (p && p.catch) p.catch(function () { self.fallback.hidden = false; }); };
  ReferencePlayer.prototype.pause = function () { this.video.pause(); };
  ReferencePlayer.prototype.replay = function () { try { this.video.currentTime = 0; } catch (e) { /* ignore */ } this.play(); };
  ReferencePlayer.prototype.fullscreen = function () {
    var m = this.media, v = this.video;
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    if (m.requestFullscreen) m.requestFullscreen().catch(function () { if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); });
    else if (m.webkitRequestFullscreen) m.webkitRequestFullscreen();
    else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
  };
  ReferencePlayer.prototype.setOverlay = function (on) { this.overlayOn = !!on; this._setOverlayBtn(); this.draw(); };
  ReferencePlayer.prototype._setOverlayBtn = function () {
    this.btnOverlay.textContent = this.overlayOn ? 'Overlay on' : 'Overlay off';
    this.btnOverlay.setAttribute('aria-pressed', this.overlayOn ? 'true' : 'false');
    this.btnOverlay.classList.toggle('is-active', this.overlayOn);
  };
  ReferencePlayer.prototype.update = function (state) {
    if (!state) return;
    if (state.overlay !== undefined) this.setOverlay(state.overlay);
    if (state.playing === true) this.play(); else if (state.playing === false) this.pause();
  };

  ReferencePlayer.prototype._sync = function () {
    var self = this, v = this.video;
    this.btnPlay.textContent = v.paused ? 'Play' : 'Pause';
    this.btnPlay.setAttribute('aria-label', v.paused ? 'Play reference video' : 'Pause reference video');
    if (v.paused) return;
    if (v.requestVideoFrameCallback) {
      if (this._vfc) return;
      var cb = function (now, meta) { self._vfc = 0; self.draw(meta && meta.mediaTime); if (!v.paused) self._vfc = v.requestVideoFrameCallback(cb); };
      this._vfc = v.requestVideoFrameCallback(cb);
    } else {
      if (this._raf) return;
      var tick = function () { self._raf = 0; self.draw(); if (!v.paused) self._raf = requestAnimationFrame(tick); };
      this._raf = requestAnimationFrame(tick);
    }
  };

  /* content box of the video inside its element (object-fit: contain, letterboxing) */
  ReferencePlayer.prototype.contentBox = function () {
    var v = this.video, W = v.clientWidth, H = v.clientHeight;
    var vw = v.videoWidth || (this.data && this.data.width) || 1920, vh = v.videoHeight || (this.data && this.data.height) || 1080;
    var s = Math.min(W / vw, H / vh);
    return { x: (W - vw * s) / 2 + v.offsetLeft, y: (H - vh * s) / 2 + v.offsetTop, s: s * (vw / ((this.data && this.data.width) || vw)), w: vw * s, h: vh * s };
  };

  ReferencePlayer.prototype.resize = function () {
    var m = this.media, w = m.clientWidth, h = m.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h) return;
    this.cw = w; this.ch = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.draw();
  };

  ReferencePlayer.prototype.frameIndex = function (t) {
    var D = this.data; if (!D || !D.frames) return -1;
    var fps = D.fps || 24, n = D.frames.length;
    return Math.max(0, Math.min(n - 1, Math.floor((t || 0) * fps + 1e-6)));
  };

  ReferencePlayer.prototype.draw = function (mediaTime) {
    var ctx = this.ctx, v = this.video, t = mediaTime != null ? mediaTime : v.currentTime || 0;
    if (!this.cw) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cw, this.ch);
    var dur = (this.data && this.data.seconds) || v.duration || 12;
    this.timeEl.textContent = t.toFixed(1) + ' / ' + (+dur).toFixed(1) + ' s';
    var D = this.data;
    if (!this.overlayOn || !D || !D.frames || !D.frames.length) return;
    var fi = this.frameIndex(t), F = D.frames[fi], B = this.contentBox();
    var P = function (p) { return [B.x + p[0] * B.s, B.y + p[1] * B.s]; };
    // panel outline
    if (F.corners_px) {
      ctx.beginPath(); F.corners_px.forEach(function (c, i) { var q = P(c); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath();
      ctx.setLineDash([5, 4]); ctx.strokeStyle = 'rgba(105,234,214,0.7)'; ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]);
    }
    // aim path so far
    ctx.beginPath();
    for (var i = 0; i <= fi; i++) { var q = P(D.frames[i].target_px); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
    ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(9,16,23,0.8)'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.strokeStyle = '#69ead6'; ctx.lineWidth = 1.8; ctx.stroke();
    // bell -> aim point
    var b = P(F.bell_px), a = P(F.target_px);
    ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,191,120,0.9)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(a[0], a[1]); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(b[0], b[1], 6, 0, 2 * Math.PI); ctx.strokeStyle = '#ffbf78'; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(a[0] - 7, a[1]); ctx.lineTo(a[0] + 7, a[1]); ctx.moveTo(a[0], a[1] - 7); ctx.lineTo(a[0], a[1] + 7); ctx.stroke();
  };

  ReferencePlayer.prototype.destroy = function () {
    if (this._ro) this._ro.disconnect();
    if (this._onWinResize) window.removeEventListener('resize', this._onWinResize);
    document.removeEventListener('fullscreenchange', this._onFs);
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._vfc && this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this._vfc);
    this.video.pause(); this.video.removeAttribute('src'); this.video.load();
    if (this.root.parentNode) this.root.parentNode.removeChild(this.root);
  };

  UI.ReferencePlayer = ReferencePlayer;
})();
