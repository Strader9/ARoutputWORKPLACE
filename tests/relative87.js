import assert from "node:assert/strict";
import { Placement } from "../public/placement.js";
import {
  Group,
  Matrix4,
  Vector3,
  Quaternion,
  Euler,
} from "../public/lib/three.js";

const obj = new Group(),
  anchor = new Placement(obj);
const rest = new Vector3(0, 0, 0.36),
  offset = new Vector3(0.1, -0.05, 0.21);
const scale = new Vector3(0.6, 0.6, 0.6);
obj.rotation.set(0.31, -0.2, 0.05);
const rotation = obj.quaternion.clone();
const world = new Matrix4().makeRotationY(0.25).setPosition(0.3, 0.1, -3);
const local = new Matrix4().makeRotationZ(0.28).setPosition(0.2, -0.05, 0);
const card = world.clone().multiply(local);
anchor.observe(card, 100, null);
anchor.registerCard(world, card);
for (const angle of [-0.65, 0, 0.4, 0.72]) {
  const map = new Matrix4()
    .makeRotationY(angle)
    .setPosition(0.3, -0.08, -3 + angle);
  const expected = map.clone().multiply(local);
  const derived = anchor.fromMap(map);
  for (const zoom of [0.25, 1, 2, 4]) {
    anchor.fit(obj, rest, offset, scale, zoom, true);
    obj.updateMatrix();
    const relative = expected
      .clone()
      .invert()
      .multiply(derived)
      .multiply(obj.matrix);
    assert(rest.clone().applyMatrix4(relative).distanceTo(offset) < 1e-8);
    const q = new Quaternion();
    relative.decompose(new Vector3(), q, new Vector3());
    assert(q.angleTo(rotation) < 1e-6);
  }
}
anchor.clear();
assert(anchor.fromMap(world).equals(world));
console.log(
  "PASS card-relative XYZ and rotation across distance, tilt, zoom, reset",
);
