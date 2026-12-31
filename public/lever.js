import { Vector3 as V, Quaternion as Q } from "./lib/three.js";
// Camera centre = IMU centre + R * arm. Keep the translation in metres.
// Three camera positions eliminate the unknown initial velocity. The raw
// IMU increments are integrated in the IMU origin before arm compensation.
const basis = [new V(1, 0, 0), new V(0, 1, 0), new V(0, 0, 1)];
const median = (a) => a.sort((a, b) => a - b)[a.length >> 1];
export class Lever {
  arm = new V();
  rows = [];
  accepted = 0;
  reset() {
    this.prev = this.block = null;
  }
  push(p, q, time, edge) {
    if (!edge?.linear || !this.block || time - this.block.time > 350) {
      this.reset();
      this.block = { p, q, time, v: new V(), dp: new V(), last: q };
      return;
    }
    const b = this.block;
    b.dp
      .addScaledVector(b.v, edge.dt)
      .add(new V().fromArray(edge.p).applyQuaternion(b.last));
    b.v.add(new V().fromArray(edge.v).applyQuaternion(b.last));
    b.last = q;
    const dt = (time - b.time) / 1000;
    if (dt < 0.125) return;
    const seg = { dp: p.clone().sub(b.p), imu: b.dp, v: b.v, q: b.q, dt };
    const prev = this.prev;
    this.prev = seg;
    this.block = { p, q, time, v: new V(), dp: new V(), last: q };
    if (!prev) return;
    const r = dt / prev.dt;
    const y = seg.dp
      .clone()
      .addScaledVector(prev.dp, -r)
      .sub(seg.imu)
      .addScaledVector(prev.imu, r)
      .addScaledVector(prev.v, -dt);
    const A = basis.map((e) =>
      e
        .clone()
        .applyQuaternion(q)
        .addScaledVector(e.clone().applyQuaternion(b.q), -1 - r)
        .addScaledVector(e.clone().applyQuaternion(prev.q), r),
    );
    const power = A.reduce((s, v) => s + v.lengthSq(), 0);
    if (power < 0.009 || power > 1.5 || y.length() > 0.11) return;
    this.rows.push({ A, y });
    if (this.rows.length > 90) this.rows.shift();
    if (this.rows.length >= 22 && ++this.attempt % 4 === 0) this.fit();
  }
  attempt = 0;
  fit() {
    const train = this.rows.filter((_, i) => i % 4 !== 0),
      test = this.rows.filter((_, i) => i % 4 === 0);
    const loss = ({ A, y }, x) =>
      A.reduce(
        (s, a, i) => s.addScaledVector(a, x.getComponent(i)),
        y.clone().negate(),
      ).length();
    let x = this.arm.clone();
    for (let it = 0; it < 4; it++) {
      const H = Array.from({ length: 3 }, () => [0, 0, 0, 0]);
      for (const row of train) {
        const w = Math.min(1, 0.004 / Math.max(1e-8, loss(row, x)));
        row.A.forEach((a, i) => {
          row.A.forEach((b, j) => (H[i][j] += w * a.dot(b)));
          H[i][3] += w * a.dot(row.y);
        });
      }
      for (let i = 0; i < 3; i++) {
        const pivot = H[i][i];
        if (pivot < 0.025) return;
        for (let j = i; j < 4; j++) H[i][j] /= pivot;
        for (let k = 0; k < 3; k++)
          if (k !== i) {
            const c = H[k][i];
            for (let j = i; j < 4; j++) H[k][j] -= c * H[i][j];
          }
      }
      x.set(...H.map((row) => row[3]));
    }
    const err = (x) => median(test.map((r) => loss(r, x)));
    if (x.length() > 0.16 || err(x) > 0.007 || err(x) >= 0.85 * err(this.arm))
      return;
    this.arm.lerp(x, this.accepted ? 0.35 : 0.65);
    this.accepted++;
  }
  correct(edge) {
    if (!edge?.linear || !edge.startRate || !this.accepted) return edge;
    const q = new Q().fromArray(edge.q);
    const u = new V().fromArray(edge.startRate).cross(this.arm);
    const v = new V()
      .fromArray(edge.endRate)
      .cross(this.arm)
      .applyQuaternion(q);
    return {
      ...edge,
      p: new V()
        .fromArray(edge.p)
        .add(this.arm.clone().applyQuaternion(q))
        .sub(this.arm)
        .addScaledVector(u, -edge.dt)
        .toArray(),
      v: new V().fromArray(edge.v).add(v).sub(u).toArray(),
    };
  }
}
