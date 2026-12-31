import assert from "node:assert/strict";
import { Placement, cardObservation } from "../public/placement.js";
import { ShortMotion } from "../public/motion.js";
import { Matrix4, Mesh, Quaternion } from "../public/lib/three.js";
const pose = (x) => new Matrix4().makeTranslation(x, 0, -3);
const m = new ShortMotion(0.18);
for (let i = 0; i <= 5; i++) m.observe(pose(-i * 0.04), i * 40, "cam", 0.4, 45);
const gap = m.predict(280, "cam", null, null);
assert(Math.abs(gap[12] + 0.28) < 1e-6);
assert.equal(m.predict(280, "new", null, null), null);
assert.equal(m.predict(325, "cam", null, null), null);
assert(m.predict(400, "cam", null, new Quaternion()));
assert.equal(m.predict(401, "cam", null, new Quaternion()), null);
const imu = m.predict(280, "cam", {
  q: [0, 0, 0, 1],
  linear: true,
  p: [0.0018, 0, 0],
});
assert(Math.abs(imu[12] + 0.29) < 1e-6);
const map = pose(-0.2),
  card = pose(0.2),
  local = { local: true, n: 55, rms: 0.5, spatial: true, cardPoints: 25 };
assert.equal(cardObservation(card, map, local), map);
assert.equal(cardObservation(card, map, { ...local, local: false }), card);
const fused = cardObservation(pose(-0.19), map, local);
assert(fused.elements[12] > -0.2 && fused.elements[12] < -0.195);
const p = new Placement(new Mesh());
p.observe(map, 200, null, true, "cam");
p.observe(null, 280, null, true, "cam", false, null, true);
p.previewGap(new Matrix4().fromArray(gap), 280, "cam");
assert(p.predicting);
assert.deepEqual(p.fixed.elements, map.elements);
assert.equal(p.last, 200);
p.observe(null, 401, null, true, "cam", false, null, true);
p.previewGap(new Matrix4().fromArray(gap), 401, "cam");
assert(!p.predicting);
console.log(
  "PASS velocity, IMU, timeout, clock, card conflict and anchor isolation",
);
