import assert from "node:assert/strict";
import { Placement } from "../public/placement.js";
import { pnp, project, F } from "../public/space.js";
import {
  Vector3,
  Mesh,
  BoxGeometry,
  Matrix4,
  Quaternion,
} from "../public/lib/three.js";
const pose = (x) => new Matrix4().makeTranslation((3 * x) / F, 0, -3);
const pos = (m) => (m.elements[12] * F) / 3;
const a = new Placement(new Mesh(new BoxGeometry()));
const rows = [];
for (let u = 30; u < 210; u += 20)
  for (let v = 20; v < 630; v += 40) {
    const z = 2 + (rows.length % 3);
    const p = new Vector3(((u - 240) * z) / F, ((320 - v) * z) / F, 3 - z);
    const [x, y] = project(p, pose(12));
    rows.push({ u: x, v: y, p });
  }
assert(Math.abs(pos(pnp(rows, pose(0)).pose) - 12) < 0.001);
assert(!pnp(rows.slice(0, 32), pose(0)));
assert(!pnp(rows, pose(65)));
let rms = 0;
for (let i = 0; i < 100; i++) {
  a.observe(pose(0.7 * Math.sin(i * 2.5)), i * 40, null, true, "采集", true);
  const m = a.forFrame({ time: i * 40 + 33, clock: "采集" }, null);
  rms += pos(m) ** 2;
}
console.log("static RMS", Math.sqrt(rms / 100));
assert(Math.sqrt(rms / 100) < 0.2);
a.clear();
for (let i = 0; i <= 8; i++)
  a.observe(pose(i * 6), i * 60, null, true, "采集", true);
const anchor = a.fixed.clone();
assert(
  Math.abs(pos(a.forFrame({ time: 510, clock: "采集" }, null)) - 51) < 0.25,
);
assert.deepEqual(a.fixed, anchor);
assert.deepEqual(a.forFrame({ time: 510, clock: "回调" }, null), anchor);
assert.deepEqual(a.forFrame({ time: 720, clock: "采集" }, null), anchor);
a.clear();
const heading = (angle, time) => ({
  q: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle),
  kind: "陀螺仪",
  time,
});
a.observe(pose(0), 0, heading(0, 0), true, "采集", true);
const m = a.forFrame({ time: 33, clock: "采集" }, heading(0.03, 33));
assert(Math.abs(pos(m) - F * Math.sin(0.03)) < 0.01);
console.log(
  "PASS partial occlusion, reject unstable fit, translation, timestamp, gyro",
);
