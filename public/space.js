import { Vector3 as V, Matrix4, Quaternion } from "./lib/three.js";
// Local coordinates in print widths, GL camera looking down -Z.
// No height is assigned to a feature until two camera rays have parallax.
const centre = (m) => new V().setFromMatrixPosition(m.clone().invert());
const ray = (inv, u, v) =>
  new V((u - 240) / F, (320 - v) / F, -1).transformDirection(inv);
export const F = 320 / Math.tan(Math.PI / 8);
export function project(p, m) {
  const a = p.clone().applyMatrix4(m);
  if (a.z >= -0.05) return null;
  return [240 - (F * a.x) / a.z, 320 + (F * a.y) / a.z];
}
const error = (r, m) => {
  const p = project(r.p, m);
  return p ? Math.hypot(p[0] - r.u, p[1] - r.v) : Infinity;
};
export function triangulate(first, second, pairs) {
  const ca = centre(first),
    cb = centre(second),
    d = cb.clone().sub(ca);
  if (d.length() < 0.065) return [];
  const a = first.clone().invert(),
    b = second.clone().invert(),
    result = [];
  for (const [x, y, u, v, id] of pairs) {
    const r = ray(a, x, y),
      s = ray(b, u, v),
      c = r.dot(s),
      den = 1 - c * c;
    if (den < 0.0004) continue;
    const t = (d.dot(r) - c * d.dot(s)) / den,
      h = c * t - d.dot(s);
    if (t < 0.2 || h < 0.2 || t > 20 || h > 20) continue;
    const p = r
      .multiplyScalar(t)
      .add(ca)
      .lerp(s.multiplyScalar(h).add(cb), 0.5);
    if (
      error({ p, u: x, v: y }, first) > 1.8 ||
      error({ p, u, v }, second) > 1.8
    )
      continue;
    result.push({ p, id, u, v, x, y, t });
  }
  return result;
}
// Iteratively reweighted reprojection fit on SE(3). Outliers (e.g. fingers)
// are downweighted before the final hard inlier pass.
function step(rows, m, cut, gyro) {
  const A = Array.from({ length: 6 }, () => new Float64Array(7));
  let n = 0;
  for (const { p, u, v } of rows) {
    const a = p.clone().applyMatrix4(m),
      z = -a.z;
    if (z < 0.1) continue;
    const x = a.x / z,
      y = a.y / z,
      dx = u - 240 - F * x,
      dy = 320 - v - F * y;
    const e = Math.hypot(dx, dy);
    if (e > cut) continue;
    const wt = Math.min(1, 3 / Math.max(e, 0.001));
    n++;
    const J = [
      [1 / z, 0, x / z, x * y, -1 - x * x, -y, dx / F],
      [0, 1 / z, y / z, 1 + y * y, -x * y, x, dy / F],
    ];
    for (const j of J)
      for (let r = 0; r < 6; r++)
        for (let k = 0; k < 7; k++) A[r][k] += j[r] * j[k] * wt;
  }
  if (n < 12) return false;
  // Left-multiplicative SO(3) residual, same camera frame as the pixel
  // Jacobian. Solve translation and rotation together, never rotate a
  // finished visual estimate while leaving its camera centre inconsistent.
  if (gyro) {
    const dq = gyro.q
      .clone()
      .multiply(new Quaternion().setFromRotationMatrix(m).normalize().invert());
    const sign = dq.w < 0 ? -1 : 1;
    const weight = Math.min(n * 0.02, (1 / (F * gyro.sigma)) ** 2);
    for (const [i, x] of [dq.x, dq.y, dq.z].entries()) {
      A[i + 3][i + 3] += weight;
      A[i + 3][6] += weight * 2 * sign * x;
    }
  }
  for (let i = 0; i < 6; i++) {
    const pivot = A[i][i];
    if (!(pivot > 1e-7)) return false;
    for (let j = i; j < 7; j++) A[i][j] /= pivot;
    for (let r = 0; r < 6; r++)
      if (r !== i) {
        const k = A[r][i];
        for (let j = i; j < 7; j++) A[r][j] -= k * A[i][j];
      }
  }
  const d = A.map((r) => r[6]),
    axis = new V(...d.slice(3)),
    angle = axis.length();
  if (angle > 0.28 || Math.hypot(...d.slice(0, 3)) > 0.65) return false;
  const q = new Quaternion();
  if (angle > 0) q.setFromAxisAngle(axis.normalize(), angle);
  m.premultiply(
    new Matrix4().makeRotationFromQuaternion(q).setPosition(...d.slice(0, 3)),
  );
  return true;
}
export function pnp(rows, prior, gyro) {
  if (rows.length < 16) return null;
  const pose = prior.clone();
  for (const cut of [120, 80, 45, 20, 10, 5, 4])
    if (!step(rows, pose, cut)) return null;
  const good = rows.filter((r) => error(r, pose) < 3);
  if (good.length < 16 || good.length < rows.length * 0.57) return null;
  // Refit only consistent map points. Loose initial cuts allow recovery
  // during fast motion but otherwise bias the pose toward moving occluders.
  if (good.length < rows.length && !step(good, pose, 3.5)) return null;
  const zones = new Set(
    good.map((r) => Number(r.u > 240) + 2 * Number(r.v > 320)),
  );
  if (zones.size < 3) {
    // A hand may cover one side of the image. Accept a broad, precise
    // half-frame fit, never a compact cluster or a large unverified jump.
    const us = good.map((r) => r.u),
      vs = good.map((r) => r.v);
    if (
      zones.size !== 2 ||
      good.length < 24 ||
      Math.max(...us) - Math.min(...us) < 120 ||
      Math.max(...vs) - Math.min(...vs) < 150 ||
      good.reduce((sum, r) => sum + error(r, pose) ** 2, 0) >
        good.length * 1.44 ||
      centre(prior).distanceTo(centre(pose)) > 0.14 ||
      new Quaternion()
        .setFromRotationMatrix(prior)
        .angleTo(new Quaternion().setFromRotationMatrix(pose)) > 0.09
    )
      return null;
  }
  // Out-of-sync or stale phone sensors must not drag a good map.
  let fused = false;
  if (
    gyro &&
    gyro.sigma > 0 &&
    gyro.q.angleTo(new Quaternion().setFromRotationMatrix(pose).normalize()) <
      0.035
  ) {
    const candidate = pose.clone();
    const cost = (m) =>
      good.reduce((s, r) => s + error(r, m) ** 2, 0) / good.length;
    if (
      step(good, candidate, 3.5, gyro) &&
      cost(candidate) <= cost(pose) + 0.09
    ) {
      pose.copy(candidate);
      fused = true;
    }
  }
  return {
    fused,
    pose,
    points: good.map((r) => [r.u, r.v]),
    rms: Math.sqrt(
      good.reduce((s, r) => s + error(r, pose) ** 2, 0) / good.length,
    ),
  };
}
// For any single plane inverse depth is affine in pixel coordinates.
// Test the middle of the residual distribution to resist stray matches.
export function varied(rows, first) {
  const data = rows.map(({ x, y, p }) => [
    (x - 240) / F,
    (y - 320) / F,
    1,
    -1 / p.clone().applyMatrix4(first).z,
  ]);
  const A = [0, 1, 2].map((i) =>
    [0, 1, 2, 3].map((j) => data.reduce((s, r) => s + r[i] * r[j], 0)),
  );
  for (let i = 0; i < 3; i++) {
    const d = A[i][i];
    if (d < 1e-7) return false;
    for (let j = i; j < 4; j++) A[i][j] /= d;
    for (let k = 0; k < 3; k++)
      if (k !== i) {
        const q = A[k][i];
        for (let j = i; j < 4; j++) A[k][j] -= q * A[i][j];
      }
  }
  const residual = data
    .map(([x, y, o, z]) =>
      Math.abs(1 - (A[0][3] * x + A[1][3] * y + A[2][3]) / z),
    )
    .sort((a, b) => a - b);
  return residual[Math.floor(data.length * 0.65)] > 0.055;
}
export class Space {
  constructor(first) {
    this.first = first.clone();
    this.last = first.clone();
    this.cloud = new Map();
    this.frames = 0;
  }
  get ready() {
    return this.cloud.size >= 24 && this.frames >= 2;
  }
  // If the print was removed immediately, use its original support plane
  // as a metric seed only. Fit the dominant translation after removing the
  // measured turn. Never submit assumed plane points to the final map.
  learnWithoutPrint(pairs) {
    if (!this.turn || pairs.length < 48 || this.ready) return;
    const inv = this.first.clone().invert(),
      o = centre(this.first);
    const rows = [];
    for (const [x, y, u, v] of pairs) {
      const d = ray(inv, x, y);
      if (Math.abs(d.z) < 0.28) continue;
      const t = -o.z / d.z;
      if (!(t > 0.25 && t < 15)) continue;
      const p = d.multiplyScalar(t).add(o);
      // Distant walls commonly dominate the image corners. Only use the
      // immediate margins of the print to seed scale, retaining all other
      // observations for the independent triangulation below.
      if (
        this.aspect &&
        Math.hypot(
          Math.max(0, Math.abs(p.x) - 0.5),
          Math.max(0, Math.abs(p.y) - this.aspect / 2),
        ) > 0.34
      )
        continue;
      p.applyMatrix4(this.first).applyQuaternion(this.turn);
      if (p.z > -0.2) continue;
      const a = (u - 240) / F,
        b = (320 - v) / F;
      rows.push({ a, b, X: -p.x - a * p.z, Y: -p.y - b * p.z, z: -p.z });
    }
    if (rows.length < 32) return;
    const mid = (key) =>
      rows.map((r) => r[key]).sort((a, b) => a - b)[rows.length >> 1];
    const shift = new V(mid("X"), mid("Y"), 0);
    const residual = (r) =>
      (F *
        Math.hypot(
          shift.x + r.a * shift.z - r.X,
          shift.y + r.b * shift.z - r.Y,
        )) /
      r.z;
    for (const cutoff of [7, 4, 2.5, 2]) {
      let a = 0,
        b = 0,
        c = 0,
        x = 0,
        y = 0,
        z = 0,
        n = 0;
      for (const r of rows) {
        if (residual(r) > cutoff) continue;
        n++;
        a += r.a;
        b += r.b;
        c += r.a * r.a + r.b * r.b;
        x += r.X;
        y += r.Y;
        z += r.a * r.X + r.b * r.Y;
      }
      if (n < Math.max(24, 0.42 * rows.length)) return;
      const det = c - (a * a + b * b) / n;
      if (det < n * 0.03) return;
      shift.z = (z - (a * x + b * y) / n) / det;
      shift.x = (x - a * shift.z) / n;
      shift.y = (y - b * shift.z) / n;
    }
    if (shift.length() > 0.8 || Math.hypot(shift.x, shift.y) < 0.07) return;
    const pose = new Matrix4()
      .makeRotationFromQuaternion(this.turn)
      .setPosition(shift)
      .multiply(this.first);
    this.learn(pose, pairs);
    if (this.ready) this.estimatedScale = true;
  }
  learn(pose, pairs) {
    if (this.ready || !pose) return;
    // A sliding print can supply false parallax. Compare the observed
    // background to pure camera rotation before accepting its baseline.
    const R = pose
      .clone()
      .multiply(this.first.clone().invert())
      .setPosition(0, 0, 0);
    let supported = 0;
    for (const [x, y, u, v] of pairs) {
      const q = project(new V((x - 240) / F, (320 - y) / F, -1), R);
      if (q && Math.hypot(u - q[0], v - q[1]) > 6) supported++;
    }
    if (supported < Math.max(24, pairs.length * 0.35)) return;
    const points = triangulate(this.first, pose, pairs);
    if (
      points.length < 26 ||
      points.filter((p) => Math.hypot(p.u - p.x, p.v - p.y) > 7).length < 20
    )
      return;
    const depths = points.map((r) => r.t).sort((a, b) => a - b);
    // Require nontrivial depth distribution instead of relabelling flat tracks.
    if (
      depths[Math.floor(depths.length * 0.85)] /
        depths[Math.floor(depths.length * 0.15)] <
      1.13
    )
      return;
    if (!this.candidates) {
      this.candidates = new Map(points.map((r) => [r.id, r]));
      this.frames = 1;
      return;
    }
    const agreed = points.filter((r) => {
      const a = this.candidates.get(r.id);
      return (
        a &&
        Math.abs(a.t - r.t) < 0.12 * a.t &&
        error({ ...r, p: a.p }, pose) < 3
      );
    });
    if (
      agreed.length < 24 ||
      !varied(agreed, this.first) ||
      !pnp(agreed, pose)
    ) {
      this.candidates = new Map(points.map((r) => [r.id, r]));
      return;
    }
    for (const r of agreed)
      this.cloud.set(r.id, r.p.lerp(this.candidates.get(r.id).p, 0.5));
    this.frames++;
    this.last = pose.clone();
  }
  solve(pairs, prior) {
    if (!this.ready) return null;
    const rows = [];
    for (const [x, y, u, v, id] of pairs) {
      const p = this.cloud.get(id);
      if (p) rows.push({ u, v, p });
    }
    const r = pnp(rows, prior || this.last, this.gyro);
    if (r) this.last = r.pose;
    return r;
  }
}
