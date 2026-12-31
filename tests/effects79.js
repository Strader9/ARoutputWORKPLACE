import * as T from "../public/lib/three.js";
import { motionRig } from "../public/effects.js";
import assert from "node:assert/strict";
const root = new T.Group(),
  scene = new T.Group(),
  inner = new T.Group(),
  mat = new T.MeshBasicMaterial();
root.add(scene);
scene.add(inner);
inner.rotation.z = Math.PI / 2;
inner.scale.setScalar(2);
const parts = [-1, 1].map((y) => {
  const mesh = new T.Mesh(new T.BoxGeometry(), mat);
  inner.add(mesh);
  mesh.position.y = y;
  return mesh;
});
const fx = (id, kind, target, overrides = {}) => ({
  id,
  kind,
  target,
  axis: "x",
  amount: 25,
  duration: 2,
  trigger: "found",
  loops: 0,
  delay: 0,
  ...overrides,
});
const doc = {
  node: {
    effects: [
      fx("a", "move", 1, { delay: 1 }),
      fx("b", "fade", 2, { trigger: "tap", loops: 1 }),
      fx("c", "explode", 0, { trigger: "locked" }),
    ],
  },
};
const rig = motionRig(
  root,
  { scene },
  parts,
  new T.Vector3(),
  4,
  doc,
  new Set(parts),
);
const near = (x, y) => assert(Math.abs(x - y) < 1e-6, x + " != " + y);
const pos = (i = 0) => parts[i].getWorldPosition(new T.Vector3()).x;
rig.play("found");
rig.advance(1);
near(pos(), 2);
rig.advance(1);
near(pos(), 3);
rig.control("a", "pause");
rig.play("tap");
rig.advance(1);
near(pos(), 3);
near(parts[1].material.opacity, 0.5);
near(mat.opacity, 1);
rig.advance(1);
assert(!rig.running());
near(parts[1].material.opacity, 1);
rig.control("b", "stop");
assert.equal(parts[1].material, mat);
rig.control("a", "pause");
rig.advance(1);
near(pos(), 2);
rig.stop();
rig.play("locked");
rig.advance(1);
near(pos(), 3);
near(pos(1), -3);
rig.stop();
near(pos(), 2);
parts[0].position.y = -1.5;
rig.play("found");
rig.advance(2);
near(pos(), 4);
rig.stop();
near(pos(), 3);
doc.node.effects = [fx("d", "spin", 0, { amount: 90, loops: 2, axis: "z" })];
rig.play();
rig.advance(2);
near(pos(), 0);
rig.advance(2);
near(pos(), -3);
assert(!rig.running());
rig.stop();
near(pos(), 3);
console.log(
  "PASS nested transforms, shared material, delay, triggers, pause, stop, loops and source pose",
);
