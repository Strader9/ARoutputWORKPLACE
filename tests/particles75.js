import fs from "node:fs";
import assert from "node:assert/strict";
import { GLTFLoader } from "../public/lib/GLTFLoader.js";
import { AnimationMixer, Matrix4 } from "../public/lib/three.js";
import { batch } from "../public/batch.js";
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 }); // Only transforms are compared in Node.
const buf = fs.readFileSync(fs.globSync("dist/p61/**/291*.glb")[0]);
const m = await new GLTFLoader().parseAsync(
  buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  "",
);
batch(m);
const mixer = new AnimationMixer(m.scene),
  groups = [];
m.scene.traverse((o) => {
  if (o.isInstancedMesh) groups.push(o);
});
assert.equal(groups.length, 2);
const mat = new Matrix4();
for (const clip of m.animations) {
  mixer.stopAllAction();
  mixer.clipAction(clip).play();
  let moving = 0;
  for (let step = 0; step < 6; step++) {
    mixer.update(clip.duration / 7);
    m.scene.updateMatrixWorld(true);
    for (const g of groups) {
      const nodes = g.parent.children.filter(
        (n) =>
          !n.visible && n.geometry === g.geometry && n.material === g.material,
      );
      assert.equal(nodes.length, g.count);
      nodes.forEach((n, i) => {
        g.getMatrixAt(i, mat);
        assert.deepEqual(mat.elements, n.matrix.elements.map(Math.fround));
        if (n.last && !n.last.equals(mat)) moving++;
        n.last = mat.clone();
      });
    }
  }
  assert(moving > 0);
  console.log(clip.name, "verified", moving, "changes");
}
