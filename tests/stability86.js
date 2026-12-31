import assert from "node:assert/strict";
import { Placement } from "../public/placement.js";
import { Sensors } from "../public/motion.js";
import {
  Matrix4,
  Mesh,
  BoxGeometry,
  Quaternion,
  Vector3,
} from "../public/lib/three.js";
const s = new Sensors();
const h = (time, y) => ({
  time,
  kind: "imu",
  q: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), y),
});
s.orientations.push(h(100, 0), h(150, 0.1));
assert(!s.at(99) && !s.at(236));
assert(s.at(125).q.angleTo(h(125, 0.05).q) < 1e-6);
const p = new Placement(new Mesh(new BoxGeometry()));
const push = (t, x) =>
  p.observe(
    x == null ? null : new Matrix4().makeTranslation((3 * x) / 773, 0, -3),
    t,
    null,
    true,
    "camera",
    true,
    t,
    true,
  );
push(100, 0);
push(135, 3);
push(170, 6);
const old = p.fixed.clone();
push(204, null);
assert(p.live && p.coasting && p.fixed.equals(old));
push(260, null);
assert(!p.live);
push(300, 6);
push(330, 200);
assert(p.live && p.fixed.equals(old));
push(610, 200);
assert(!p.live);
push(650, 200);
assert(p.live && !p.coasting);
p.resetPrediction();
assert(!p.live && !p.velocity);
push(690, 200);
assert(!p.live);
push(720, 200);
assert(p.live);
console.log("PASS sensor timing, brief gap, long loss, stale jump, mode reset");
