/* FabKit Robotic Painting Lab - page wiring: stage tabs, reference clip, booth, paint line, panel inspection,
 * transport bar, step selector. Steps live in app_steps.js, trials in app_trials.js.
 */
(function () {
  'use strict';
  var Lab = window.Lab, UI = window.PaintLabUI, PL = window.PaintLab, $ = Lab.$, E = Lab.engine;
  var S = Lab.S = { step: null, live: false, view: 'dose', colour: Lab.NEW_COLOURS[0].hex, cur: null, dirty: true, probe: { x_mm: 0, z_mm: 0 } };
  var params = {}; location.search.replace(/^\?/, '').split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); params[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); });
  Lab.params = params;

  /* ------------------------------------------------------------------ components */
  var basePath = PL.geometry.makePath({});
  var basePairs = Array.prototype.map.call(basePath.x_mm, function (x, k) { return [x, basePath.z_mm[k]]; });
  var booth = Lab.booth = new UI.Booth($('stageLive'), { ariaLabel: 'Your run: live booth model. Drag or use arrow keys to orbit.', maxHeight: 560 });
  var ref = Lab.ref = new UI.ReferencePlayer($('stageRef'), { id: 'reference', base: 'assets/' });
  var lineView = Lab.lineView = new UI.LineView($('lineView'), { bellLabel: 'In the bell feed (next out)', ariaLabel: 'Paint line from the colour valves to the bell, filled with the live line model.' });
  var panel = Lab.panel = new UI.PanelView($('panelView'), { labels: ['Your run', ''], view: Lab.CROP, maxHeight: 520, onProbe: function (p) { S.probe = p; S.probeMoved = true; Lab.invalidate(); },
    ariaLabel: 'Panel inspection map. Click or use arrow keys to move the probe.' });
  booth.update({ bell: { x: basePath.x_mm[0], z: basePath.z_mm[0] }, spraying: false, standoff_mm: 180, ghostPath: null, paintColor: S.colour });

  /* ------------------------------------------------------------------ stage tabs + first action */
  function showTab(which) {
    var live = which === 'live';
    $('stageLive').hidden = !live; $('stageRef').hidden = live;
    $('tabLive').classList.toggle('is-on', live); $('tabRef').classList.toggle('is-on', !live);
    $('tabLive').setAttribute('aria-selected', live ? 'true' : 'false'); $('tabRef').setAttribute('aria-selected', live ? 'false' : 'true');
    if (live) { booth.resize(); Lab.invalidate(); } else ref.resize();
  }
  /** First learner action: pause the clip and switch to the live model. The action itself runs right after. */
  Lab.goLive = function () {
    if (!S.live) { S.live = true; ref.pause(); }
    if ($('stageLive').hidden) showTab('live');
  };
  $('tabLive').addEventListener('click', function () { Lab.goLive(); });
  $('tabRef').addEventListener('click', function () { showTab('ref'); });
  $('tabLive').addEventListener('keydown', tabKeys); $('tabRef').addEventListener('keydown', tabKeys);
  function tabKeys(e) { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { var t = e.target.id === 'tabLive' ? $('tabRef') : $('tabLive'); t.focus(); t.click(); e.preventDefault(); } }
  function isAction(t) { return t && t.closest && t.closest('button, input, select, [role=radio]'); }
  ['controlCard', 'transport', 'inspectArea'].forEach(function (id) {
    $(id).addEventListener('click', function (e) { if (isAction(e.target)) Lab.goLive(); }, true);
    $(id).addEventListener('input', function () { Lab.goLive(); }, true);
    $(id).addEventListener('change', function () { Lab.goLive(); }, true);
  });

  /* ------------------------------------------------------------------ transport */
  $('btnRun').addEventListener('click', function () {
    if (E.job) { if (E.paused) E.resume(); else E.pause(); }
    else if (S.step && S.step.run) S.step.run();
    else setStatus(S.step && S.step.idleHint || 'Choose an action in the controls.');
    Lab.invalidate();
  });
  $('btnRestart').addEventListener('click', function () { Lab.restart(); });
  $('btnSkip').addEventListener('click', function () {
    if (E.job) E.skip(); else setStatus('Nothing is running. Start a run first.');
  });
  Array.prototype.forEach.call(document.querySelectorAll('.sp'), function (b) {
    b.addEventListener('click', function () { E.setSpeed(+b.getAttribute('data-speed')); syncSpeed(); });
  });
  function syncSpeed() { Array.prototype.forEach.call(document.querySelectorAll('.sp'), function (b) { var on = +b.getAttribute('data-speed') === E.speed; b.classList.toggle('is-active', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); }); }
  syncSpeed();
  var statusOverride = null;
  function setStatus(t) { statusOverride = t; $('status').textContent = t; }
  Lab.setStatus = setStatus;

  /* ------------------------------------------------------------------ panel views */
  Array.prototype.forEach.call(document.querySelectorAll('.vw'), function (b) {
    b.addEventListener('click', function () { if (b.disabled) return; S.view = b.getAttribute('data-view'); syncViews(); Lab.invalidate(true); });
  });
  function syncViews() {
    var compOk = !!(S.step && S.step.line);
    if (!compOk && S.view === 'comp') S.view = 'dose';
    Array.prototype.forEach.call(document.querySelectorAll('.vw'), function (b) {
      var v = b.getAttribute('data-view'), on = v === S.view;
      b.classList.toggle('is-active', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
      if (v === 'comp') { b.disabled = !compOk; b.title = compOk ? 'Old colour and solvent share of what landed' : 'Only for runs with a colour change'; }
    });
    $('legend').innerHTML = Lab.legendHTML(S.view);
  }
  Lab.syncViews = syncViews;

  /* ------------------------------------------------------------------ steps */
  var nav = $('stepNav'), sel = $('stepSelect');
  Lab.STEPS.forEach(function (st) {
    var b = Lab.el('button', 'stepbtn', st.label); b.type = 'button'; b.setAttribute('data-step', st.id); b.setAttribute('aria-current', 'false');
    b.addEventListener('click', function () { Lab.setStep(st.id); });
    nav.appendChild(b);
    var o = document.createElement('option'); o.value = st.id; o.textContent = st.label; sel.appendChild(o);
  });
  sel.addEventListener('change', function () { Lab.setStep(sel.value); });

  Lab.setStep = function (id) {
    var st = Lab.STEPS.filter(function (s) { return s.id === id; })[0] || Lab.STEPS[0];
    if (S.step && S.step.leave) S.step.leave();
    E.reset();
    S.step = st; S.cur = null; statusOverride = null;
    Array.prototype.forEach.call(nav.children, function (b) { var on = b.getAttribute('data-step') === st.id; b.classList.toggle('is-on', on); b.setAttribute('aria-current', on ? 'step' : 'false'); });
    sel.value = st.id;
    $('question').textContent = st.question;
    $('lineArea').hidden = !st.line; $('lab').classList.toggle('has-line', !!st.line);
    var card = $('controlCard'); card.innerHTML = '';
    st.build(card);
    st.reset();
    syncViews();
    if (st.line) lineView.resize();
    panel.resize();
    Lab.invalidate(true);
  };
  Lab.restart = function () { E.reset(); statusOverride = null; if (S.step) S.step.reset(); Lab.invalidate(true); };

  /* ------------------------------------------------------------------ drawing */
  var finishCv = Lab.mkCanvas(), mapCv = Lab.mkCanvas(), lastKey = '', lastFinishKey = '';
  Lab.invalidate = function (force) { S.dirty = true; if (force) { lastKey = ''; lastFinishKey = ''; } };
  E.on(function () { S.dirty = true; });

  function curDep() { var c = S.cur; if (!c) return null; return c.sess ? (c.sess.spray ? c.sess.spray.dep : null) : (c.spr ? c.spr.dep : c.dep || null); }
  Lab.curDep = curDep;
  function raw(dep) { return dep ? dep._raw : null; }

  function draw() {
    S.dirty = false;
    var c = S.cur, dep = curDep(), path = (c && c.path) || basePath;
    // transport
    $('clock').textContent = Lab.clockText(E.clock());
    var run = $('btnRun');
    run.textContent = E.job ? (E.paused ? 'Resume' : 'Pause') : (S.step && S.step.runLabel || 'Run');
    run.setAttribute('aria-pressed', E.job && !E.paused ? 'true' : 'false');
    run.classList.toggle('is-running', !!(E.job && !E.paused));
    var prog = $('progress');
    if (E.job && E.job.total) { prog.hidden = false; $('progressBar').style.width = (100 * Math.min(1, E.job.done / E.job.total)).toFixed(1) + '%'; prog.classList.toggle('is-skip', E.skipping); }
    else prog.hidden = true;
    var stTxt = S.step && S.step.status ? S.step.status() : '';
    if (E.job) statusOverride = null;
    $('status').textContent = statusOverride || stTxt || '';
    // booth
    var pose = 0, spraying = false, count = dep ? dep.count : 0;
    if (c && c.sess) { var pn = c.sess.poseNow(); pose = pn > 0 ? pn - 1 : 0; spraying = !!(c.sess.activity && c.sess.phase && c.sess.phase.outlet === 'part' && c.sess.spray); if (c.sess.sprayDone) pose = path.n - 1; }
    else if (dep) { pose = Math.max(0, count - 1); spraying = !!(c.spr && c.spr.activity); }
    if (dep && c && c.complete) pose = path.n - 1;
    pose = Math.min(path.n - 1, pose);
    var fanS = c && c.fan || 1, so = c && c.standoff_mm || 180;
    var fKey = (dep ? dep.count + ':' + (c.uid || 0) : 'none') + ':' + S.colour;
    if (fKey !== lastFinishKey) {
      lastFinishKey = fKey;
      if (dep) Lab.paintMap(finishCv, 'finish', { dose: raw(dep).dose, k: 1000, old: raw(dep).layers[0], colour: S.colour });
    }
    var trace = []; if (dep && count > 0) for (var i = 0; i < Math.min(count, path.n); i++) trace.push([path.x_mm[i], path.z_mm[i]]);
    booth.update({ bell: { x: path.x_mm[pose], z: path.z_mm[pose] }, standoff_mm: so, spraying: spraying, footprint: Lab.footprint(fanS, so),
      panelTexture: dep ? finishCv : null, pathTrace: trace.length ? trace : null, ghostPath: (c && c.ghost) ? basePairs : null, paintColor: S.colour });
    // line strip
    if (S.step && S.step.line && c && c.sess) lineView.update(c.sess.lineState());
    // panel inspection
    var key = (dep ? dep.count + ':' + (c.uid || 0) : 'none') + ':' + S.view + ':' + S.colour + ':' + (S.previewKey || '');
    var showDep = dep || (S.preview && S.preview.dep);
    if (key !== lastKey) {
      lastKey = key;
      var d = showDep;
      if (d) {
        var r = d._raw, nm = d.species || [];
        Lab.paintMap(mapCv, S.view, { dose: r.dose, k: 1000, old: nm.length ? r.layers[0] : null, solv: nm.length > 1 ? r.layers[1] : null, colour: S.colour });
      }
      panel.update({ map: d ? mapCv : null, path: trace.length ? trace : (d ? pathPairs(d.path) : null), bell: dep && !(c && c.complete) ? { x: path.x_mm[pose], z: path.z_mm[pose] } : null });
      $('panelSrc').innerHTML = panelSource(c, d);
    }
    updateProbe(showDep);
    if (S.step && S.step.live) S.step.live();
  }
  function pathPairs(p) { var o = []; for (var i = 0; i < p.n; i += 2) o.push([p.x_mm[i], p.z_mm[i]]); return o; }
  function panelSource(c, d) {
    if (!d) return Lab.tag('ILLUSTRATION') + 'Bare panel. Run something to paint it.';
    if (!c || !curDep()) return Lab.tag('CALCULATED') + '<b>Preview</b> of the current settings (full map, not run yet).';
    return Lab.tag('CALCULATED') + (c.complete ? 'Your completed panel.' : 'Your panel, building pose by pose.') + ' Live model, 2 mm cells.';
  }
  var lastProbeKey = '';
  function updateProbe(d) {
    var p = S.probe, k = (d ? d.count : -1) + ':' + p.x_mm + ':' + p.z_mm + ':' + (Lab.trials ? Lab.trials.baselineId() : '') + ':' + lastKey;
    if (k === lastProbeKey) return; lastProbeKey = k;
    var box = $('probeBox');
    if (!d) { box.innerHTML = '<div class="probe-h">Probe</div><div class="muted">x ' + Lab.f(p.x_mm, 0) + ' mm, z ' + Lab.f(p.z_mm, 0) + ' mm · no paint yet</div>'; panel.update({ probeReadout: null }); return; }
    var v = Lab.cellAt(d._raw.dose, p.x_mm, p.z_mm, 1000);
    var bl = Lab.trials && Lab.trials.baseline(), bmap = bl ? bl.map : Lab.reference().map, bname = bl ? 'saved baseline' : 'reference run';
    var bv = Lab.cellAt(bmap, p.x_mm, p.z_mm, 1);
    var share = null;
    if (d.species && d.species.length && v > 0.5) share = ((Lab.cellAt(d._raw.layers[0], p.x_mm, p.z_mm, 1000) || 0) + (Lab.cellAt(d._raw.layers[1], p.x_mm, p.z_mm, 1000) || 0)) / v;
    var rel = v != null && bv > 0.5 ? 100 * v / bv : null;
    var html = '<div class="probe-h">Probe ' + Lab.tag('CALCULATED') + '</div><div class="kv">' +
      '<span>x, z</span><b>' + Lab.f(p.x_mm, 0) + ', ' + Lab.f(p.z_mm, 0) + ' mm</b>' +
      '<span>Dose</span><b>' + (v == null ? 'opening / off the face' : Lab.f(v, 1) + ' µm-eq') + '</b>' +
      '<span>% of ' + bname + '</span><b>' + (rel == null ? '–' : Lab.pc(rel)) + '</b>' +
      (share != null ? '<span>Old colour + solvent</span><b>' + Lab.pc(100 * share) + '</b>' : '') + '</div>';
    box.innerHTML = html;
    panel.update({ probeReadout: v == null ? 'opening' : Lab.f(v, 1) + ' µm-eq' + (rel == null ? '' : ' · ' + Lab.pc(rel)) });
  }
  function frame() { if (S.dirty) { try { draw(); } catch (err) { console.error(err); } } requestAnimationFrame(frame); }

  /* ------------------------------------------------------------------ boot */
  $('btnTrials').addEventListener('click', function () { Lab.trials.open(); });
  var start = params.step || 'first';
  Lab.setStep(start);
  showTab('ref');
  requestAnimationFrame(frame);

  /* test / debug hooks (read-only views of the state + synchronous finish) */
  window.LabTest = {
    state: function () { return { step: S.step && S.step.id, live: S.live, clock_s: E.clock(), job: E.job ? E.job.name : null, paused: E.paused, skipping: E.skipping, speed: E.speed, refPaused: ref.video.paused, complete: !!(S.cur && S.cur.complete) }; },
    results: function () { return S.cur && S.cur.results ? JSON.parse(JSON.stringify(S.cur.results)) : null; },
    finishNow: function () { E.finishNow(); Lab.invalidate(); }
  };
})();
