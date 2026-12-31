import { Matrix4 as M, Vector3 as V, Quaternion as Q } from "./lib/three.js";
import { Normal } from "./vio-window.js?v=95";

const position = (m) => new V().setFromMatrixPosition(m);
const angle = (m) => new Q().setFromRotationMatrix(m).normalize();
const zero = new Q();
// Optimize small world-frame corrections on all resident keyframes.
// The first keyframe is the gauge, the print never supplies a loop edge.
export function distribute(maps, i, j, delta, history = []) {
  const n = maps.length - 1;
  if (n < 2 || i === j || i < 0 || j < 0 || i > n || j > n) return null;
  const q = angle(delta),
    t = position(delta);
  if (!(t.length() < 0.24 && q.angleTo(zero) < 0.065)) return null;
  const eq = new Normal(n);
  for (let k = 1; k <= n; k++) {
    if (k === 1) eq.row([0], [1], 0, 1);
    else eq.row([k - 2, k - 1], [-1, 1], 0, 1);
  }
  // Preserve previously accepted relative constraints after each rebase.
  // Already-corrected closures have zero innovation in this tangent space.
  for (const [a, b] of history) {
    const l = maps.indexOf(a),
      r = maps.indexOf(b);
    if (
      l < 0 ||
      r < 0 ||
      l === r ||
      (l === i && r === j) ||
      (l === j && r === i)
    )
      continue;
    if (!l || !r) eq.row([Math.max(l, r) - 1], [1], 0, 0.42);
    else eq.row([l - 1, r - 1], [-1, 1], 0, 0.42);
  }
  if (i === 0) eq.row([j - 1], [1], 1, 0.28);
  else if (j === 0) eq.row([i - 1], [1], -1, 0.28);
  else eq.row([i - 1, j - 1], [-1, 1], 1, 0.28);
  const weights = eq.solve();
  if (!weights) return null;
  const changes = [new M()];
  for (let k = 1; k <= n; k++) {
    const s = weights[k - 1],
      r = zero.clone().slerp(q, s),
      change = new M()
        .makeRotationFromQuaternion(r)
        .setPosition(t.clone().multiplyScalar(s));
    changes.push(change);
  }
  for (let k = 1; k <= n; k++) {
    const map = maps[k],
      change = changes[k],
      inv = change.clone().invert();
    map.first.multiply(inv);
    map.last = map.last.clone().multiply(inv);
    for (const [id, p] of map.cloud)
      map.cloud.set(id, p.clone().applyMatrix4(change));
  }
  return changes;
}
export class LoopGraph {
  links = [];
  count = 0;
  tick = 0;
  cooldown = 0;
  seen = new WeakMap();
  pending = null;
  check(table, space, ref, result, canvas, price) {
    const now = ++this.tick,
      views = [table, ...table.views];
    const age = now - (this.seen.get(ref) ?? now);
    this.seen.set(ref, now);
    if (
      views.length < 3 ||
      price > 21 ||
      result.rms > 1 ||
      result.landmarks.length < 32 ||
      now < this.cooldown
    )
      return;
    if (this.pending && now - this.pending.at > 10) this.pending = null;
    if (!this.pending && age < 14 && now % 28 !== 0) return;
    const i = views.indexOf(ref);
    const candidates = views
      .map((v, k) => {
        if (Math.abs(k - i) < 2 || !this.seen.has(v)) return null;
        const relative = result.pose
          .clone()
          .multiply((v.map || space).first.clone().invert());
        const score =
          position(relative).length() + angle(relative).angleTo(zero) * 2;
        return score < 1.25 ? { v, score } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.score - b.score);
    const other = this.pending?.a === ref ? this.pending.b : candidates[0]?.v;
    const j = views.indexOf(other);
    if (j < 0 || i === j) return;
    const map = other.map || space,
      old = map.last,
      gyro = map.gyro;
    const start = performance.now();
    let alt;
    try {
      map.gyro = null;
      alt = other.match(canvas, null, map, result.pose, null, false, true);
    } finally {
      map.last = old;
      map.gyro = gyro;
      this.cooldown = now + (performance.now() - start > 15 ? 5 : 2);
    }
    if (!alt || alt.rms > 1 || alt.landmarks.length < 32) return;
    const zones = new Set(
      alt.landmarks.map(([x, y]) => Number(x > 240) + 2 * Number(y > 320)),
    );
    if (zones.size < 3) return;
    // If both views see the same camera, C_j = C_i * T_i^-1 * T_j.
    const delta = result.pose.clone().invert().multiply(alt.pose);
    const t = position(delta),
      q = angle(delta);
    if (
      t.length() > 0.22 ||
      q.angleTo(zero) > 0.055 ||
      (t.length() < 0.004 && q.angleTo(zero) < 0.0015)
    )
      return;
    const p = this.pending;
    if (
      !p ||
      p.a !== ref ||
      p.b !== other ||
      t.distanceTo(p.t) > 0.025 ||
      q.angleTo(p.q) > 0.012
    ) {
      this.pending = { a: ref, b: other, t, q, at: now };
      return;
    }
    this.pending = null;
    const mean = new M()
      .makeRotationFromQuaternion(q.slerp(p.q, 0.5))
      .setPosition(t.lerp(p.t, 0.5));
    const maps = views.map((k) => k.map || space);
    this.links = this.links.filter(
      ([a, b]) =>
        maps.includes(a) &&
        maps.includes(b) &&
        !(a === maps[i] && b === maps[j]) &&
        !(a === maps[j] && b === maps[i]),
    );
    const changes = distribute(maps, i, j, mean, this.links);
    if (!changes) return;
    table.atlas?.rebase(maps, changes);
    this.links.push([maps[i], maps[j]]);
    for (const view of table.views) view.pending.clear();
    result.pose.multiply(changes[i].clone().invert());
    result.landmarks = result.landmarks.map(([x, y, v]) => [
      x,
      y,
      v.clone().applyMatrix4(changes[i]),
    ]);
    result.loop = true;
    this.count++;
  }
}
