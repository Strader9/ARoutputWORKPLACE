import {
  InstancedMesh,
  DynamicDrawUsage,
  Mesh,
  Matrix4,
  PropertyBinding,
} from "./lib/three.js";
import { mergeGeometries } from "./lib/BufferGeometryUtils.js";
// Bake only opaque, rigid leaves that do not inherit any animated transform.
export function batch(model, keep = new Set()) {
  const root = model.scene,
    animated = new Set(),
    groups = new Map();
  for (const clip of model.animations)
    for (const track of clip.tracks) {
      const name = PropertyBinding.parseTrackName(track.name).nodeName;
      const node = PropertyBinding.findNode(root, name);
      if (!node) return;
      animated.add(node);
    }
  root.updateMatrixWorld(true);
  const parents = new Map();
  root.traverse((o) => {
    if (
      !o.isMesh ||
      keep.has(o) ||
      o.isSkinnedMesh ||
      o.isInstancedMesh ||
      o.children.length ||
      o.morphTargetInfluences ||
      Array.isArray(o.material) ||
      o.material.transparent
    )
      return;
    if (animated.has(o)) return;
    let parent = root;
    for (let a = o; a; a = a.parent) {
      if (!a.visible) return;
      if (animated.has(a)) {
        parent = a;
        break;
      }
    }
    parents.set(o, parent);
    const g = o.geometry;
    if (o.matrixWorld.determinant() < 0 || g.groups.length) return;
    const key = [
      parent.uuid,
      o.material.uuid,
      !!g.index,
      ...Object.entries(g.attributes).map(([k, v]) => [
        k,
        v.itemSize,
        v.normalized,
        v.array.constructor.name,
      ]),
    ].join("/");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });
  for (const objects of groups.values()) {
    if (objects.length < 3) continue;
    const parent = parents.get(objects[0]),
      inverse = parent.matrixWorld.clone().invert();
    const copies = objects.map((o) =>
      o.geometry
        .clone()
        .applyMatrix4(new Matrix4().multiplyMatrices(inverse, o.matrixWorld)),
    );
    const geom = mergeGeometries(copies);
    copies.forEach((g) => g.dispose());
    if (!geom) continue;
    parent.add(new Mesh(geom, objects[0].material));
    objects.forEach((o) => o.removeFromParent());
  }

  // Keep the original nodes as animation targets. Only siblings with the
  // same geometry and material can use their local matrices directly.
  const sets = new Map();
  root.traverseVisible((o) => {
    if (
      !o.isMesh ||
      keep.has(o) ||
      !animated.has(o) ||
      o.children.length ||
      o.isSkinnedMesh ||
      o.isInstancedMesh ||
      o.morphTargetInfluences ||
      Array.isArray(o.material) ||
      o.material.transparent ||
      o.matrix.determinant() < 0
    )
      return;
    const key = [o.parent.uuid, o.geometry.uuid, o.material.uuid].join("/");
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(o);
  });
  for (const nodes of sets.values()) {
    if (nodes.length < 8) continue;
    const first = nodes[0],
      mesh = new InstancedMesh(first.geometry, first.material, nodes.length);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    // Added last: mixer and local matrices have already updated when visited.
    mesh.updateMatrixWorld = function (force) {
      let fallback = false;
      for (let i = 0; i < nodes.length; i++) {
        const m = nodes[i].matrix;
        if (m.determinant() < 0) {
          fallback = true;
          break;
        }
        this.setMatrixAt(i, m);
      }
      if (this.visible === fallback) {
        this.visible = !fallback;
        for (const node of nodes) node.visible = fallback;
      }
      this.instanceMatrix.needsUpdate = true;
      InstancedMesh.prototype.updateMatrixWorld.call(this, force);
    };
    nodes.forEach((node, i) => {
      node.visible = false;
      mesh.setMatrixAt(i, node.matrix);
    });
    first.parent.add(mesh);
  }
  // Rigid GLTF nodes inherit their parents' motion without recomposing TRS.
  root.traverse((o) => {
    if (o !== root && !animated.has(o) && !o.isBone) o.matrixAutoUpdate = false;
  });
}
