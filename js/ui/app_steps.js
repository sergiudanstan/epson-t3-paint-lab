/* FabKit Robotic Painting Lab - learner steps: First job, experiments 1-5, Sandbox, Challenge.
 * Each step: {id, label, question, line, build(card), reset(), run?(), live?(), status?()}.
 */
(function () {
  'use strict';
  var Lab = window.Lab, PL = window.PaintLab, C = PL.changeover, Sp = PL.spray, G = PL.geometry, H = PL.health, D = PL.delivery;
  var $ = Lab.$, f = Lab.f, tag = Lab.tag, E = Lab.engine, esc = Lab.esc;
  var A = C.ACCEPTANCE_ASSUMED;
  var basePath = G.makePath({});
  var uid = 0;

  /* ------------------------------------------------------------------ settings shared by all steps */
  var REF_SUPPLY_BAR = D.fixedFlow({ flow_mL_min: 32, bore_mm: 4.76, viscosity_cP: 40 }).dp_total_bar;
  var set = Lab.settings = {
    purge_s: 36.4, prime_s: 132.3, bore_mm: 4.76, viscosity_cP: 40, mode: 'fixed_flow', flow_mL_min: 32, supply_bar: +REF_SUPPLY_BAR.toFixed(4),
    speedIdx: 4, pitch_mm: 52, fan: 1, standoff_mm: 180
  };
  function speed() { return Lab.SPEEDS[set.speedIdx]; }
  function pathNow() { return G.makePath({ pitch_mm: set.pitch_mm, speedScale: speed() }); }

  /* ------------------------------------------------------------------ small UI builders */
  var SL = {
    purge_s: { label: 'Solvent purge', min: 0, max: 60, step: 0.5, unit: 's', d: 1 },
    prime_s: { label: 'Prime (mixed fill)', min: 0, max: 180, step: 1, unit: 's', d: 0 },
    bore_mm: { label: 'Hose bore', min: 4, max: 6, step: 0.02, unit: 'mm', d: 2 },
    viscosity_cP: { label: 'Viscosity', min: 20, max: 80, step: 1, unit: 'cP', d: 0 },
    flow_mL_min: { label: 'Paint flow', min: 10, max: 80, step: 1, unit: 'mL/min', d: 0 },
    supply_bar: { label: 'Supply pressure', min: 0.02, max: 0.6, step: 0.005, unit: 'bar', d: 3 },
    speedIdx: { label: 'Robot speed', min: 0, max: Lab.SPEEDS.length - 1, step: 1, unit: '×', d: 2, show: function (v) { return Lab.SPEEDS[v] + ' ×'; } },
    pitch_mm: { label: 'Pass spacing', min: 30, max: 80, step: 1, unit: 'mm', d: 0 },
    fan: { label: 'Spray width (fan factor)', min: 0.6, max: 1.2, step: 0.01, unit: '', d: 2 },
    standoff_mm: { label: 'Stand-off (Z-quill)', min: 120, max: 260, step: 1, unit: 'mm', d: 0 }
  };
  function showVal(k, v) { var s = SL[k]; return s.show ? s.show(v) : (+v).toFixed(s.d) + (s.unit ? ' ' + s.unit : ''); }
  function slider(k) {
    var s = SL[k], v = set[k];
    return '<div class="ctl"><label for="s_' + k + '">' + s.label + '</label>' +
      '<input type="range" id="s_' + k + '" data-k="' + k + '" min="' + s.min + '" max="' + s.max + '" step="' + s.step + '" value="' + v + '" aria-valuetext="' + esc(showVal(k, v)) + '">' +
      '<output id="o_' + k + '" for="s_' + k + '">' + showVal(k, v) + '</output></div>';
  }
  function bindSliders(card, onChange) {
    Array.prototype.forEach.call(card.querySelectorAll('input[type=range][data-k]'), function (inp) {
      inp.addEventListener('input', function () {
        var k = inp.getAttribute('data-k'); set[k] = +inp.value;
        var t = showVal(k, set[k]); $('o_' + k).textContent = t; inp.setAttribute('aria-valuetext', t);
        if (onChange) onChange(k);
      });
    });
  }
  function syncSlider(k) { var i = $('s_' + k); if (i) { i.value = set[k]; $('o_' + k).textContent = showVal(k, set[k]); i.setAttribute('aria-valuetext', showVal(k, set[k])); } }
  function modeToggle() {
    return '<div class="ctl ctl-mode" role="radiogroup" aria-label="Delivery mode"><span class="ctl-k">Delivery</span>' +
      '<button type="button" class="btn btn-sm md" role="radio" data-mode="fixed_flow">Fixed flow <small>metered</small></button>' +
      '<button type="button" class="btn btn-sm md" role="radio" data-mode="fixed_pressure">Fixed pressure <small>regulator</small></button></div>';
  }
  function bindMode(card, onChange) {
    function sync() {
      Array.prototype.forEach.call(card.querySelectorAll('.md'), function (b) { var on = b.getAttribute('data-mode') === set.mode; b.classList.toggle('is-active', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
      var fl = card.querySelector('[data-k=flow_mL_min]'), sp = card.querySelector('[data-k=supply_bar]');
      if (fl) fl.closest('.ctl').hidden = set.mode !== 'fixed_flow';
      if (sp) sp.closest('.ctl').hidden = set.mode !== 'fixed_pressure';
    }
    Array.prototype.forEach.call(card.querySelectorAll('.md'), function (b) { b.addEventListener('click', function () { set.mode = b.getAttribute('data-mode'); sync(); if (onChange) onChange('mode'); }); });
    sync();
  }
  function details(title, lines) { return '<details class="calc"><summary>' + (title || 'What is being calculated?') + '</summary><ul>' + lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') + '</ul></details>'; }
  function kv(rows) { return '<div class="kv">' + rows.map(function (r) { return '<span>' + r[0] + '</span><b' + (r[2] ? ' class="' + r[2] + '"' : '') + (r[3] ? ' id="' + r[3] + '"' : '') + '>' + r[1] + '</b>'; }).join('') + '</div>'; }
  function group(title, evid, body, id) { return '<div class="grp"' + (id ? ' id="' + id + '"' : '') + '><div class="grp-h">' + title + ' ' + (evid ? tag(evid) : '') + '</div>' + body + '</div>'; }
  function verdictHTML(r) {
    if (!r) return '';
    var fails = [];
    if (!(r.peak_old_colour_pct < 100 * A.max_old_colour_frac_liquid)) fails.push('old colour ' + Lab.pc(r.peak_old_colour_pct));
    if (!(r.peak_solvent_pct < 100 * A.max_solvent_frac_liquid)) fails.push('solvent ' + Lab.pc(r.peak_solvent_pct));
    if (!(r.peak_air_pct < 100 * A.max_air_frac)) fails.push('air ' + Lab.pc(r.peak_air_pct));
    var ratioOk = Lab.fin(r.ratio_min) && Lab.fin(r.ratio_max) && Math.abs(r.ratio_min / 4 - 1) <= A.ratio_tolerance_frac && Math.abs(r.ratio_max / 4 - 1) <= A.ratio_tolerance_frac;
    if (!ratioOk) fails.push('mix ratio ' + f(r.ratio_min, 2) + '–' + f(r.ratio_max, 2) + ':1');
    var pass = r.first_pass === 'PASS';
    return '<div class="verdict ' + (pass ? 'ok' : 'bad') + '" id="verdict"><b>' + (pass ? 'PASS' : 'FAIL') + '</b> against the assumed limits ' + tag('ASSUMPTION', A.label) +
      (pass ? '' : '<div class="why">Over the limit during the pass: ' + esc(fails.join(', ') || 'see the readings') + '.</div>') + '</div>';
  }
  function limitsLine() { return 'Assumed limits at the bell: old colour &lt; 0.5 %, solvent &lt; 1 %, air &lt; 1 %, mix ratio 4:1 ± 5 % over 50 mL.'; }
  function balanceLine(r) {
    var sum = r.on_panel_mL + r.through_openings_mL + r.past_edge_mL, ok = Math.abs(r.sprayed_mL - sum) <= 1e-9 * Math.max(1, r.sprayed_mL);
    return '<div class="balance" id="balance">Sprayed <b>' + f(r.sprayed_mL, 3) + '</b> mL = on panel <b>' + f(r.on_panel_mL, 3) + '</b> + openings <b>' + f(r.through_openings_mL, 3) + '</b> + past edge <b>' + f(r.past_edge_mL, 3) + '</b> mL <span class="' + (ok ? 'ok' : 'bad') + '">' + (ok ? 'balanced' : 'NOT balanced') + '</span></div>';
  }
  function doseRows(r) {
    return kv([['Zone mean', f(r.roi_mean_um_eq, 1) + ' µm-eq'], ['Zone 10th pct.', f(r.roi_p10_um_eq, 1) + ' µm-eq'], ['Zone 90th pct.', f(r.roi_p90_um_eq, 1) + ' µm-eq'],
      ['Unevenness (CV)', f(r.roi_cv, 3)], ['Centre mean', f(r.centre_mean_um_eq, 1) + ' µm-eq'], ['Edge-strip mean', f(r.edge_mean_um_eq, 1) + ' µm-eq'],
      ['Zone mean vs reference', Lab.pc(r.roi_mean_pct_of_reference)]]);
  }
  function saveBtns(extra) { return '<div class="actions"><button type="button" class="btn btn-primary" id="btnSave">Save trial</button>' + (extra || '') + '<button type="button" class="btn btn-inspect" id="bInspect">Inspect the panel</button></div>'; }
  function inspectBtn() { return '<div class="actions"><button type="button" class="btn btn-inspect" id="bInspect">Inspect the panel</button></div>'; }
  function bindInspect() { var b = $('bInspect'); if (b) b.addEventListener('click', function () { var a = $('inspectArea'); a.scrollIntoView({ behavior: 'smooth', block: 'start' }); a.focus({ preventScroll: true }); }); }
  function bindSave(name, after) {
    bindInspect();
    var b = $('btnSave'); if (!b) return;
    b.addEventListener('click', function () {
      var t = Lab.trials.save(Lab.S.cur, name());
      b.disabled = true; b.textContent = 'Saved as ' + t.name + (t.isBaseline ? ' (baseline)' : '');
      if (after) after(t);
    });
  }
  function newCur(o) { o.uid = ++uid; o.complete = false; Lab.S.cur = o; Lab.S.preview = null; Lab.invalidate(true); return o; }
  function settingsSnap(keys, extra) { var o = {}; keys.forEach(function (k) { o[k] = k === 'speedIdx' ? undefined : set[k]; }); if (keys.indexOf('speedIdx') >= 0) { delete o.speedIdx; o.speed_x = speed(); } return Object.assign(o, extra || {}); }

  /* ------------------------------------------------------------------ program run (learner schedule + panel) */
  function startProgram(o, onDone) {
    E.reset();
    var sess = new Lab.LineSession({ bore_mm: o.bore_mm });
    var sch = C.scheduleFromLearner({ purge_s: o.purge_s, prime_s: o.prime_s, bore_mm: o.bore_mm, spray_flow_mL_min: o.flow_mL_min });
    var nPre = 0; sch.forEach(function (p) { if (p.outlet !== 'part') nPre += C.pyRound(p.dur_s / 0.05); });
    var cur = newCur({ sess: sess, path: o.path, fan: o.fan, standoff_mm: o.standoff_mm, flow_mL_min: o.flow_mL_min, ghost: o.pitch_mm !== 52 || o.speed_x !== 1, settings: o.settings });
    E.start(sess.job(sch, 'program', { path: o.path, fan: o.fan, standoff_mm: o.standoff_mm, flow_mL_min: o.flow_mL_min }, {
      onDone: function () {
        cur.complete = true;
        cur.results = Object.assign({ changeover_s: nPre * 0.05 }, Lab.lineResults(sess), Lab.panelResults(sess.spray.dep), { process_time_s: E.clock() });
        if (onDone) onDone(cur);
      }
    }));
    return cur;
  }
  function startClean(o, onDone) {
    E.reset();
    var spr = new Lab.SprayRun({ path: o.path, flow_mL_min: o.flow_mL_min, fan: o.fan, standoff_mm: o.standoff_mm });
    var cur = newCur({ spr: spr, path: o.path, fan: o.fan, standoff_mm: o.standoff_mm, flow_mL_min: o.flow_mL_min, ghost: o.ghost, settings: o.settings });
    E.start(spr.job({ onDone: function () { cur.complete = true; cur.results = Object.assign(Lab.panelResults(spr.dep), { process_time_s: E.clock(), flow_mL_min: o.flow_mL_min }); if (onDone) onDone(cur); } }));
    return cur;
  }
  function jobStatus(prefix) {
    var c = Lab.S.cur;
    if (E.job) {
      var s = c && c.sess ? (Lab.SUB_NAMES[c.sess.sub] || '') : 'Spraying the panel';
      if (c && c.sess && c.sess.phase && Lab.fin(c.sess.phase.Q_mL_min)) s += ' · ' + f(c.sess.phase.outlet === 'part' ? c.flow_mL_min || c.sess.phase.Q_mL_min : c.sess.phase.Q_mL_min, 0) + ' mL/min';
      return (E.paused ? 'Paused · ' : E.skipping ? 'Skipping to the end · ' : '') + (prefix ? prefix + ' · ' : '') + s;
    }
    if (c && c.complete) return 'Run complete. Save it as a trial or change a setting and run again.';
    return '';
  }

  /* ====================================================================== FIRST JOB */
  var first = {
    id: 'first', label: 'First job', line: true, skipStarts: false,
    question: 'Can you change from grey to blue and still get a good first panel?',
    idleHint: 'Choose Purge, Prime or Spray panel in the controls.',
    build: function (card) {
      card.innerHTML =
        '<p class="task">The last panel was grey. The next one must be blue. Waste as little paint as you can and still get a good first panel.</p>' +
        '<div class="ctl"><span class="ctl-k">New colour</span><div class="swatches" role="radiogroup" aria-label="New colour (cosmetic)">' +
        Lab.NEW_COLOURS.map(function (c) { return '<button type="button" class="sw" role="radio" data-hex="' + c.hex + '" aria-label="' + c.name + '" title="' + c.name + '" style="--sw:' + c.hex + '"></button>'; }).join('') +
        '</div></div><p class="note">' + tag('ILLUSTRATION') + 'Colour is cosmetic. The liquid model is the same for every colour.</p>' +
        '<div class="actions actions-3"><button type="button" class="btn btn-act" id="bPurge" aria-pressed="false">Purge</button>' +
        '<button type="button" class="btn btn-act" id="bPrime" aria-pressed="false">Prime</button>' +
        '<button type="button" class="btn btn-primary" id="bSpray">Spray panel</button></div>' +
        group('Live counters', 'CALCULATED', kv([['Fresh paint to waste', '–', '', 'cFresh'], ['Solvent used', '–', '', 'cSolv'], ['Old colour flushed', '–', '', 'cOld'], ['Process time', '–', '', 'cTime']])) +
        group('In the bell feed (next out)', 'CALCULATED', '<div class="bellbar" id="bellBar" aria-hidden="true"></div><p class="note" id="bellNote"></p>' + kv([['Old colour (of liquid)', '–', '', 'bOld'], ['Solvent (of liquid)', '–', '', 'bSolv'], ['Air', '–', '', 'bAir']]) + '<p class="note">' + tag('ASSUMPTION', A.label) + limitsLine() + '</p>') +
        '<div id="result" class="result" aria-live="polite"></div>' +
        details(null, [
          'Paint line: 7 zones, each 100 radial shells, laminar flow, steps of 0.05 s. Inputs: zone volumes (mL), valve flows (mL/min).',
          'Purge runs: solvent flush and new-colour fill of the colour stack, air push, 3 chops, solvent to the gun dump valve, solvent through the bell feed. Durations and flows are the full reference rule.',
          'Prime: new paint + hardener (4:1 doses) to the gun dump valve, then through the bell feed.',
          'Spray: 12 s at 32 mL/min with whatever is in the line. Dose = Σ flow·dt·K(r) per pose; the old-colour and solvent layers use the share at the bell for each pose.',
          'Limits of the model: equal viscosity, no diffusion, assumed 8 % wall film and 20 % chop scrub. Bell composition is not appearance.'
        ]);
      Array.prototype.forEach.call(card.querySelectorAll('.sw'), function (b) {
        b.addEventListener('click', function () { Lab.S.colour = b.getAttribute('data-hex'); syncSw(); Lab.invalidate(true); });
      });
      function syncSw() { Array.prototype.forEach.call(card.querySelectorAll('.sw'), function (b) { var on = b.getAttribute('data-hex') === Lab.S.colour; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); }); }
      syncSw();
      $('bPurge').addEventListener('click', function () { first.action('purge'); });
      $('bPrime').addEventListener('click', function () { first.action('prime'); });
      $('bSpray').addEventListener('click', function () { first.action('spray'); });
    },
    reset: function () {
      newCur({ sess: new Lab.LineSession({ bore_mm: 4.76 }), path: basePath, fan: 1, standoff_mm: 180, flow_mL_min: 32 });
      var r = $('result'); if (r) r.innerHTML = '';
    },
    action: function (kind) {
      var c = Lab.S.cur, sess = c.sess;
      if (c.complete || sess.spray) { Lab.setStatus('This panel is done. Press Restart for a new attempt.'); return; }
      if (E.job && E.job.name === kind && kind !== 'spray') { E.stop(); return; }   // Stop ends it where it is
      if (E.job) E.stop();
      sess.prog = sess.prog || {};
      if (kind !== 'spray') {
        var pr = sess.prog[kind];
        if (!pr || pr.done) pr = sess.prog[kind] = { pi: 0, si: 0, done: false };   // fresh sequence, or again from the start
        E.start(sess.job(kind === 'purge' ? sess.purgePhases : sess.primePhases, kind, null, null, pr));
      }
      else {
        var sprayPh = sess.full.filter(function (p) { return p.step === 'SPRAY_FIRST_PASS'; });
        E.start(sess.job(sprayPh, 'spray', { path: basePath, fan: 1, standoff_mm: 180, flow_mL_min: 32 }, { onDone: first.done }));
      }
      Lab.invalidate();
    },
    done: function () {
      var c = Lab.S.cur, sess = c.sess;
      var tsum = function (k) { return sess.log.filter(function (e) { return e.kind === k && e.end_s != null; }).reduce(function (a, e) { return a + e.end_s - e.start_s; }, 0); };
      c.settings = { colour: Lab.S.colour, purge_time_s: +tsum('purge').toFixed(2), prime_time_s: +tsum('prime').toFixed(2), bore_mm: 4.76, flow_mL_min: 32 };
      c.results = Object.assign(Lab.lineResults(sess), Lab.panelResults(sess.spray.dep), { process_time_s: E.clock() });
      c.complete = true;
      var r = c.results, n = Lab.trials.count();
      var html = verdictHTML(r) + (r.first_pass === 'PASS' ? '' : '<p class="prompt" id="nextStep">Look at what was in the bell feed when you started. Restart and try a different purge or prime.</p>') + group('This panel', 'CALCULATED', kv([
        ['Purge time run', f(c.settings.purge_time_s, 1) + ' s'], ['Prime time run', f(c.settings.prime_time_s, 1) + ' s'],
        ['Peak old colour', Lab.pc(r.peak_old_colour_pct)], ['Peak solvent', Lab.pc(r.peak_solvent_pct)], ['Peak air', Lab.pc(r.peak_air_pct)],
        ['Fresh paint to waste', f(r.fresh_paint_to_waste_mL, 2) + ' mL'], ['Solvent used', f(r.solvent_used_mL, 1) + ' mL'],
        ['Old colour on panel', f(r.old_on_panel_mL, 3) + ' mL'], ['Zone mean dose', f(r.roi_mean_um_eq, 1) + ' µm-eq']]));
      html += inspectBtn();
      if (n === 0) html += '<div class="actions"><button type="button" class="btn btn-primary" id="bBase">Save as baseline</button></div>';
      else html += '<p class="prompt">Can you beat your baseline?</p><div class="actions"><button type="button" class="btn btn-primary" id="bCmp">Save and compare</button><button type="button" class="btn" id="bAgain">New attempt</button></div>';
      $('result').innerHTML = html;
      if ($('bBase')) $('bBase').addEventListener('click', function () {
        Lab.trials.save(c, 'First job ' + (Lab.trials.count() + 1));
        $('result').querySelector('.actions').outerHTML = '<p class="prompt">Try again with a shorter or longer purge and prime. Can you beat your baseline?</p><div class="actions"><button type="button" class="btn btn-primary" id="bAgain">New attempt</button></div>';
        $('bAgain').addEventListener('click', function () { Lab.restart(); });
      });
      if ($('bCmp')) $('bCmp').addEventListener('click', function () { var t = Lab.trials.save(c, 'First job ' + (Lab.trials.count() + 1)); this.disabled = true; Lab.trials.open(t.id); });
      if ($('bAgain')) $('bAgain').addEventListener('click', function () { Lab.restart(); });
      bindInspect();
      Lab.invalidate(true);
    },
    live: function () {
      var c = Lab.S.cur; if (!c || !c.sess) return;
      var k = c.sess.counters();
      $('cFresh').textContent = f(k.fresh_waste_mL, 1) + ' mL'; $('cSolv').textContent = f(k.solvent_mL, 1) + ' mL';
      $('cOld').textContent = f(k.old_flushed_mL, 1) + ' mL'; $('cTime').textContent = Lab.clockText(E.clock());
      bellReadout(c.sess.bellFeed());
      var pj = E.job && E.job.name;
      var pg = c.sess.prog || {};
      function lab(kind, word) {
        var p = pg[kind];
        if (pj === kind) return 'Stop ' + word;
        if (p && p.done) return word.charAt(0).toUpperCase() + word.slice(1) + ' again';
        if (p && (p.pi > 0 || p.si > 0)) return 'Continue ' + word;
        return word.charAt(0).toUpperCase() + word.slice(1);
      }
      $('bPurge').title = pg.purge && pg.purge.done ? 'Runs the whole purge again from its first step' : pg.purge && (pg.purge.pi || pg.purge.si) ? 'Continues the purge from where you stopped it' : '';
      $('bPrime').title = pg.prime && pg.prime.done ? 'Runs the whole prime again from its first step' : pg.prime && (pg.prime.pi || pg.prime.si) ? 'Continues the prime from where you stopped it' : '';
      $('bPurge').textContent = lab('purge', 'purge'); $('bPurge').setAttribute('aria-pressed', pj === 'purge' ? 'true' : 'false');
      $('bPrime').textContent = lab('prime', 'prime'); $('bPrime').setAttribute('aria-pressed', pj === 'prime' ? 'true' : 'false');
      $('bPurge').classList.toggle('is-active', pj === 'purge'); $('bPrime').classList.toggle('is-active', pj === 'prime');
      var done = c.complete || !!c.sess.spray;
      $('bPurge').disabled = done; $('bPrime').disabled = done; $('bSpray').disabled = done;
    },
    status: function () { return jobStatus(E.job ? (E.job.name === 'purge' ? 'Purge' : E.job.name === 'prime' ? 'Prime' : 'Spray') : ''); }
  };
  function bellReadout(b) {
    var bar = $('bellBar'); if (!bar) return;
    var fr = b.frac, cols = window.PaintLabUI.LineView.DEFAULT_COLORS, tot = fr[0] + fr[1] + fr[2] + fr[3] + fr[4], liq = fr[0] + fr[1] + fr[2] + fr[3];
    var key = fr.map(function (x) { return x.toFixed(5); }).join(',') + b.flowing;
    if (bar.getAttribute('data-k') === key) return; bar.setAttribute('data-k', key);
    bar.innerHTML = fr.map(function (x, i) { return '<span style="width:' + (100 * x / (tot || 1)).toFixed(2) + '%;background:' + cols[i] + '"></span>'; }).join('');
    $('bellNote').textContent = b.flowing ? 'Leaving the bell now.' : 'Valve closed, nothing leaving the bell. This is what comes out first.';
    function put(id, v, lim) { var e = $(id); e.textContent = Lab.pc(100 * v); e.className = v < lim ? 'ok' : 'bad'; }
    put('bOld', liq > 1e-12 ? fr[1] / liq : 0, A.max_old_colour_frac_liquid); put('bSolv', liq > 1e-12 ? fr[3] / liq : 0, A.max_solvent_frac_liquid); put('bAir', tot > 0 ? fr[4] / tot : 0, A.max_air_frac);
  }

  /* ====================================================================== 1 COLOUR CHANGE */
  var attemptsCC = [];
  var cc = {
    id: 'cc', label: '1 Colour change', line: true,
    question: 'What is the shortest changeover that still passes?',
    runLabel: 'Run changeover',
    build: function (card) {
      card.innerHTML = '<p class="task">Set the solvent purge and the prime. Run the change and the first panel. Find the shortest changeover that passes.</p>' +
        slider('purge_s') + slider('prime_s') +
        '<p class="note">' + tag('CALCULATED') + 'Learner schedule: <span id="ccRange">model extrapolation (saved cases: the full and the short rule)</span>. Earlier steps keep the reference times (22.4 s).</p>' +
        '<div class="actions"><button type="button" class="btn btn-primary" id="bRun">Run changeover</button></div>' +
        '<div class="readouts3">' +
        '<div class="ro"><span class="ro-k">Solvent at the bell</span><b id="rSolv">–</b><small>peak in the pass</small></div>' +
        '<div class="ro"><span class="ro-k">Old colour at the bell</span><b id="rOld">–</b><small>peak in the pass</small></div>' +
        '<div class="ro"><span class="ro-k">Fresh paint wasted</span><b id="rWaste">–</b><small>new paint + hardener</small></div></div>' +
        '<p class="note">' + tag('CALCULATED') + 'Readouts. ' + tag('ASSUMPTION', A.label) + limitsLine() + '</p>' +
        '<div id="result" class="result" aria-live="polite"></div>' +
        group('Your attempts', 'CALCULATED', '<div id="ccPlot"></div>') +
        '<div class="actions"><button type="button" class="btn" id="bGrid" disabled>Show the pre-computed grid</button></div><div id="gridBox"></div>' +
        details(null, [
          'Same line model as the First job. purge = total solvent purge time, prime = total mixed-fill time; each is split between the gun dump valve and the bell feed as in the reference (19.27 : 17.10 and 98.06 : 34.20).',
          'Fresh paint wasted = new colour + hardener that leaves through any waste outlet (mL).',
          'The pass/fail verdict uses the assumed limits on every bell sample during the 12 s pass.'
        ]);
      bindSliders(card);
      $('bRun').addEventListener('click', function () { cc.run(); });
      $('bGrid').addEventListener('click', function () { $('gridBox').innerHTML = gridHTML(); this.disabled = true; });
      cc.plot();
    },
    reset: function () { newCur({ sess: new Lab.LineSession({ bore_mm: 4.76 }), path: basePath, fan: 1, standoff_mm: 180, flow_mL_min: 32 }); if ($('result')) $('result').innerHTML = ''; },
    run: function () {
      var s = settingsSnap(['purge_s', 'prime_s'], { bore_mm: 4.76, flow_mL_min: 32 });
      $('result').innerHTML = '';
      startProgram({ purge_s: set.purge_s, prime_s: set.prime_s, bore_mm: 4.76, flow_mL_min: 32, path: basePath, fan: 1, standoff_mm: 180, pitch_mm: 52, speed_x: 1, settings: s }, function (cur) {
        var r = cur.results;
        attemptsCC.push({ x: r.changeover_s, y: r.fresh_paint_to_waste_mL, ok: r.first_pass === 'PASS' });
        $('result').innerHTML = verdictHTML(r) + kv([['Changeover time', f(r.changeover_s, 1) + ' s'], ['Solvent used', f(r.solvent_used_mL, 1) + ' mL'], ['Zone mean dose', f(r.roi_mean_um_eq, 1) + ' µm-eq']]) + saveBtns();
        bindSave(function () { return 'Change ' + f(set.purge_s, 1) + '/' + f(set.prime_s, 0) + ' s'; });
        cc.plot();
      });
    },
    plot: function () {
      var p = $('ccPlot'); if (!p) return;
      p.innerHTML = Lab.scatter(attemptsCC, { xlab: 'changeover time (s)', ylab: 'fresh paint wasted (mL)', aria: 'Your attempts: time against waste', empty: 'Your attempts will appear here: time against waste, ● pass, ✕ fail.' });
      $('bGrid').disabled = attemptsCC.length < 3 || !!$('gridBox').innerHTML;
      $('bGrid').title = attemptsCC.length < 3 ? 'Available after three of your own attempts (' + attemptsCC.length + '/3)' : '';
    },
    live: function () {
      var c = Lab.S.cur, r = c && c.complete ? c.results : null;
      $('rSolv').textContent = r ? Lab.pc(r.peak_solvent_pct) : '–'; $('rOld').textContent = r ? Lab.pc(r.peak_old_colour_pct) : '–';
      $('rSolv').className = r ? (r.peak_solvent_pct < 1 ? 'ok' : 'bad') : ''; $('rOld').className = r ? (r.peak_old_colour_pct < 0.5 ? 'ok' : 'bad') : '';
      var k = c && c.sess ? c.sess.counters() : null;
      $('rWaste').textContent = k ? f(k.fresh_waste_mL, 1) + ' mL' : '–';
    },
    status: function () { return jobStatus('Colour change'); }
  };
  function gridHTML() {
    var g = window.PAINTLAB_GRID, best = null;
    var rows = g.purge.map(function (pu) {
      return '<tr><th>' + pu + '</th>' + g.prime.map(function (pr) {
        var c = g.cells.filter(function (x) { return x[0] === pu && x[1] === pr; })[0];
        if (c && c[2] && (!best || c[3] < best[3])) best = c;
        return '<td class="' + (c && c[2] ? 'ok' : 'bad') + '" title="' + (c ? c[3] + ' s, ' + c[4] + ' mL' : '') + '">' + (c && c[2] ? '●' : '✕') + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<div class="grid-ans">' + tag('CALCULATED') + 'Grid run offline with the same model. ' +
      '<table class="mini"><thead><tr><th>purge \\ prime</th>' + g.prime.map(function (p) { return '<th>' + p + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody></table>' +
      (best ? '<p>Shortest pass found on this grid: purge ' + best[0] + ' s, prime ' + best[1] + ' s → changeover ' + best[3] + ' s, ' + best[4] + ' mL fresh paint wasted. A grid point, not an optimum.</p>' : '') + '</div>';
  }

  /* ====================================================================== 2 DELIVERY */
  var del = {
    id: 'del', label: '2 Delivery', line: false,
    question: 'What does the hose do to pressure, flow and the colour change?',
    runLabel: 'Spray panel',
    build: function (card) {
      card.innerHTML = '<p class="task">Change the bore, the flow and the viscosity. Compare a metered pump with a pressure regulator.</p>' +
        modeToggle() + slider('bore_mm') + slider('viscosity_cP') +
        '<div class="actions"><button type="button" class="btn btn-sm" id="bRefLiq">Reference liquid: 40 cP, 1.037</button></div>' +
        slider('flow_mL_min') + slider('supply_bar') +
        '<p class="note" id="liqNote"></p>' +
        group('Hose', 'CALCULATED', kv([['Pressure loss', '–', '', 'dDp'], ['Flow', '–', '', 'dQ'], ['Reynolds number', '–', '', 'dRe'], ['Mean velocity', '–', '', 'dV'], ['Hose volume', '–', '', 'dVol'], ['Time through hose', '–', '', 'dRes']]) + '<p class="note" id="dWarn"></p>') +
        group('Link to the colour change', 'CALCULATED', kv([['Mixed hose (Z4)', '–', '', 'dZ4'], ['Purge + prime (full rule)', '–', '', 'dPP'], ['Whole changeover (full rule)', '–', '', 'dCo']]) + '<p class="note">A bigger bore holds more paint, so the rule purges and primes longer.</p>') +
        '<div class="actions"><button type="button" class="btn btn-primary" id="bRun">Spray panel at this flow</button></div>' +
        '<div id="result" class="result" aria-live="polite"></div>' +
        details(null, [
          'Pressure loss Δp = 128 μ L Q / (π d⁴). L = 5.576 m, straight smooth bore. Inputs: μ (Pa·s), Q (m³/s), d (m).',
          'Fixed pressure: Q = π d⁴ Δp / (128 μ L), so flow (and the panel dose) changes with bore and viscosity.',
          'Re = ρ v d / μ; laminar only below 2000. Hose volume V = π d² L / 4 = Z4 of the line model.',
          'Not included: fittings, bends, valves, the mixer, hose stretch, non-Newtonian paint. Not a plant prediction.'
        ]);
      bindSliders(card, del.calc); bindMode(card, del.calc);
      $('bRefLiq').addEventListener('click', function () { set.viscosity_cP = 40; syncSlider('viscosity_cP'); del.calc(); });
      $('bRun').addEventListener('click', function () { del.run(); });
      del.calc();
    },
    reset: function () { Lab.S.cur = null; Lab.S.preview = null; Lab.invalidate(true); if ($('result')) $('result').innerHTML = ''; },
    calc: function () {
      var r = Lab.delivery(set), z = Lab.ruleChangeover(set.bore_mm);
      $('dDp').textContent = f(r.dp_total_bar, 4) + ' bar' + (set.mode === 'fixed_pressure' ? ' (set)' : '');
      $('dQ').textContent = f(r.flow_mL_min, 1) + ' mL/min' + (set.mode === 'fixed_flow' ? ' (set)' : '');
      $('dRe').textContent = f(r.Re, 1) + (r.laminar ? ' · laminar' : ' · NOT laminar');
      $('dV').textContent = f(r.mean_velocity_m_s, 3) + ' m/s'; $('dVol').textContent = f(r.volume_mL, 2) + ' mL'; $('dRes').textContent = f(r.residence_s, 1) + ' s';
      $('dWarn').textContent = r.warning || (r.flow_mL_min < 10 || r.flow_mL_min > 80 ? 'Flow outside the lab range 10–80 mL/min.' : '');
      $('dZ4').textContent = f(z.z4_mL, 2) + ' mL'; $('dPP').textContent = f(z.purge_s + z.prime_s, 1) + ' s'; $('dCo').textContent = f(z.changeover_s, 1) + ' s';
      var ref = Math.abs(set.viscosity_cP - 40) < 1e-9;
      $('liqNote').innerHTML = ref ? tag('REFERENCE') + 'Reference liquid: a published 40 cP mixed viscosity and 1.037 density for a water-based two-component clear top coat applied by roller. Not a spray paint and not the blue 4:1 paint. Values as published on the maker\'s product page (mixed viscosity 40 cP, density 1.037, no unit or temperature given).'
        : tag('ASSUMPTION') + set.viscosity_cP + ' cP is a teaching value, no material data. Density kept at 1.037.';
    },
    run: function () {
      var r = Lab.delivery(set), q = r.flow_mL_min;
      $('result').innerHTML = '';
      startClean({ path: basePath, flow_mL_min: q, fan: 1, standoff_mm: 180, settings: { delivery_mode: set.mode, bore_mm: set.bore_mm, viscosity_cP: set.viscosity_cP, set_flow_mL_min: set.mode === 'fixed_flow' ? set.flow_mL_min : null, supply_bar: set.mode === 'fixed_pressure' ? set.supply_bar : null, flow_mL_min: q } }, function (cur) {
        var rr = cur.results; rr.pressure_loss_bar = r.dp_total_bar; rr.Re = r.Re; rr.hose_volume_mL = r.volume_mL;
        $('result').innerHTML = group('Part at ' + f(q, 1) + ' mL/min', 'CALCULATED', kv([['Zone mean dose', f(rr.roi_mean_um_eq, 1) + ' µm-eq'], ['vs reference run', Lab.pc(rr.roi_mean_pct_of_reference)], ['On part', f(rr.on_panel_mL, 2) + ' mL']]) +
          '<p class="note">' + esc(Sp.rangeLabel({ flow_mL_min: q, fan: 1, standoff_mm: 180 })) + '. Dose scales with flow.</p>') + saveBtns();
        bindSave(function () { return 'Delivery ' + (set.mode === 'fixed_flow' ? 'flow' : 'pressure') + ' Ø' + f(set.bore_mm, 2); });
      });
    },
    status: function () { return jobStatus(''); }
  };

  /* ====================================================================== 3 COVERAGE / 4 OVERSPRAY (clean spray) */
  var attemptsOV = [];
  function previewSoon(step) {
    clearTimeout(step._t);
    step._t = setTimeout(function () {
      if (E.job) return;
      var o = step.opts(), dep = Lab.previewDose(o);
      Lab.S.cur = null; Lab.S.preview = { dep: dep, results: Lab.panelResults(dep) }; Lab.S.previewKey = (Lab.S.previewKey || 0) + 1;
      if ($('result')) $('result').innerHTML = '';
      Lab.invalidate(true);
    }, 220);
  }
  function rangeNote(o) {
    var p = o.path;
    return '<p class="note" id="rangeNote">' + tag(Sp.rangeLabel(o).indexOf('REFERENCE') === 0 && p.saved_case ? 'REFERENCE' : 'CALCULATED') +
      'Spray: ' + esc(Sp.rangeLabel(o)) + '. Path: ' + esc(p.note) + '.</p>';
  }
  var cov = {
    id: 'cov', label: '3 Coverage', line: false,
    question: 'How do speed, flow and pass spacing build the dose on the panel?',
    runLabel: 'Spray panel',
    opts: function () { return { path: pathNow(), flow_mL_min: set.flow_mL_min, fan: 1, standoff_mm: 180 }; },
    build: function (card) {
      card.innerHTML = '<p class="task">Change the robot speed, the paint flow and the pass spacing. Watch thin bands, overlaps and missed spots.</p>' +
        slider('speedIdx') + slider('flow_mL_min') + slider('pitch_mm') + '<div id="rng"></div>' +
        '<div class="actions"><button type="button" class="btn btn-primary" id="bRun">Spray panel</button></div>' +
        group('<span id="covHead">Panel</span>', 'CALCULATED', '<div id="covRows"></div><div id="covBal"></div>') +
        '<div id="result" class="result" aria-live="polite"></div>' +
        details(null, [
          'Footprint: ring of radius R0 = hypot(32.5 + T·750·f, T·1200·f) mm, blur σ = T·780·f, flight T = stand-off / 8000 mm/s.',
          'Dose(x, z) = Σ over poses of flow·dt·K(distance) on the front face, ×1000 → µm-eq (wet volume per area at 100 % retention).',
          'Speed scales the time per pose; spacing moves the three passes. Robot dynamics are not re-solved.',
          'Zone = |x| < 200 mm, 1160 ≤ z < 1450 mm (3 mm smoothing as in the saved study). Not included: bounce, electrostatics, booth air, evaporation.'
        ]);
      bindSliders(card, function () { cov.ranges(); previewSoon(cov); });
      $('bRun').addEventListener('click', function () { cov.run(); });
      cov.ranges();
    },
    ranges: function () { $('rng').innerHTML = rangeNote(cov.opts()); },
    reset: function () { Lab.S.cur = null; previewSoon(cov); if ($('result')) $('result').innerHTML = ''; },
    run: function () {
      var o = cov.opts(); $('result').innerHTML = '';
      o.settings = { speed_x: speed(), flow_mL_min: set.flow_mL_min, pitch_mm: set.pitch_mm, fan: 1, standoff_mm: 180 }; o.ghost = set.pitch_mm !== 52 || speed() !== 1;
      startClean(o, function () { $('result').innerHTML = saveBtns(); bindSave(function () { return 'Coverage ' + speed() + '× ' + set.flow_mL_min + ' ' + set.pitch_mm; }); });
    },
    live: function () { panelReadouts('covHead', 'covRows', 'covBal', 'cov'); },
    status: function () { return jobStatus(''); }
  };
  function curOrPreview() {
    var c = Lab.S.cur;
    if (c && c.complete) return { r: c.results, kind: 'run' };
    if (c && !c.complete) { var d = Lab.curDep(); return d ? { r: null, budget: d.budget(), kind: 'running' } : null; }
    if (Lab.S.preview) return { r: Lab.S.preview.results, kind: 'preview' };
    return null;
  }
  function panelReadouts(headId, rowsId, balId, which) {
    var x = curOrPreview(), h = $(headId); if (!h) return;
    var key = x ? x.kind + ':' + (x.r ? x.r.sprayed_mL + ':' + x.r.roi_mean_um_eq : x.budget.sprayed_mL) : 'none';
    if (h.getAttribute('data-key') === key) return; h.setAttribute('data-key', key);
    if (!x) { h.textContent = 'Panel'; $(rowsId).innerHTML = '<p class="muted">Computing…</p>'; $(balId).innerHTML = ''; return; }
    h.textContent = x.kind === 'preview' ? 'Preview of these settings (not run yet)' : x.kind === 'running' ? 'Spraying…' : 'Your panel';
    if (x.kind === 'running') { $(rowsId).innerHTML = kv([['Sprayed so far', f(x.budget.sprayed_mL, 2) + ' mL'], ['On panel so far', f(x.budget.on_panel_mL, 2) + ' mL']]); $(balId).innerHTML = balanceLine(x.budget); return; }
    var r = x.r;
    if (which === 'cov') $(rowsId).innerHTML = doseRows(r);
    else $(rowsId).innerHTML = kv([['Through openings', f(r.through_openings_mL, 3) + ' mL'], ['Past the edge', f(r.past_edge_mL, 3) + ' mL'], ['Lost from the front face', Lab.pc(r.lost_pct)],
      ['Edge-strip mean', f(r.edge_mean_um_eq, 1) + ' µm-eq'], ['Edge vs reference run', Lab.pc(r.edge_mean_pct_of_reference)], ['Zone unevenness (CV)', f(r.roi_cv, 3)]]);
    $(balId).innerHTML = balanceLine(r);
  }
  var ovs = {
    id: 'ovs', label: '4 Overspray', line: false,
    question: 'Does a narrower spray lose less paint without starving the edges?',
    runLabel: 'Spray panel',
    opts: function () { return { path: basePath, flow_mL_min: 32, fan: set.fan, standoff_mm: set.standoff_mm }; },
    build: function (card) {
      card.innerHTML = '<p class="task">Change the spray width or the stand-off. Compare the paint that misses the panel with the dose on the edge strips.</p>' +
        slider('fan') + slider('standoff_mm') + '<div id="rng"></div>' +
        '<p class="note">' + tag('ASSUMPTION') + 'Fan factor scales the side speed of the droplets. It is not a shaping-air pressure or a width in mm.</p>' +
        '<div class="actions"><button type="button" class="btn btn-primary" id="bRun">Spray panel</button></div>' +
        group('<span id="ovHead">Panel</span>', 'CALCULATED', '<div id="ovRows"></div><div id="ovBal"></div>') +
        '<p class="note">"Lost" means lost from the flat front face (openings and past the edge). It is not booth overspray.</p>' +
        '<div id="result" class="result" aria-live="polite"></div>' +
        group('Your runs: miss vs edge dose', 'CALCULATED', '<div id="ovPlot"></div>') +
        details(null, [
          'Same deposit model as Coverage. Lost = sprayed − on panel, split into openings (vents, holes, handles) and past the edge of the flat face.',
          'Edge strips: 200 ≤ |x| mm, 1160 ≤ z < 1450 mm. Edge vs reference = edge-strip mean / reference-run edge mean.',
          'Baseline Epson T3 setting is 180 mm vertical stand-off (mid Z-quill stroke) with fan 1.0, 0.85, or 0.70. Downward gravity adds zero lateral droop.'
        ]);
      bindSliders(card, function () { ovs.ranges(); previewSoon(ovs); });
      $('bRun').addEventListener('click', function () { ovs.run(); });
      ovs.ranges(); ovs.plot();
    },
    ranges: function () { $('rng').innerHTML = rangeNote(ovs.opts()); },
    reset: function () { Lab.S.cur = null; previewSoon(ovs); if ($('result')) $('result').innerHTML = ''; },
    run: function () {
      var o = ovs.opts(); $('result').innerHTML = '';
      o.settings = { fan: set.fan, standoff_mm: set.standoff_mm, flow_mL_min: 32, speed_x: 1, pitch_mm: 52 };
      startClean(o, function (cur) {
        attemptsOV.push({ x: cur.results.lost_pct, y: cur.results.edge_mean_um_eq, ok: null });
        $('result').innerHTML = saveBtns(); bindSave(function () { return 'Overspray fan ' + f(set.fan, 2) + ' ' + set.standoff_mm + ' mm'; });
        ovs.plot();
      });
    },
    plot: function () { var p = $('ovPlot'); if (p) p.innerHTML = Lab.scatter(attemptsOV, { xlab: 'lost from front face (%)', ylab: 'edge-strip mean (µm-eq)', xd: 2, yd: 0, aria: 'Your runs: miss against edge dose' }); },
    live: function () { panelReadouts('ovHead', 'ovRows', 'ovBal', 'ovs'); },
    status: function () { return jobStatus(''); }
  };

  /* ====================================================================== 5 MAINTENANCE */
  var INSPECT_COST = { ring: 300, line: 180 };   // ASSUMPTION: process seconds per inspection (teaching values)
  var mnt = {
    id: 'mnt', label: '5 Maintenance', line: false,
    question: 'Something changed since the last good panel. What is it?',
    runLabel: 'Spray panel',
    build: function (card) {
      card.innerHTML = '<p class="task">Something changed since the last good panel. Read the gauges, inspect if you need to, pick a cause and a fix, then spray again.</p>' +
        modeToggle() +
        '<div class="actions"><button type="button" class="btn btn-primary" id="bRun">Spray panel</button></div>' +
        group('Readings', 'CALCULATED', '<table class="mini rd"><thead><tr><th></th><th>Now</th><th>Last good</th></tr></thead><tbody id="mRead"></tbody></table>') +
        group('Inspect (costs process time)', 'ASSUMPTION', '<div class="actions"><button type="button" class="btn btn-sm" id="bRing">Open the air ring view (+5 min)</button><button type="button" class="btn btn-sm" id="bLine">Check the paint line (+3 min)</button></div><div id="mInsp"></div>') +
        group('Diagnosis', '', '<div class="radios" role="radiogroup" aria-label="Diagnosis">' +
          '<label><input type="radio" name="dg" value="restriction"> Paint-line restriction</label>' +
          '<label><input type="radio" name="dg" value="blocked_ports"> Blocked air ports</label>' +
          '<label><input type="radio" name="dg" value="none"> Nothing changed</label></div>' +
          '<div class="actions"><button type="button" class="btn btn-sm" id="bDiag">Check diagnosis</button></div><div id="mDiag"></div>') +
        group('Correction', '', '<div class="ctl"><label for="mFix">Fix</label><select id="mFix"><option value="">Choose…</option><option value="restriction">Replace the restricted fitting</option><option value="blocked_ports">Clean the air ring</option><option value="none">Change nothing</option></select></div>' +
          '<div class="actions"><button type="button" class="btn btn-sm" id="bFix">Apply and spray again</button></div>') +
        '<div id="result" class="result" aria-live="polite"></div>' +
        details(null, [
          'Paint line: Δp = 128 μ L Q / (π d⁴) plus a short restriction in series (40 mm of 1.6 mm bore; size is a teaching value; NEW MODEL EXTENSION, no saved study).',
          'Fixed flow: a restriction raises the pressure, the flow stays. Fixed pressure: a restriction lowers the flow, so the panel dose drops.',
          'Air ring: 40 ports Ø2.8 mm on a 40 mm radius. Flow ratio = open ports / 40 at fixed pressure per port; offset = centre of the open ports from the axis.',
          'The lab cannot predict the plume or a defect from blocked air ports. No clogging times or service intervals exist in the sources.'
        ]);
      bindMode(card, function () { mnt.readings(); });
      $('bRun').addEventListener('click', function () { mnt.run(); });
      $('bRing').addEventListener('click', function () { mnt.inspect('ring'); });
      $('bLine').addEventListener('click', function () { mnt.inspect('line'); });
      $('bDiag').addEventListener('click', function () { mnt.diagnose(); });
      $('bFix').addEventListener('click', function () { mnt.fix(); });
    },
    reset: function () {
      var p = Lab.params.fault;
      mnt.fault = p ? H.makeFault(p) : H.randomFault((Date.now() ^ (Math.random() * 1e9)) >>> 0);
      mnt.active = mnt.fault; mnt.inspected = { ring: false, line: false }; mnt.diag = null; mnt.fixed = null; mnt.runs = [];
      Lab.S.cur = null;
      ['mInsp', 'mDiag', 'result'].forEach(function (id) { if ($(id)) $(id).innerHTML = ''; });
      if ($('mFix')) $('mFix').value = '';
      Array.prototype.forEach.call(document.querySelectorAll('input[name=dg]'), function (r) { r.checked = false; });
      if ($('mRead')) mnt.readings();
    },
    opts: function () { return { delivery_mode: set.mode, flow_mL_min: 32, bore_mm: 4.76, viscosity_cP: 40, supply_dp_bar: REF_SUPPLY_BAR, inspected: mnt.inspected.ring }; },
    readings: function () {
      var r = H.readings(mnt.active, mnt.opts()), c = H.readings(H.makeFault('none'), Object.assign(mnt.opts(), { inspected: true }));
      mnt.last = r;
      function row(k, a, b) { return '<tr><th>' + k + '</th><td>' + a + '</td><td>' + b + '</td></tr>'; }
      $('mRead').innerHTML = row('Paint supply pressure', f(r.paint_supply_pressure_bar, 3) + ' bar', f(c.paint_supply_pressure_bar, 3) + ' bar') +
        row('Paint flow', f(r.paint_flow_mL_min, 1) + ' mL/min', f(c.paint_flow_mL_min, 1) + ' mL/min') +
        row('Shaping-air flow ratio', f(r.shaping_air_flow_ratio, 3), f(c.shaping_air_flow_ratio, 3)) +
        row('Air-ring offset', r.air_ring_centroid_offset_mm == null ? 'inspect to see' : f(r.air_ring_centroid_offset_mm, 2) + ' mm', f(c.air_ring_centroid_offset_mm, 2) + ' mm') +
        row('Open air ports', r.open_ports == null ? 'inspect to see' : r.open_ports + ' / 40', '40 / 40');
    },
    inspect: function (which) {
      if (mnt.inspected[which]) return;
      mnt.inspected[which] = true; E.addTime(INSPECT_COST[which]);
      var box = $('mInsp');
      if (which === 'ring') {
        var st = H.ringState(mnt.active.blocked), P = H.ports(), bl = {}; mnt.active.blocked.forEach(function (i) { bl[i] = true; });
        var svg = '<svg class="ring" viewBox="-52 -52 104 104" role="img" aria-label="Air ring: ' + st.open_count + ' of 40 ports open">' + '<circle r="40" class="rc"/>' +
          P.map(function (p, i) { return '<circle cx="' + p.x_mm.toFixed(2) + '" cy="' + (-p.y_mm).toFixed(2) + '" r="2.6" class="' + (bl[i] ? 'pb' : 'po') + '"/>'; }).join('') + '<circle r="2" class="ax0"/></svg>';
        box.innerHTML += '<div class="insp">' + svg + '<div>' + tag('REFERENCE') + 'Port layout. ' + tag('CALCULATED') + st.open_count + ' of 40 open, offset ' + f(st.centroid_offset_mm, 2) + ' mm.' +
          (st.closed_count ? '<p class="note">The lab cannot predict how the plume or the finish changes from this. It only shows the readings and the offset.</p>' : '') + '</div></div>';
      } else {
        var dl = Lab.delivery({ mode: set.mode, bore_mm: 4.76, viscosity_cP: 40, flow_mL_min: 32, supply_bar: REF_SUPPLY_BAR }, mnt.active.restriction);
        var hose = dl.dp_hose_bar, rest = dl.dp_total_bar - dl.dp_hose_bar;
        box.innerHTML += '<div class="insp">' + tag('CALCULATED') + 'Line check at ' + f(dl.flow_mL_min, 1) + ' mL/min: hose ' + f(hose, 3) + ' bar, rest of the line ' + f(rest, 3) + ' bar.' +
          (mnt.active.restriction ? ' ' + tag('ASSUMPTION', mnt.active.label) + 'Restriction modelled in series (new model extension).' : '') + '</div>';
      }
      mnt.readings(); Lab.invalidate();
    },
    run: function (tagName) {
      var rd = H.readings(mnt.active, mnt.opts()), q = rd.paint_flow_mL_min;
      startClean({ path: basePath, flow_mL_min: q, fan: 1, standoff_mm: 180, settings: { delivery_mode: set.mode, flow_mL_min: q, fault_state: mnt.active.kind === 'none' ? 'no active fault' : 'hidden fault active', correction: mnt.fixed || 'none' } }, function (cur) {
        var r = cur.results; r.paint_supply_pressure_bar = rd.paint_supply_pressure_bar; r.shaping_air_flow_ratio = rd.shaping_air_flow_ratio;
        mnt.runs.push({ label: tagName || (mnt.runs.length ? 'Run ' + (mnt.runs.length + 1) : 'First run'), q: q, mean: r.roi_mean_um_eq, pct: r.roi_mean_pct_of_reference });
        var rows = mnt.runs.map(function (x) { return [x.label, f(x.q, 1) + ' mL/min · ' + f(x.mean, 1) + ' µm-eq (' + f(x.pct, 0) + ' %)']; });
        var done = mnt.diag && mnt.fixed && tagName === 'after correction';
        $('result').innerHTML = group('Panel dose (zone mean, % of last good panel)', 'CALCULATED', kv(rows)) +
          (done ? '<div class="verdict ' + (mnt.fixed === mnt.fault.kind ? 'ok' : 'bad') + '" id="mDone"><b>Diagnosis complete.</b> ' + (mnt.fixed === mnt.fault.kind ? 'The fix matched the fault.' : 'The fix did not match: the fault was ' + faultName(mnt.fault.kind) + '.') + '</div>' : '') +
          (mnt.fault.kind === 'blocked_ports' && done ? '<p class="note">Blocked air ports change the readings and the ring offset only. The panel dose here does not change because the lab has no plume model for it.</p>' : '') + saveBtns();
        bindSave(function () { return 'Maintenance ' + (mnt.runs.length); });
      });
    },
    diagnose: function () {
      var g = document.querySelector('input[name=dg]:checked');
      if (!g) { $('mDiag').innerHTML = '<p class="note">Pick a cause first.</p>'; return; }
      var r = H.checkDiagnosis(mnt.fault, g.value); mnt.diag = { guess: g.value, correct: r.correct };
      $('mDiag').innerHTML = '<div class="verdict ' + (r.correct ? 'ok' : 'bad') + '" id="mDiagRes">' + (r.correct ? 'Correct' : 'Not this one') + ': the hidden change was ' + faultName(r.actual) + '.</div>';
    },
    fix: function () {
      var v = $('mFix').value; if (!v) { $('mDiag').innerHTML += '<p class="note">Choose a fix first.</p>'; return; }
      mnt.fixed = v;
      if (v === mnt.fault.kind) mnt.active = H.makeFault('none');
      mnt.readings();
      mnt.run('after correction');
    },
    status: function () { return jobStatus(''); }
  };
  function faultName(k) { return k === 'restriction' ? 'a paint-line restriction' : k === 'blocked_ports' ? 'blocked air ports' : 'nothing'; }

  /* ====================================================================== SANDBOX + CHALLENGE */
  function allControls() {
    return '<details class="grpd" open><summary>Colour change</summary>' + slider('purge_s') + slider('prime_s') + '</details>' +
      '<details class="grpd" open><summary>Delivery</summary>' + modeToggle() + slider('bore_mm') + slider('viscosity_cP') + slider('flow_mL_min') + slider('supply_bar') + '<p class="note" id="sbQ"></p></details>' +
      '<details class="grpd" open><summary>Path and spray</summary>' + slider('speedIdx') + slider('pitch_mm') + slider('fan') + slider('standoff_mm') + '<div id="rng"></div></details>';
  }
  function fullOpts() {
    var d = Lab.delivery(set), p = pathNow();
    return { purge_s: set.purge_s, prime_s: set.prime_s, bore_mm: set.bore_mm, flow_mL_min: d.flow_mL_min, path: p, fan: set.fan, standoff_mm: set.standoff_mm, pitch_mm: set.pitch_mm, speed_x: speed(),
      settings: { purge_s: set.purge_s, prime_s: set.prime_s, bore_mm: set.bore_mm, viscosity_cP: set.viscosity_cP, delivery_mode: set.mode, supply_bar: set.mode === 'fixed_pressure' ? set.supply_bar : null, flow_mL_min: d.flow_mL_min, speed_x: speed(), pitch_mm: set.pitch_mm, fan: set.fan, standoff_mm: set.standoff_mm } };
  }
  function bindAll(card) {
    function upd() {
      var o = fullOpts(); $('rng').innerHTML = rangeNote({ path: o.path, flow_mL_min: o.flow_mL_min, fan: set.fan, standoff_mm: set.standoff_mm });
      $('sbQ').innerHTML = tag('CALCULATED') + 'Delivered flow ' + f(o.flow_mL_min, 1) + ' mL/min · hose ' + f(Lab.ruleChangeover(set.bore_mm).z4_mL, 1) + ' mL' + (Math.abs(set.viscosity_cP - 40) < 1e-9 ? '' : ' · viscosity is a teaching value');
    }
    bindSliders(card, upd); bindMode(card, upd); upd();
  }
  function fullResultRows(r) {
    return kv([['Changeover time', f(r.changeover_s, 1) + ' s'], ['Fresh paint to waste', f(r.fresh_paint_to_waste_mL, 1) + ' mL'], ['Solvent used', f(r.solvent_used_mL, 1) + ' mL'],
      ['Peak old colour', Lab.pc(r.peak_old_colour_pct)], ['Peak solvent', Lab.pc(r.peak_solvent_pct)], ['Zone mean', f(r.roi_mean_um_eq, 1) + ' µm-eq'], ['Zone 10th pct.', f(r.roi_p10_um_eq, 1) + ' µm-eq'],
      ['Edge-strip mean', f(r.edge_mean_um_eq, 1) + ' µm-eq'], ['Spray lost', f(r.lost_mL, 2) + ' mL (' + f(r.lost_pct, 2) + ' %)']]);
  }
  var sandbox = {
    id: 'sandbox', label: 'Sandbox', line: true,
    question: 'Try anything. What happens to the line and the panel?',
    runLabel: 'Run',
    build: function (card) {
      card.innerHTML = '<p class="task">Every control at once. Run the colour change and the panel with your settings.</p>' + allControls() +
        '<div class="actions"><button type="button" class="btn btn-primary" id="bRun">Run colour change + panel</button></div><div id="result" class="result" aria-live="polite"></div>' +
        details(null, ['Line model as in experiment 1 at the chosen bore. Spray at the delivered flow (experiment 2) along the chosen path (experiment 3) with the chosen width and stand-off (experiment 4).', 'Settings outside the saved cases are model extrapolation.']);
      bindAll(card);
      $('bRun').addEventListener('click', function () { sandbox.run(); });
    },
    reset: function () { newCur({ sess: new Lab.LineSession({ bore_mm: set.bore_mm }), path: pathNow(), fan: set.fan, standoff_mm: set.standoff_mm }); if ($('result')) $('result').innerHTML = ''; },
    run: function () {
      $('result').innerHTML = '';
      startProgram(fullOpts(), function (cur) {
        $('result').innerHTML = verdictHTML(cur.results) + group('Result', 'CALCULATED', fullResultRows(cur.results) + balanceLine(cur.results)) + saveBtns();
        bindSave(function () { return 'Sandbox ' + (Lab.trials.count() + 1); });
      });
    },
    status: function () { return jobStatus('Sandbox'); }
  };

  var chAttempts = [];
  var challenge = {
    id: 'challenge', label: 'Challenge', line: true,
    question: 'Can you meet all three targets with the least waste and time?',
    runLabel: 'Run attempt',
    build: function (card) {
      var edgeT = Lab.REF.edge_target_frac * Lab.reference().stats.edge_mean_um_eq;
      card.innerHTML = '<p class="task">Meet all three targets. Then waste as little liquid and time as you can.</p>' +
        group('Targets', 'ASSUMPTION', '<ol class="targets"><li>Bell inside the assumed limits for the whole pass.</li>' +
          '<li>Zone 10th percentile ≥ ' + f(Lab.REF.p10_target_um_eq, 1) + ' µm-eq (60 % of the reference-run zone mean ' + f(Lab.REF.zone_mean_um_eq, 1) + ').</li>' +
          '<li>Edge-strip mean ≥ ' + f(edgeT, 1) + ' µm-eq (95 % of the reference-run edge mean ' + f(Lab.reference().stats.edge_mean_um_eq, 1) + ').</li></ol>' +
          '<p class="note">Score: liquid not on the panel (fresh paint to waste + solvent + spray that misses) and process time. Lower is better. Shown after a run.</p>') +
        allControls() +
        '<div class="actions"><button type="button" class="btn btn-primary" id="bRun">Run attempt</button></div><div id="result" class="result" aria-live="polite"></div>' +
        group('Your attempts', 'CALCULATED', '<div id="chList"><p class="muted">No attempts yet.</p></div>') +
        '<div class="actions"><button type="button" class="btn" id="bAns" disabled>Show a known passing setting</button></div><div id="ansBox"></div>';
      bindAll(card);
      $('bRun').addEventListener('click', function () { challenge.run(); });
      $('bAns').addEventListener('click', function () { $('ansBox').innerHTML = challenge.answer(); this.disabled = true; });
      challenge.list();
    },
    reset: function () { newCur({ sess: new Lab.LineSession({ bore_mm: set.bore_mm }), path: pathNow(), fan: set.fan, standoff_mm: set.standoff_mm }); if ($('result')) $('result').innerHTML = ''; },
    score: function (r) {
      var edgeT = Lab.REF.edge_target_frac * Lab.reference().stats.edge_mean_um_eq;
      var t = [r.first_pass === 'PASS', r.roi_p10_um_eq >= Lab.REF.p10_target_um_eq, r.edge_mean_um_eq >= edgeT];
      return { targets: t, all: t[0] && t[1] && t[2], liquid_not_on_panel_mL: r.fresh_paint_to_waste_mL + r.solvent_used_mL + r.lost_mL, process_time_s: r.process_time_s };
    },
    run: function () {
      $('result').innerHTML = '';
      startProgram(fullOpts(), function (cur) {
        var r = cur.results, sc = challenge.score(r); r.challenge = sc;
        chAttempts.push({ sc: sc, s: cur.settings });
        var names = ['Bell inside the limits', 'Zone 10th percentile', 'Edge-strip mean'];
        $('result').innerHTML = '<div class="verdict ' + (sc.all ? 'ok' : 'bad') + '" id="chVerdict"><b>' + (sc.all ? 'All targets met' : 'Targets missed') + '</b><ul class="tl">' +
          sc.targets.map(function (ok, i) { return '<li class="' + (ok ? 'ok' : 'bad') + '">' + (ok ? '✓ ' : '✕ ') + names[i] + '</li>'; }).join('') + '</ul></div>' +
          group('Score', 'CALCULATED', kv([['Liquid not on the panel', '<span id="chLiq">' + f(sc.liquid_not_on_panel_mL, 1) + '</span> mL'], ['Process time', '<span id="chTime">' + f(sc.process_time_s, 1) + '</span> s'],
            ['Zone 10th pct.', f(r.roi_p10_um_eq, 1) + ' µm-eq'], ['Edge-strip mean', f(r.edge_mean_um_eq, 1) + ' µm-eq'], ['Peak old / solvent', f(r.peak_old_colour_pct, 3) + ' / ' + Lab.pc(r.peak_solvent_pct)]])) + saveBtns();
        bindSave(function () { return 'Challenge ' + chAttempts.length; });
        challenge.list();
      });
    },
    list: function () {
      var l = $('chList'); if (!l) return;
      if (chAttempts.length) l.innerHTML = '<table class="mini"><thead><tr><th>#</th><th>Targets</th><th>Liquid mL</th><th>Time s</th></tr></thead><tbody>' +
        chAttempts.map(function (a, i) { return '<tr><td>' + (i + 1) + '</td><td class="' + (a.sc.all ? 'ok' : 'bad') + '">' + a.sc.targets.filter(Boolean).length + '/3</td><td>' + f(a.sc.liquid_not_on_panel_mL, 1) + '</td><td>' + f(a.sc.process_time_s, 1) + '</td></tr>'; }).join('') + '</tbody></table>';
      var b = $('bAns'); b.disabled = chAttempts.length < 3 || !!$('ansBox').innerHTML;
      b.title = chAttempts.length < 3 ? 'Available after three of your own attempts (' + chAttempts.length + '/3)' : '';
    },
    answer: function () {
      return '<div class="grid-ans">' + tag('CALCULATED') + 'Known passing setting: purge 10 s, prime 90 s, all other settings at the Epson T3 baseline (bore 4.76 mm, 32 mL/min fixed flow, speed 1×, spacing 52 mm, fan 1.0, 180 mm stand-off). ' +
        'Run it to see its score. It is a grid point, not an optimum, and the targets are teaching assumptions.</div>';
    },
    status: function () { return jobStatus('Challenge'); }
  };

  Lab.STEPS = [first, cc, del, cov, ovs, mnt, sandbox, challenge];
  Lab.stepsInternal = { set: set, attemptsCC: attemptsCC, attemptsOV: attemptsOV, chAttempts: chAttempts, mnt: mnt };
})();
