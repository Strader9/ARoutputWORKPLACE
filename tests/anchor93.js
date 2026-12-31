import assert from "node:assert/strict";
import { Matrix4, Quaternion, Vector3 } from "../public/lib/three.js";
import { Space, pnp, project, F } from "../public/space.js";
const first = new Matrix4().makeTranslation(0, 0, -3);
const motion = new Matrix4()
  .makeRotationY(0.02)
  .multiply(new Matrix4().makeTranslation(-0.14, 0, -3));
const rows = [];
for (let y = 30; y < 630; y += 32)
  for (let x = 25; x < 470; x += 42) {
    const z = 2.9 + (rows.length % 5) * 0.04;
    const p = new Vector3(((x - 240) * z) / F, ((320 - y) * z) / F, 3 - z);
    const [u, v] = project(p, motion);
    rows.push({
      p,
      u: u + 0.45 * Math.sin(y) + (0.004 * (x - 240) ** 2) / 240,
      v: v + 0.35 * Math.cos(x),
    });
  }
const q = new Quaternion().setFromRotationMatrix(motion);
const visual = pnp(rows, first),
  joint = pnp(rows, first, { q, sigma: 0.004 });
const angle = (m) => q.angleTo(new Quaternion().setFromRotationMatrix(m.pose));
assert(joint.fused && angle(joint) < angle(visual));
const outlier = pnp(rows, first, {
  q: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.5),
  sigma: 0.004,
});
assert(!outlier.fused && outlier.pose.equals(visual.pose));
const map = new Space(first);
for (const x of [0.12, 0.15, 0.18]) {
  const fake = new Matrix4().makeTranslation(-x, 0, -3);
  map.learn(
    fake,
    rows.map(({ p }, i) => [...project(p, first), ...project(p, first), i]),
  );
}
assert(!map.ready && !map.candidates);
const terrain = [];
for (let y = 35; y < 620; y += 27)
  for (let x = 34; x < 460; x += 33) {
    const z = y < 165 ? 2.4 : y > 470 ? 4.2 : 3;
    terrain.push(new Vector3(((x - 240) * z) / F, ((320 - y) * z) / F, 3 - z));
  }
const removed = new Space(first);
removed.turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.022);
for (const dx of [0, 0.115, 0.145]) {
  const next = new Matrix4()
    .makeRotationFromQuaternion(removed.turn)
    .setPosition(-dx, 0, 0)
    .multiply(first);
  const pairs = terrain.map((p, i) => [
    ...project(p, first),
    ...project(p, next),
    i,
  ]);
  removed.learnWithoutPrint(pairs);
  if (!dx) assert(!removed.candidates);
}
assert(removed.ready && removed.estimatedScale);
assert(
  Math.abs(removed.last.elements[12] + 0.145 + 3 * Math.sin(0.022)) < 0.001,
);
console.log("PASS removed before triangulation", removed.cloud.size);
console.log(
  "PASS visual, joint angle (rad)",
  angle(visual),
  angle(joint),
  "bad gyro and moving card rejected",
);
