import assert from "node:assert/strict";
import { Placement } from "../public/placement.js";
import { Group, Matrix4, Vector3, Quaternion } from "../public/lib/three.js";
function test(still) {
  const p = new Placement(new Group());
  let sum = 0,
    previous;
  for (let i = 0; i <= 240; i++) {
    const sign = i === 0 ? 0 : i % 2 ? 1 : -1;
    const m = new Matrix4()
      .makeRotationY(0.045 * sign)
      .setPosition(0.2 + (sign * 2 * 3) / 773, 0, -3 + sign * 0.03);
    p.observe(
      m,
      i * 50,
      { time: i * 50, kind: "imu", q: new Quaternion() },
      true,
      "cam",
      false,
      i * 50,
      true,
      { still },
    );
    const edge = new Vector3(0.25, 0, 0.45).applyMatrix4(p.fixed);
    const x = (-773 * edge.x) / edge.z;
    if (i > 1) sum += (x - previous) ** 2;
    previous = x;
  }
  return Math.sqrt(sum / 239);
}
const before = test(false),
  after = test(true);
console.log({ before, after });
assert(after < before * 0.7);
