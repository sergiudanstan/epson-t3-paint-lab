import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const PL = require(path.join(ROOT, 'js/model/index.js'));

// 1. Epson T3-B401S SCARA kinematics & horizontal path reachability
const basePath = PL.geometry.baselinePath();
assert.equal(basePath.n, 241, 'Baseline path should have 241 poses (12 s at 0.05 s)');
assert.equal(basePath.reach_ok, true, 'All baseline poses must be within Epson T3 SCARA reach & joint limits');

for (const pitch of [30, 52, 80]) {
  for (const so of [120, 180, 260]) {
    const p = PL.geometry.makePath({ pitch_mm: pitch, standoff_mm: so });
    assert.equal(p.reach_ok, true, `Path pitch=${pitch}, standoff=${so} must be reachable by Epson T3`);
  }
}

// 2. Downward horizontal spray kernel (zero lateral gravity droop)
const k = PL.spray.kernel({ standoff_mm: 180, fan: 1.0 });
assert.equal(k.drop_mm, 0, 'Horizontal downward spray must have zero lateral gravity droop');
assert.ok(k.flight_s > 0.02 && k.flight_s < 0.03, 'Flight time at 180 mm standoff should be ~23.6 ms');

// 3. Baseline deposition & volume conservation
const dep = PL.spray.computeDose({ path: basePath, cell_mm: 1, flow_mL_min: 32, fan: 1.0, standoff_mm: 180 });
const b = dep.budget();
const st = dep.stats();
assert.ok(Math.abs(b.sprayed_mL - 6.4) < 0.02, `Expected 6.4 mL sprayed in 12 s at 32 mL/min, got ${b.sprayed_mL}`);
assert.ok(Math.abs(b.on_panel_mL + b.through_openings_mL + b.past_edge_mL - b.sprayed_mL) < 1e-6, 'Mass/volume conservation failed');
assert.ok(st.roi_mean_um_eq > 110 && st.roi_mean_um_eq < 135, `Expected ROI mean ~122 um-eq, got ${st.roi_mean_um_eq}`);

// Speed scaling: 1.5x faster robot => ~2/3 dose
const fastPath = PL.geometry.makePath({ speedScale: 1.5 });
const depFast = PL.spray.computeDose({ path: fastPath, cell_mm: 1, flow_mL_min: 32, fan: 1.0, standoff_mm: 180 });
const ratio = depFast.stats().roi_mean_um_eq / st.roi_mean_um_eq;
assert.ok(Math.abs(ratio - 2 / 3) < 0.02, `1.5x speed should yield ~0.667x dose, got ${ratio}`);

// 4. Delivery (Hagen-Poiseuille) & 1D colour changeover
const dRef = PL.delivery.fixedFlow({ flow_mL_min: 32, bore_mm: 4.76, viscosity_cP: 40 });
assert.equal(dRef.laminar, true, 'Reference flow must be laminar');
assert.ok(dRef.dp_total_bar > 0.04 && dRef.dp_total_bar < 0.12, `Expected dp ~0.064 bar, got ${dRef.dp_total_bar}`);

const sched = PL.changeover.scheduleFromLearner({ purge_s: 36.4, prime_s: 132.3, bore_mm: 4.76 });
const sim = PL.changeover.runSchedule(sched, { bore_mm: 4.76 });
assert.equal(sim.summary.first_pass_PASS, true, 'Full reference purge+prime should PASS changeover');

// 5. Rendered HD reference assets exist & are non-empty
for (const f of ['assets/booth-hd.mp4', 'assets/booth-hd.jpg', 'assets/booth-hd.js', 'assets/data/robot.js']) {
  const fp = path.join(ROOT, f);
  assert.ok(fs.existsSync(fp) && fs.statSync(fp).size > 10000, `Missing or empty asset: ${f}`);
}

console.log('ALL TESTS PASSED:', {
  roi_mean_um_eq: +st.roi_mean_um_eq.toFixed(2),
  lost_percent: +b.lost_percent.toFixed(1),
  dp_bar: +dRef.dp_total_bar.toFixed(4),
  changeover_pass: sim.summary.first_pass_PASS
});
