import assert from "node:assert/strict";
import { Placement } from "../public/placement.js";
import { Group, Matrix4, Vector3, Quaternion } from "../public/lib/three.js";

const heading = (time, yaw) => ({
  time,
  kind: "imu",
  q: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw),
});
const anchor = new Placement(new Group());
const start = new Matrix4().makeTranslation(0.2, 0, -3);
const step = (time, yaw, pose = null) =>
  anchor.observe(
    pose,
    time,
    yaw == null ? null : heading(time, yaw),
    true,
    "cam",
    false,
    time,
    true,
  );
step(0, 0, start);
step(200, null);
for (const [time, yaw] of [
  [600, 1.2],
  [10000, Math.PI],
  [20000, 0],
]) {
  step(time, yaw);
  const expected = new Matrix4().makeRotationY(-yaw).multiply(start);
  assert(anchor.bridge && anchor.fixed.equals(start));
  assert(
    anchor.live.elements.every(
      (x, i) => Math.abs(x - expected.elements[i]) < 1e-8,
    ),
  );
}
const recovered = new Matrix4().makeTranslation(-0.5, 0, -3);
step(21000, 0, recovered);
step(21100, 0);
step(21350, 0, recovered);
assert(!anchor.paused && anchor.fixed.equals(recovered));
console.log(
  "PASS lost sensor sample, long turn, behind camera, return and slow visual recovery",
);
anchor.clear();
step(0, 0, start);
let prev,
  sum = 0;
for (let i = 1; i <= 240; i++) {
  const sign = i % 2 ? 1 : -1;
  const m = new Matrix4()
    .makeRotationY(0.045 * sign)
    .setPosition(0.2 + (sign * 2 * 3) / 773, 0, -3 + sign * 0.03);
  step(i * 50, 0, m);
  const p = new Vector3(0.25, 0, 0.45).applyMatrix4(anchor.fixed);
  const x = (-773 * p.x) / p.z;
  if (prev !== undefined) sum += (x - prev) ** 2;
  prev = x;
}
const rms = Math.sqrt(sum / 239);
console.log("Static edge step RMS (px)", rms);
assert(rms < 1.2);
