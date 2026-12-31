import assert from "node:assert/strict";
import { Placement } from "../public/placement.js";
import { Group, Matrix4, Quaternion, Vector3 } from "../public/lib/three.js";
const p = new Placement(new Group());
const map = new Matrix4().makeTranslation(0, 0, -3);
function step(time, dx, dy, m = null) {
  const motion = {
    epoch: 1,
    offset: new Vector3(dx, dy, 0),
    lastGood: time,
    lastTravel: time,
  };
  p.observe(
    m,
    time,
    { time, kind: "imu", q: new Quaternion() },
    true,
    "cam",
    false,
    time,
    true,
    motion,
  );
}
step(0, 0, 0, map);
step(150, -0.12, 0);
assert(!p.unverified(150));
for (let t = 500; t <= 8000; t += 50) {
  step(t, -0.12, Math.sin(t / 800));
  assert(p.unverified(t) && p.fixed.equals(map) && p.live);
}
step(8100, 0, 0, map);
step(8200, 0, -0.12, map.clone().setPosition(0, -0.36, -3));
assert(!p.paused && !p.unverified(8200));
assert(p.origin.equals(map));
console.log(
  "PASS background drift cannot move the map, downward reentry verified",
);
