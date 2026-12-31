import * as T from "./lib/three.js";
const axes = ["x", "y", "z"];
const repeat = (t) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
const identity = new T.Matrix4();
export function motionRig(object, model, parts, center, width, doc, keep) {
  const active = new Map(),
    holders = new Map(),
    materials = new Map();
  const ids = new Map(parts.map((n, i) => [n, i + 1]));
  object.updateMatrixWorld(true);
  const names = parts.map((n, i) => ({
    id: i + 1,
    name: i + 1 + "  " + (n.name || n.parent?.name || "部件").slice(0, 64),
  }));
  // Resolve pivot points before any animation changes the source pose.
  const rest = new Map();
  for (const [i, node] of parts.entries()) {
    if (!node.parent || !keep.has(node)) continue;
    const box = new T.Box3().setFromObject(node);
    const origin = box.isEmpty()
      ? new T.Vector3().setFromMatrixPosition(node.matrixWorld)
      : box.getCenter(new T.Vector3());
    rest.set(i + 1, { node, origin, parent: node.parent.matrixWorld.clone() });
  }
  rest.set(0, { node: model.scene, origin: center, parent: identity });
  function holder(id) {
    if (holders.has(id)) return holders.get(id);
    const info = rest.get(id);
    if (!info) return;
    const { node, parent, origin } = info;
    const g = new T.Group();
    g.matrixAutoUpdate = false;
    node.parent.add(g);
    g.add(node);
    const h = {
      g,
      origin,
      position: new T.Vector3(),
      rotation: new T.Quaternion(),
      scale: new T.Vector3(),
      parent,
      inv: parent.clone().invert(),
      shift: new T.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z),
    };
    holders.set(id, h);
    reset(h);
    return h;
  }
  function reset(h) {
    h.position.copy(h.origin);
    h.rotation.identity();
    h.scale.setScalar(1);
  }
  function fade(target, amount) {
    const node = rest.get(target)?.node;
    if (!node) return;
    node.traverse((n) => {
      if (!n.isMesh) return;
      if (!materials.has(n)) {
        const old = n.material,
          mats = [old].flat().map((m) => m.clone());
        materials.set(n, { old, mats, used: true });
        n.material = Array.isArray(old) ? mats : mats[0];
      }
      const state = materials.get(n);
      state.used = true;
      for (const m of state.mats) {
        m.opacity *= amount;
        if (m.opacity < 1) {
          m.transparent = true;
          m.depthWrite = false;
        }
      }
    });
  }
  const axis = new T.Vector3(),
    q = new T.Quaternion(),
    offset = new T.Vector3();
  function apply(e, t) {
    const a = e.amount,
      m = (width * a) / 100,
      phase = t * 2 * Math.PI,
      wave = Math.sin(phase),
      k = repeat(t);
    if (e.kind === "fade") {
      fade(e.target, t);
      return;
    }
    if (e.kind === "explode") {
      for (const [id, info] of rest)
        if (id) {
          const h = holder(id);
          offset.copy(info.origin).sub(center);
          if (offset.lengthSq() < 1e-12)
            offset.set(Math.cos(id * 2.4), Math.sin(id * 2.4), 0);
          h.position.addScaledVector(offset.normalize(), m * k);
        }
      return;
    }
    const h = holder(e.target);
    if (!h) return;
    const i = axes.indexOf(e.axis),
      key = e.axis;
    axis.setScalar(0);
    axis[key] = 1;
    switch (e.kind) {
      case "spin":
      case "swing":
        h.rotation.multiply(
          q.setFromAxisAngle(
            axis,
            T.MathUtils.degToRad(a * (e.kind === "spin" ? t : wave)),
          ),
        );
        break;
      case "float":
        h.position[key] += wave * m;
        break;
      case "move":
        h.position[key] += m * k;
        break;
      case "pulse":
        h.scale.multiplyScalar(1 + a * 0.01 * k);
        break;
      case "pop":
        h.scale.multiplyScalar(
          Math.max(
            0.001,
            1 + (1 + a * 0.01) * (t - 1) ** 3 + a * 0.01 * (t - 1) ** 2,
          ),
        );
        break;
      case "orbit":
        h.position[axes[(i + 1) % 3]] += m * Math.cos(phase);
        h.position[axes[(i + 2) % 3]] += m * Math.sin(phase);
        break;
      case "path": {
        const pts = e.points,
          f = (1 - Math.abs(2 * t - 1)) * (pts.length - 1),
          j = Math.min(pts.length - 2, Math.floor(f));
        for (let b = 0; b < 2; b++)
          h.position[axes[b]] +=
            m * T.MathUtils.lerp(pts[j][b], pts[j + 1][b], f - j);
        break;
      }
    }
  }
  function paint() {
    for (const h of holders.values()) reset(h);
    for (const entry of materials.values()) {
      const { old, mats } = entry;
      entry.used = false;
      mats.forEach((m, i) => {
        m.userData.wasTransparent79 = m.transparent;
        const src = Array.isArray(old) ? old[i] : old;
        m.opacity = src.opacity;
        m.transparent = src.transparent;
        m.depthWrite = src.depthWrite;
      });
    }
    for (const state of active.values()) {
      const { e, elapsed } = state,
        u = Math.max(0, elapsed - e.delay) / e.duration;
      const done = e.loops > 0 && u >= e.loops;
      state.done = done;
      if (elapsed < e.delay && !["fade", "pop"].includes(e.kind)) continue;
      apply(e, e.kind === "spin" ? (done ? e.loops : u) : done ? 1 : u % 1);
    }
    for (const [n, { old, mats, used }] of materials) {
      if (!used) {
        n.material = old;
        for (const m of mats) m.dispose();
        materials.delete(n);
      } else {
        for (const m of mats)
          if (m.userData.wasTransparent79 !== m.transparent)
            m.needsUpdate = true;
      }
    }
    for (const h of holders.values()) {
      h.g.matrix
        .compose(h.position, h.rotation, h.scale)
        .multiply(h.shift)
        .premultiply(h.inv)
        .multiply(h.parent);
      h.g.matrixWorldNeedsUpdate = true;
    }
  }
  function start(e) {
    active.set(e.id, { e, elapsed: 0, paused: false, done: false });
  }
  function play(event) {
    for (const e of doc.node.effects || [])
      if (!event || event === e.trigger) start(e);
    if (active.size) paint();
  }
  function stop() {
    active.clear();
    paint();
  }
  function control(id, op) {
    const e = doc.node.effects?.find((e) => e.id === id);
    if (!e) return;
    let state = active.get(id);
    if (op === "restart" || (!state && op === "pause")) start(e);
    else if (op === "stop") active.delete(id);
    else if (state && op === "pause") {
      if (state.done) start(e);
      else state.paused = !state.paused;
    }
    paint();
    return active.get(id)?.paused;
  }
  function advance(dt) {
    let changed = false;
    for (const state of active.values())
      if (!state.paused && !state.done) {
        state.elapsed += dt;
        changed = true;
      }
    if (changed) paint();
  }
  return {
    names,
    ids,
    advance,
    control,
    stop,
    play,
    running: () => {
      for (const s of active.values()) if (!s.done && !s.paused) return true;
      return false;
    },
  };
}
