import assert from "node:assert/strict";
import { Placement } from "../public/placement.js";
import {
  BoxGeometry,
  Mesh,
  Matrix4,
  PerspectiveCamera,
  Quaternion,
  Vector3,
} from "../public/lib/three.js";
const camera = new PerspectiveCamera(45, 0.75, 0.01, 100);
const a = new Placement(new Mesh(new BoxGeometry(0.8, 0.9, 0.8)), camera);
const at = (x) => new Matrix4().makeTranslation(x, 0, -2);
const heading = (angle, time) => ({
  kind: "陀螺仪",
  time,
  q: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle),
});
a.observe(at(0.15), 10, heading(0, 10));
a.observe(null, 110, heading(0.1, 110));
assert(a.bridge && a.pose("fixed").elements[13] < -0.19);
a.observe(null, 520, heading(0.2, 520));
assert.equal(a.pose("fixed"), null);
const orbit = a.pose("screen", heading(0.5, 520));
assert(Math.abs(orbit.elements[6] - Math.sin(0.5)) < 0.0001);
assert.deepEqual(orbit.elements.slice(12), at(0.15).elements.slice(12));
a.observe(at(2), 700);
a.observe(at(2), 750);
assert(
  new Vector3().setFromMatrixPosition(a.pose("fixed")).project(camera).x > 1,
);
a.observe(null, 1000);
assert.equal(a.pose("fixed"), null);
a.drag(30, -30);
assert.notDeepEqual(a.pose("screen").elements, orbit.elements);
a.clear();
assert.equal(a.pose("screen"), null);
console.log(
  "PASS camera rotation, no stale screen transform, exit frustum, pivot and drag",
);

a.observe(at(0), 0, heading(0, 0));
for (let deg = 0; deg <= 720; deg++) {
  const q = new Quaternion().setFromAxisAngle(
    new Vector3(0, 0, 1),
    (deg * Math.PI) / 180,
  );
  const m = a.pose("screen", { kind: "陀螺仪", q, time: deg });
  assert(Math.abs(m.elements[5] - 1) < 1e-6);
}
for (let deg = -360; deg < 360; deg++) {
  a.drag(50, 200);
  const m = a.pose("screen", heading((deg * Math.PI) / 180, deg));
  assert(m.elements[5] >= Math.cos(1.13) - 1e-6);
}
console.log("PASS roll suppression and pitch limits");
