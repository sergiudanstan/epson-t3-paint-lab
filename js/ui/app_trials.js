/* FabKit Robotic Painting Lab - trials notebook: save, baseline, compare (same scale, shared probe, difference map,
 * change table), export JSON / CSV via Blob download. Kept in the tab only.
 */
(function () {
  'use strict';
  var Lab = window.Lab, UI = window.PaintLabUI, $ = Lab.$, f = Lab.f, esc = Lab.esc, tag = Lab.tag;
  var list = [], baseId = null, nextId = 1, selB = null, cmpView = null, diffView = null, probe = { x_mm: 0, z_mm: 1304 }, pairKey = '';

  var WHY = {
    purge_s: 'Solvent purge pushes the old colour out (final purge, laminar shells)',
    purge_time_s: 'Purge sequence time: how much old colour and air leave the line',
    prime_s: 'Prime pushes the solvent tail out of the hose (mixed fill)',
    prime_time_s: 'Prime time: how much solvent tail is displaced before the pass',
    bore_mm: 'Hose volume π d² L / 4 sets purge/prime volume; Δp ∝ 1 / d⁴',
    viscosity_cP: 'Δp ∝ μ at fixed flow; Q ∝ 1 / μ at fixed pressure',
    delivery_mode: 'Fixed flow sets Q; fixed pressure sets Δp and Q follows',
    supply_bar: 'Q = π d⁴ Δp / (128 μ L)',
    set_flow_mL_min: 'Metered flow',
    flow_mL_min: 'Dose ∝ flow (pose volume = flow · dt)',
    speed_x: 'Dose ∝ time per pose = 1 / speed',
    pitch_mm: 'Overlap of the three passes (sum of footprints)',
    fan: 'Ring radius R0 and blur σ grow with the fan factor',
    standoff_mm: 'Flight time T = s / 8000 sets R0, σ and gravity drop',
    colour: 'Cosmetic only: no model term',
    correction: 'Removes the series restriction or reopens ports',
    fault_state: 'Series restriction (new model extension) or port count'
  };
  var EVID_SETTING = 'INPUT';
  /** settings keys -> export key with unit */
  var SKEY = { purge_s: 'purge_s', purge_time_s: 'purge_time_run_s', prime_s: 'prime_s', prime_time_s: 'prime_time_run_s', bore_mm: 'bore_mm', viscosity_cP: 'viscosity_cP',
    delivery_mode: 'delivery_mode', supply_bar: 'supply_pressure_bar', set_flow_mL_min: 'set_flow_mL_min', flow_mL_min: 'delivered_flow_mL_min', speed_x: 'robot_speed_x',
    pitch_mm: 'pass_spacing_mm', fan: 'fan_factor', standoff_mm: 'standoff_mm', colour: 'colour_hex', correction: 'correction', fault_state: 'fault_state' };
  var RKEY = { first_pass: 'first_pass_verdict', ratio_min: 'running_ratio_min_A_to_B', ratio_max: 'running_ratio_max_A_to_B', Re: 'Reynolds_number', roi_cv: 'roi_cv_ratio',
    mass_residual_rel: 'mass_residual_rel', shaping_air_flow_ratio: 'shaping_air_flow_ratio', flow_mL_min: 'delivered_flow_mL_min' };

  function trialFields(t) {
    var out = [];
    Object.keys(t.settings || {}).forEach(function (k) {
      var v = t.settings[k]; if (v == null) return;
      var ev = k === 'colour' ? 'ILLUSTRATION' : (k === 'viscosity_cP' ? (Math.abs(v - 40) < 1e-9 ? 'REFERENCE' : 'ASSUMPTION') : EVID_SETTING);
      out.push({ group: 'setting', key: SKEY[k] || k, value: v, evidence: ev });
    });
    Object.keys(t.results || {}).forEach(function (k) {
      var v = t.results[k];
      if (k === 'challenge' && v) {
        out.push({ group: 'result', key: 'challenge_all_targets_met', value: v.all, evidence: 'CALCULATED' });
        out.push({ group: 'result', key: 'challenge_liquid_not_on_panel_mL', value: v.liquid_not_on_panel_mL, evidence: 'CALCULATED' });
        out.push({ group: 'result', key: 'challenge_process_time_s', value: v.process_time_s, evidence: 'CALCULATED' });
        return;
      }
      if (v == null || typeof v === 'object') return;
      out.push({ group: 'result', key: RKEY[k] || k, value: typeof v === 'number' && !isFinite(v) ? null : v, evidence: 'CALCULATED' });
    });
    out.push({ group: 'limit', key: 'acceptance_limits', value: 'old<0.5%, solvent<1%, air<1%, ratio 4:1 +-5% over 50 mL', evidence: 'ASSUMPTION' });
    return out;
  }

  var T = Lab.trials = {
    count: function () { return list.length; },
    all: function () { return list; },
    baselineId: function () { return baseId; },
    baseline: function () { return list.filter(function (t) { return t.id === baseId; })[0] || null; },
    save: function (cur, name) {
      var dep = Lab.curDep();
      var t = { id: nextId++, name: name || ('Trial ' + nextId), step: Lab.S.step.label, stepId: Lab.S.step.id, created: new Date().toISOString(),
        settings: JSON.parse(JSON.stringify(cur.settings || {})), results: JSON.parse(JSON.stringify(cur.results || {})), map: dep ? dep.doseMap() : null, clock_s: Lab.engine.clock(),
        old: dep && dep.species.length ? dep.layerMap('old') : null, solv: dep && dep.species.length ? dep.layerMap('solvent') : null };
      list.push(t);
      if (baseId == null) baseId = t.id;
      t.isBaseline = t.id === baseId;
      $('trialCount').textContent = list.length;
      Lab.invalidate(true);
      return t;
    },
    open: function (bId) {
      if (bId != null) selB = bId;
      $('trialsDlg').hidden = false; document.body.classList.add('dlg-open');
      render();
      $('btnCloseTrials').focus();
    },
    close: function () { $('trialsDlg').hidden = true; document.body.classList.remove('dlg-open'); $('btnTrials').focus(); },
    fields: trialFields,
    exportJSON: function () {
      var doc = { lab: 'FabKit Labs · Robotic painting', exported: new Date().toISOString(),
        evidence_classes: { CALCULATED: 'live model result', ASSUMPTION: 'stated teaching value', ILLUSTRATION: 'drawing or cosmetic colour', REFERENCE: 'saved study result or the fixed HD render', INPUT: 'learner setting' },
        units_note: 'Units are in the keys. um_eq = wet volume per area at 100 % retention (not a thickness).',
        baseline_id: baseId,
        trials: list.map(function (t) { var o = { id: t.id, name: t.name, step: t.step, baseline: t.id === baseId, created: t.created, fields: {} }; trialFields(t).forEach(function (x) { o.fields[x.key] = { value: x.value, evidence: x.evidence, group: x.group }; }); return o; }) };
      var s = JSON.stringify(doc, null, 2);
      download('paint-lab-trials.json', s, 'application/json');
      return s;
    },
    exportCSV: function () {
      var rows = [['trial_id', 'trial_name', 'step', 'baseline', 'group', 'key', 'value', 'evidence']];
      list.forEach(function (t) { trialFields(t).forEach(function (x) { rows.push([t.id, t.name, t.step, t.id === baseId, x.group, x.key, x.value, x.evidence]); }); });
      var s = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
      download('paint-lab-trials.csv', s, 'text/csv');
      return s;
    }
  };
  function csvCell(v) { if (v == null) return ''; var s = String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type })), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  $('btnCloseTrials').addEventListener('click', function () { T.close(); });
  $('btnExportJson').addEventListener('click', function () { T.exportJSON(); });
  $('btnExportCsv').addEventListener('click', function () { T.exportCSV(); });
  $('trialsDlg').addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { T.close(); return; }
    if (e.key === 'Tab') {   // keep focus inside the dialog
      var fs = $('trialsDlg').querySelectorAll('button, input, select, canvas[tabindex], [tabindex="0"]'), a = fs[0], b = fs[fs.length - 1];
      if (e.shiftKey && document.activeElement === a) { b.focus(); e.preventDefault(); } else if (!e.shiftKey && document.activeElement === b) { a.focus(); e.preventDefault(); }
    }
  });
  $('trialsDlg').addEventListener('click', function (e) { if (e.target === $('trialsDlg')) T.close(); });

  function short(t) {
    var r = t.results || {}, p = [];
    if (r.first_pass) p.push(r.first_pass);
    if (Lab.fin(r.fresh_paint_to_waste_mL)) p.push(f(r.fresh_paint_to_waste_mL, 0) + ' mL paint waste');
    if (Lab.fin(r.roi_mean_um_eq)) p.push(f(r.roi_mean_um_eq, 1) + ' µm-eq zone');
    if (Lab.fin(r.lost_pct)) p.push(f(r.lost_pct, 2) + ' % lost');
    return p.join(' · ');
  }
  function render() {
    var body = $('trialsBody');
    if (!list.length) { body.innerHTML = '<p class="muted">No trials yet. Finish a panel and press Save.</p>'; return; }
    if (selB == null || selB === baseId || !list.some(function (t) { return t.id === selB; })) {
      var others = list.filter(function (t) { return t.id !== baseId; }); selB = others.length ? others[others.length - 1].id : null;
    }
    var h = '<table class="mini trials"><thead><tr><th>#</th><th>Name</th><th>Step</th><th>Result</th><th>Baseline (A)</th><th>Compare (B)</th></tr></thead><tbody>' +
      list.map(function (t) {
        return '<tr><td>' + t.id + '</td><td>' + esc(t.name) + '</td><td>' + esc(t.step) + '</td><td>' + esc(short(t)) + '</td>' +
          '<td><input type="radio" name="tA" value="' + t.id + '" aria-label="Use ' + esc(t.name) + ' as baseline"' + (t.id === baseId ? ' checked' : '') + '></td>' +
          '<td><input type="radio" name="tB" value="' + t.id + '" aria-label="Compare ' + esc(t.name) + '"' + (t.id === selB ? ' checked' : '') + (t.id === baseId ? ' disabled' : '') + '></td></tr>';
      }).join('') + '</tbody></table>';
    var A = T.baseline(), B = list.filter(function (t) { return t.id === selB; })[0];
    if (!B) h += '<p class="muted">Save a second trial to compare it with the baseline.</p>';
    else {
      if (pairKey !== A.id + ':' + B.id) { pairKey = A.id + ':' + B.id; cmpMode = pickDefault(A, B); }
      h += summaryTable(A, B) +
        '<div class="views cmp-views" role="radiogroup" aria-label="Compare view"><button type="button" class="btn btn-sm cvw" role="radio" data-cv="dose">Dose map</button><button type="button" class="btn btn-sm cvw" role="radio" data-cv="comp">Composition</button><button type="button" class="btn btn-sm cvw" role="radio" data-cv="finish">Finish view</button></div>' +
        '<div class="cmp"><div class="cmp-maps"><div class="cmp-h">A: ' + esc(A.name) + ' · B: ' + esc(B.name) + ' ' + tag('CALCULATED') + '</div><div id="cmpView"></div><div id="cmpLegend"></div></div>' +
        '<div class="cmp-diff"><div class="cmp-h">Difference B − A</div><div id="diffView"></div><div id="diffLegend"></div><div class="probe" id="cmpProbe"></div></div></div>' +
        '<h3>What changed</h3>' + changeTable(A, B);
    }
    body.innerHTML = h;
    Array.prototype.forEach.call(body.querySelectorAll('input[name=tA]'), function (r) { r.addEventListener('change', function () { baseId = +r.value; list.forEach(function (t) { t.isBaseline = t.id === baseId; }); render(); Lab.invalidate(true); }); });
    Array.prototype.forEach.call(body.querySelectorAll('input[name=tB]'), function (r) { r.addEventListener('change', function () { selB = +r.value; render(); }); });
    if (B) mountCompare(A, B);
  }
  /* plain labels with units for every setting a learner sees */
  var LABELS = {
    purge_s: ['Solvent purge', 's', 1], purge_time_s: ['Purge time', 's', 1], prime_s: ['Prime', 's', 1], prime_time_s: ['Prime time', 's', 1],
    bore_mm: ['Hose bore', 'mm', 2], viscosity_cP: ['Viscosity', 'cP', 0], delivery_mode: ['Delivery', '', null], supply_bar: ['Supply pressure', 'bar', 3],
    set_flow_mL_min: ['Set flow', 'mL/min', 0], flow_mL_min: ['Paint flow', 'mL/min', 1], speed_x: ['Robot speed', '×', 2], pitch_mm: ['Pass spacing', 'mm', 0],
    fan: ['Spray width (fan factor)', '', 2], standoff_mm: ['Stand-off', 'mm', 0], colour: ['Colour (cosmetic)', '', null], correction: ['Correction', '', null], fault_state: ['Fault', '', null]
  };
  var MODE_TXT = { fixed_flow: 'fixed flow', fixed_pressure: 'fixed pressure' };
  function setLabel(k) { return (LABELS[k] || [k])[0]; }
  function setVal(k, v) {
    if (v == null) return '–';
    var L = LABELS[k];
    if (typeof v === 'number') return f(v, L && L[2] != null ? L[2] : 2) + (L && L[1] ? ' ' + L[1] : '');
    return MODE_TXT[v] || String(v);
  }
  Lab.settingLabel = setLabel; Lab.settingValue = setVal;
  function differs(a, b) { if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a)); return (a == null ? '' : String(a)) !== (b == null ? '' : String(b)); }

  /* ---------------- compare maps */
  var cmpMode = 'dose';
  function shareMap(t) {
    if (!t.old || !t.map) return null;
    if (t._share) return t._share;
    var o = new Float64Array(t.map.length);
    for (var i = 0; i < o.length; i++) o[i] = t.map[i] > 0.5 ? 100 * (t.old[i] + t.solv[i]) / t.map[i] : 0;
    return (t._share = o);
  }
  function maxDiff(a, b) { if (!a || !b) return Infinity; var m = 0; for (var i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; }
  function pickDefault(A, B) {
    var sa = shareMap(A), sb = shareMap(B);
    return maxDiff(A.map, B.map) < 1e-6 && sa && sb && maxDiff(sa, sb) > 0.01 ? 'comp' : 'dose';
  }
  function paintTrial(t, mode) {
    var cv = Lab.mkCanvas(); if (!t.map) return cv;
    if (mode === 'comp') { if (t.old) Lab.paintMap(cv, 'comp', { dose: t.map, k: 1, old: t.old, solv: t.solv }); else Lab.paintMap(cv, 'comp', { dose: t.map, k: 1, old: new Float64Array(t.map.length) }); }
    else if (mode === 'finish') Lab.paintMap(cv, 'finish', { dose: t.map, k: 1, old: t.old, colour: (t.settings && t.settings.colour) || Lab.S.colour });
    else Lab.paintMap(cv, 'dose', { dose: t.map, k: 1 });
    return cv;
  }
  function paintDiff(A, B, mode) {
    var cv = Lab.mkCanvas();
    if (mode === 'comp') { var sa = shareMap(A) || new Float64Array(A.map.length), sb = shareMap(B) || new Float64Array(B.map.length); Lab.paintMap(cv, 'diff', { dose: sb, k: 1, base: sa }); }
    else Lab.paintMap(cv, 'diff', { dose: B.map, k: 1, base: A.map });
    return cv;
  }
  function mountCompare(A, B) {
    if (cmpView) cmpView.destroy(); if (diffView) diffView.destroy();
    cmpView = new UI.PanelView($('cmpView'), { compare: true, labels: ['A ' + A.name, 'B ' + B.name], view: Lab.CROP, maxHeight: 420, probe: probe, onProbe: function (p) { probe = p; diffView.update({ probe: p }); probeOut(A, B); } });
    diffView = new UI.PanelView($('diffView'), { labels: ['B − A', ''], view: Lab.CROP, maxHeight: 420, probe: probe, onProbe: function (p) { probe = p; cmpView.update({ probe: p }); probeOut(A, B); } });
    Array.prototype.forEach.call(document.querySelectorAll('.cvw'), function (b) { b.addEventListener('click', function () { cmpMode = b.getAttribute('data-cv'); paintCompare(A, B); }); });
    paintCompare(A, B);
  }
  function paintCompare(A, B) {
    Array.prototype.forEach.call(document.querySelectorAll('.cvw'), function (b) { var on = b.getAttribute('data-cv') === cmpMode; b.classList.toggle('is-active', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
    cmpView.update({ map: paintTrial(A, cmpMode), mapB: paintTrial(B, cmpMode), compare: true });
    diffView.update({ map: paintDiff(A, B, cmpMode) });
    $('cmpLegend').innerHTML = Lab.legendHTML(cmpMode === 'comp' ? 'comp' : cmpMode === 'finish' ? 'finish' : 'dose');
    $('diffLegend').innerHTML = cmpMode === 'comp'
      ? '<div class="legend"><div class="legend-bar" style="background:' + Lab.scale.css('diff') + '"></div><div class="legend-ticks"><span>−120</span><span>−60</span><span>0</span><span>+60</span><span>+120</span></div><div class="legend-unit">B minus A, percentage points of old colour + solvent · fixed scale</div></div>'
      : Lab.legendHTML('diff');
    probeOut(A, B);
  }
  function probeOut(A, B) {
    var comp = cmpMode === 'comp';
    var sa = comp ? shareMap(A) : null, sb = comp ? shareMap(B) : null;
    var a = comp ? (sa ? Lab.cellAt(sa, probe.x_mm, probe.z_mm, 1) : null) : Lab.cellAt(A.map, probe.x_mm, probe.z_mm, 1);
    var b = comp ? (sb ? Lab.cellAt(sb, probe.x_mm, probe.z_mm, 1) : null) : Lab.cellAt(B.map, probe.x_mm, probe.z_mm, 1);
    var fm = function (v) { return v == null ? 'opening' : comp ? Lab.pc(v) + ' old+solv.' : f(v, 1) + ' µm-eq'; };
    cmpView.update({ probeReadout: [fm(a), fm(b)] });
    var dd = a == null || b == null ? 'opening' : (Math.abs(b - a) < 0.05 ? '0.0' : (b - a > 0 ? '+' : '') + f(b - a, 1)) + (comp ? ' pp' : ' µm-eq');
    diffView.update({ probeReadout: dd });
    $('cmpProbe').innerHTML = '<div class="probe-h">Shared probe ' + tag('CALCULATED') + '</div><div class="kv"><span>x, z</span><b>' + f(probe.x_mm, 0) + ', ' + f(probe.z_mm, 0) + ' mm</b><span>A</span><b id="pA">' + fm(a) + '</b><span>B</span><b id="pB">' + fm(b) + '</b>' +
      (comp ? '<span>B − A</span><b>' + dd + '</b>' : '<span>B as % of A</span><b>' + (a > 0.5 && b != null ? Lab.pc(100 * b / a) : '–') + '</b>') + '</div>';
  }
  function summaryTable(A, B) {
    var ra = A.results || {}, rb = B.results || {}, sa = A.settings || {}, sb = B.settings || {};
    function pcs(v) { return Lab.fin(v) ? Lab.pc(v) : '–'; }
    var rows = [
      ['Verdict (assumed limits)', ra.first_pass || 'no colour change', rb.first_pass || 'no colour change'],
      ['Peak old colour at the bell', pcs(ra.peak_old_colour_pct), pcs(rb.peak_old_colour_pct)],
      ['Peak solvent at the bell', pcs(ra.peak_solvent_pct), pcs(rb.peak_solvent_pct)],
      ['Peak air at the bell', pcs(ra.peak_air_pct), pcs(rb.peak_air_pct)],
      ['Purge time run', setVal('purge_time_s', sa.purge_time_s != null ? sa.purge_time_s : sa.purge_s), setVal('purge_time_s', sb.purge_time_s != null ? sb.purge_time_s : sb.purge_s)],
      ['Prime time run', setVal('prime_time_s', sa.prime_time_s != null ? sa.prime_time_s : sa.prime_s), setVal('prime_time_s', sb.prime_time_s != null ? sb.prime_time_s : sb.prime_s)],
      ['Zone mean dose', Lab.fin(ra.roi_mean_um_eq) ? f(ra.roi_mean_um_eq, 1) + ' µm-eq' : '–', Lab.fin(rb.roi_mean_um_eq) ? f(rb.roi_mean_um_eq, 1) + ' µm-eq' : '–']
    ];
    return '<table class="mini sum" id="sumTable"><thead><tr><th></th><th>A: ' + esc(A.name) + '</th><th>B: ' + esc(B.name) + '</th></tr></thead><tbody>' +
      rows.map(function (r) { var cls = r[1] !== r[2] ? ' class="diff"' : ''; return '<tr' + cls + '><th>' + r[0] + '</th><td>' + esc(r[1]) + '</td><td>' + esc(r[2]) + '</td></tr>'; }).join('') + '</tbody></table>';
  }
  function changeTable(A, B) {
    var keys = {}; Object.keys(A.settings).concat(Object.keys(B.settings)).forEach(function (k) { keys[k] = 1; });
    var rows = Object.keys(keys).filter(function (k) { return differs(A.settings[k], B.settings[k]); });
    if (A.stepId !== B.stepId) rows.unshift('__step');
    var ra = A.results || {}, rb = B.results || {};
    if (ra.first_pass && rb.first_pass && ra.first_pass !== rb.first_pass) rows.unshift('__verdict');
    function d(k, unit, dd) { var a = ra[k], b = rb[k]; if (!Lab.fin(a) || !Lab.fin(b)) return null; var x = b - a; return (x >= 0 ? '+' : '') + f(x, dd) + ' ' + unit; }
    var cost = [d('fresh_paint_to_waste_mL', 'mL paint', 1), d('solvent_used_mL', 'mL solvent', 1), d('lost_mL', 'mL spray lost', 2), d('process_time_s', 's process', 1)].filter(Boolean).join('<br>') || '–';
    var h = '<table class="mini chg" id="chgTable"><thead><tr><th>What changed</th><th>Why (model term)</th><th>Cost in paint and process time</th></tr></thead><tbody>';
    if (!rows.length) h += '<tr><td>No setting changed</td><td>Same model, same result</td><td>' + cost + '</td></tr>';
    var costShown = false;
    rows.forEach(function (k) {
      var what, why;
      if (k === '__verdict') { what = '<b>Verdict: ' + esc(ra.first_pass) + ' → ' + esc(rb.first_pass) + '</b>'; why = 'Bell composition during the pass vs the assumed limits (peak old colour ' + Lab.pc(ra.peak_old_colour_pct) + ' → ' + Lab.pc(rb.peak_old_colour_pct) + ', solvent ' + Lab.pc(ra.peak_solvent_pct) + ' → ' + Lab.pc(rb.peak_solvent_pct) + ')'; }
      else if (k === '__step') { what = 'Experiment: ' + esc(A.step) + ' → ' + esc(B.step); why = 'Different experiment: different inputs'; }
      else { what = esc(setLabel(k)) + ': ' + esc(setVal(k, A.settings[k])) + ' → ' + esc(setVal(k, B.settings[k])); why = esc(WHY[k] || 'Model input'); }
      var c = k === '__verdict' ? '' : (costShown ? '<span class="muted">(total above)</span>' : cost);
      if (k !== '__verdict') costShown = true;
      h += '<tr' + (k === '__verdict' ? ' class="verdict-row"' : '') + '><td>' + what + '</td><td>' + why + '</td><td>' + c + '</td></tr>';
    });
    return h + '</tbody></table><p class="note">' + tag('CALCULATED') + 'Costs are B minus A from the live model. Both maps use the same fixed colour scale.</p>';
  }
})();
