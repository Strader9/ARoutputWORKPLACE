import { Quaternion as Q, Vector3 as V, Matrix4 as M } from "./lib/three.js";
import { integrate } from "./motion.js?v=95";
import { Lever } from "./lever.js?v=95";
import { F, project } from "./space.js?v=94";
const pos = (m) => new V().setFromMatrixPosition(m),
  rot = (m) => new Q().setFromRotationMatrix(m).normalize();
const exp = (v) => {
  const a = v.length();
  return a < 1e-10
    ? new Q()
    : new Q().setFromAxisAngle(v.clone().divideScalar(a), a);
};
const log = (q) => {
  const s = q.w < 0 ? -1 : 1;
  return new V(q.x, q.y, q.z).multiplyScalar(2 * s);
};
const basis = [new V(1, 0, 0), new V(0, 1, 0), new V(0, 0, 1)];
const skew = (v) => [
  [0, -v.z, v.y],
  [v.z, 0, -v.x],
  [-v.y, v.x, 0],
];
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];

// Small positive-definite systems. Sparse row insertion keeps visual
// factors local to one state; the two bias blocks are eliminated last.
export class Normal {
  constructor(n) {
    this.n = n;
    this.A = new Float64Array(n * n);
    this.b = new Float64Array(n);
  }
  row(indices, j, rhs, sigma) {
    const { A, b, n } = this,
      w = 1 / (sigma * sigma);
    for (let i = 0; i < indices.length; i++) {
      const a = indices[i],
        k = j[i] * w;
      b[a] += k * rhs;
      for (let t = 0; t < indices.length; t++)
        A[a * n + indices[t]] += k * j[t];
    }
  }
  solve() {
    const { A, b, n } = this;
    for (let i = 0; i < n; i++) {
      const d = A[i * n + i] + 1e-8;
      if (!(d > 0)) return null;
      for (let a = i + 1; a < n; a++) {
        const v = A[a * n + i] / d;
        if (!v) continue;
        for (let k = i + 1; k < n; k++) A[a * n + k] -= v * A[i * n + k];
        b[a] -= v * b[i];
      }
      A[i * n + i] = d;
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let k = i + 1; k < n; k++) b[i] -= A[i * n + k] * b[k];
      b[i] /= A[i * n + i];
    }
    return b.every(Number.isFinite) ? b : null;
  }
}

// Align angular motion in exposure time and camera coordinates. Restrict
// the search to small boresight errors after the screen rotation transform.
export class Alignment {
  constructor() {
    this.offset = 0;
    this.axis = new Q();
    this.history = [];
    this.count = 0;
  }
  push(visual, alternatives) {
    if (
      visual.length() < 0.012 ||
      visual.length() > 0.28 ||
      !alternatives.every(Boolean)
    )
      return false;
    this.history.push({ visual, alternatives });
    if (this.history.length > 30) this.history.shift();
    if (this.history.length < 15 || ++this.count % 5) return false;
    let best = Infinity,
      index = 0,
      axis;
    const data = this.history;
    for (let k = 0; k < alternatives.length; k++) {
      const eq = new Normal(3);
      for (let j = 0; j < 3; j++) eq.row([j], [1], 0, 0.075);
      for (const { visual, alternatives: a } of data) {
        const w = a[k],
          S = skew(w),
          d = w.clone().sub(visual);
        for (let j = 0; j < 3; j++)
          eq.row([0, 1, 2], S[j], d.getComponent(j), 0.004);
      }
      const fit = eq.solve();
      if (!fit) continue;
      const q = exp(new V(...fit).clampLength(0, 0.12));
      const err = median(
        data.map(({ visual, alternatives: a }) =>
          visual.distanceTo(a[k].clone().applyQuaternion(q)),
        ),
      );
      if (err < best) {
        best = err;
        index = k;
        axis = q;
      }
    }
    if (!axis || best > 0.009) return false;
    const baseline = median(
      data.map(({ visual, alternatives: a }) => visual.distanceTo(a[0])),
    );
    if (best > baseline * 0.83) return false;
    const multi = data.some(
      (a) => a.visual.clone().cross(data[0].visual).length() > 0.001,
    );
    if (multi) this.axis.slerp(axis, 0.25);
    const old = this.offset;
    this.offset += Math.max(-5, Math.min(5, -10 * index - this.offset));
    return old !== this.offset;
  }
}

function visualRows(eq, s, i, width, depths) {
  const inv = s.q.clone().invert(),
    axes = basis.map((b) => b.clone().applyQuaternion(inv));
  const indices = Array.from({ length: 6 }, (_, k) => 9 * i + k);
  for (const [u, v, p] of s.obs) {
    const a = p.clone().multiplyScalar(width).sub(s.p).applyQuaternion(inv),
      z = -a.z;
    if (z < 0.025) continue;
    const x = a.x / z,
      y = a.y / z,
      rx = u - 240 - F * x,
      ry = 320 - v - F * y;
    const sigma = Math.max(0.85, s.rms) * Math.max(1, Math.hypot(rx, ry) / 2);
    const dx = axes.map((b) => -(b.x + x * b.z) / z),
      dy = axes.map((b) => -(b.y + y * b.z) / z);
    const jx = [...dx, -x * y, 1 + x * x, y],
      jy = [...dy, -1 - y * y, x * y, -x];
    const depth = depths.get(p);
    if (depth) {
      const ray = depth.ray.clone().applyQuaternion(inv);
      jx.push((ray.x + x * ray.z) / z);
      jy.push((ray.y + y * ray.z) / z);
    }
    const cols = depth ? [...indices, depth.col] : indices;
    eq.row(cols, jx, rx / F, sigma / F);
    eq.row(cols, jy, ry / F, sigma / F);
  }
}
// Camera-to-world states: position (m), right rotation perturbation, velocity
// (m/s). Browser acceleration is gravity-removed. Do not subtract g twice.
function inertialRows(eq, a, b, i, B, bg, ba) {
  const d = b.edge,
    t = d.dt,
    inv = a.q.clone().invert(),
    j = i * 9;
  const turn = log(
    new Q().fromArray(d.q).invert().multiply(inv.clone().multiply(b.q)),
  ).addScaledVector(bg.clone().sub(d.bg), t);
  for (let k = 0; k < 3; k++)
    eq.row(
      [j + 3 + k, j + 12 + k, B + k],
      [-1, 1, t],
      -turn.getComponent(k),
      0.004 + 0.018 * t,
    );
  const R = basis.map((x) => x.clone().applyQuaternion(inv));
  const axes = [j, j + 1, j + 2],
    angle = [j + 3, j + 4, j + 5],
    v = [j + 6, j + 7, j + 8];
  for (const velocity of [false, true]) {
    const y = velocity
      ? b.v.clone().sub(a.v)
      : b.p.clone().sub(a.p).addScaledVector(a.v, -t);
    y.applyQuaternion(inv);
    const scale = velocity ? t : (t * t) / 2;
    const err = y
      .clone()
      .sub(new V().fromArray(velocity ? d.v : d.p))
      .addScaledVector(ba.clone().sub(d.ba), scale);
    const S = skew(y);
    for (let k = 0; k < 3; k++) {
      const row = R.map((b) => b.getComponent(k)),
        block = velocity ? v : axes;
      const indices = [
        ...block,
        ...block.map((x) => x + 9),
        ...angle,
        B + 3 + k,
      ];
      const vals = [...row.map((x) => -x), ...row, ...S[k], scale];
      if (!velocity) {
        indices.push(...v);
        vals.push(...row.map((x) => -x * t));
      }
      eq.row(
        indices,
        vals,
        -err.getComponent(k),
        velocity ? 0.016 + t * 0.28 : 0.00085 + t * t * 0.27,
      );
    }
  }
}

export class WindowVIO {
  lever = new Lever();
  constructor(wasm, width) {
    this.wasm = wasm;
    this.width = width;
    this.nodes = [];
    this.bg = new V();
    this.ba = new V();
    this.align = new Alignment();
    this.solves = 0;
    this.stationary = 0;
    this.ms = 0;
  }
  clear() {
    this.lever.reset();
    this.nodes = [];
    this.stationary = 0;
    this.depthCount = 0;
    this.ms = 0;
  }
  // Always integrate from the last optimized visual observation.
  bridge(samples, time, clock) {
    const s = this.nodes.at(-1);
    if (
      this.nodes.length < 5 ||
      !s.m ||
      s.clock !== clock ||
      time <= s.time ||
      time - s.time > 320 ||
      s.rms > 1.1
    )
      return null;
    const { axis, offset } = this.align;
    const d = this.lever.correct(
      integrate(this.wasm, samples, s.time + offset, time + offset, {
        axis,
        bg: this.bg,
        ba: this.ba,
        bridge: true,
      }),
    );
    if (!d?.linear) return null;
    const shift = new V().fromArray(d.p).applyQuaternion(s.q);
    if (shift.length() > 2.5 * d.dt * d.dt || s.v.length() > 1.4) return null;
    if (s.v.length() > 0.012) shift.addScaledVector(s.v, d.dt);
    if (
      shift.length() > 0.16 ||
      (!shift.lengthSq() && Math.hypot(...d.q.slice(0, 3)) < 0.0001)
    )
      return null;
    const q = s.q.clone().multiply(new Q().fromArray(d.q)).normalize();
    if (q.angleTo(s.q) > 0.75) return null;
    return new M()
      .makeRotationFromQuaternion(q)
      .setPosition(shift.add(s.p).divideScalar(this.width))
      .invert().elements;
  }
  delta(samples, start, end) {
    const { axis, offset } = this.align;
    const d = integrate(this.wasm, samples, start + offset, end + offset, {
      axis,
      bg: this.bg,
      ba: this.ba,
    });
    if (d) {
      d.bg = this.bg.clone();
      d.ba = this.ba.clone();
    }
    const corrected = this.lever.correct(d);
    if (corrected !== d) corrected.raw = d;
    return corrected;
  }
  observe(result, d, edge) {
    const { time, clock, samples } = d,
      { pose, rms, landmarks } = result;
    const old = this.nodes.at(-1);
    if (
      !old ||
      clock !== old.clock ||
      !edge?.linear ||
      time <= old.time ||
      time - old.time > 145 ||
      Math.abs(time - old.time - 1000 * edge.dt) > 1
    )
      this.clear();
    if (!landmarks || landmarks.length < 22 || rms > 1.5) {
      this.clear();
      return false;
    }
    const cam = pose.clone().invert(),
      p = pos(cam).multiplyScalar(this.width),
      q = rot(cam);
    const obs = [];
    for (let j = 0; j < Math.min(32, landmarks.length); j++)
      obs.push(
        landmarks[
          Math.floor((j * landmarks.length) / Math.min(32, landmarks.length))
        ],
      );
    const state = {
      p,
      q,
      rawP: p.clone(),
      rawQ: q.clone(),
      v: new V(),
      obs,
      rms,
      edge,
      time,
      clock,
    };
    if (this.nodes.length) {
      const dt = edge.dt,
        visual = log(old.rawQ.clone().invert().multiply(q));
      const distance = p.distanceTo(old.rawP);
      if (
        distance > 2.2 * dt + 0.015 ||
        visual.distanceTo(log(new Q().fromArray(edge.q))) > 0.08
      ) {
        this.clear();
      } else {
        if (visual.length() > 0.012 && samples.length > 3) {
          const alternatives = [0, -10, -20, -30, -40, -50, -60, -70, -80].map(
            (lag) => {
              const m = integrate(
                this.wasm,
                samples,
                old.time + lag,
                time + lag,
              );
              return (
                m && log(new Q().fromArray(m.q)).addScaledVector(this.bg, -dt)
              );
            },
          );
          if (this.align.push(visual, alternatives)) {
            this.clear();
            this.nodes.push(state);
            return false;
          }
        }
        state.v.copy(p).sub(old.rawP).divideScalar(dt);
        if (this.nodes.length === 1) old.v.copy(state.v);
        const g = log(new Q().fromArray(edge.q)).divideScalar(dt),
          acc = new V().fromArray(edge.v).divideScalar(dt);
        const still =
          distance < 0.0012 &&
          visual.length() < 0.0025 &&
          g.length() < 0.065 &&
          acc.length() < 0.42;
        this.stationary = still ? this.stationary + 1 : 0;
        if (this.stationary >= 5) {
          this.bg.addScaledVector(g, 0.09).clampLength(0, 0.09);
          this.ba.addScaledVector(acc, 0.075).clampLength(0, 0.6);
          state.v.set(0, 0, 0);
        }
      }
    }
    this.lever.push(p, q, time, edge?.raw || edge);
    this.nodes.push(state);
    if (this.nodes.length > 6) this.nodes.shift();
    if (this.nodes.length < 3) return false;
    const start = performance.now(),
      B = 9 * this.nodes.length;
    // Jointly refine the depth of repeated points along their initial rays.
    // Keep these nuisance variables local: a short window must not warp the
    // persistent map. Marginalize them by solving the augmented system.
    const depths = new Map();
    if (
      this.nodes.length >= 4 &&
      state.p.distanceTo(this.nodes[0].p) > 0.012 &&
      this.ms < 4
    ) {
      for (const [, , p] of this.nodes[0].obs) {
        if (depths.size >= 12) break;
        if (!state.obs.some((r) => r[2] === p)) continue;
        const ray = p.clone().multiplyScalar(this.width).sub(this.nodes[0].p);
        depths.set(p, {
          col: B + 6 + depths.size,
          sigma: Math.min(0.025, 0.03 * ray.length()),
          ray: ray.normalize(),
        });
      }
    }
    this.depthCount = depths.size;
    const eq = new Normal(B + 6 + depths.size);
    for (const { col, sigma } of depths.values()) eq.row([col], [1], 0, sigma);
    for (let k = 0; k < 6; k++) eq.row([B + k], [1], 0, k < 3 ? 0.012 : 0.12);
    for (let k = 0; k < 3; k++) eq.row([6 + k], [1], 0, 0.09);
    this.nodes.forEach((s, i) => {
      visualRows(eq, s, i, this.width, depths);
      if (i) inertialRows(eq, this.nodes[i - 1], s, i - 1, B, this.bg, this.ba);
    });
    const step = eq.solve();
    if (!step) {
      this.clear();
      return false;
    }
    const updates = this.nodes.map((s, i) => {
      const move = new V().fromArray(step, i * 9),
        spin = new V().fromArray(step, i * 9 + 3);
      const np = s.p.clone().add(move),
        nq = s.q.clone().multiply(exp(spin)).normalize();
      const m = new M()
        .makeRotationFromQuaternion(nq)
        .setPosition(np.clone().divideScalar(this.width))
        .invert();
      const error =
        s.obs.reduce((sum, [u, v, p]) => {
          const depth = depths.get(p);
          const a = project(
            depth
              ? p
                  .clone()
                  .addScaledVector(depth.ray, step[depth.col] / this.width)
              : p,
            m,
          );
          return a ? sum + (a[0] - u) ** 2 + (a[1] - v) ** 2 : Infinity;
        }, 0) / s.obs.length;
      if (
        move.length() > 0.016 ||
        spin.length() > 0.028 ||
        !(error < Math.max(1.44, s.rms * s.rms + 0.5))
      )
        return null;
      return {
        p: np,
        q: nq,
        v: s.v.clone().add(new V().fromArray(step, i * 9 + 6)),
        m,
      };
    });
    this.ms = performance.now() - start;
    if (updates.some((a) => !a)) {
      this.nodes = [state];
      return false;
    }
    updates.forEach((a, i) => Object.assign(this.nodes[i], a));
    pose.copy(state.m);
    this.bg
      .addScaledVector(new V().fromArray(step, B), 0.12)
      .clampLength(0, 0.09);
    this.ba
      .addScaledVector(new V().fromArray(step, B + 3), 0.1)
      .clampLength(0, 0.6);
    this.solves++;
    return true;
  }
  stats() {
    return {
      frames: this.nodes.length,
      arm: this.lever.accepted ? this.lever.arm.toArray() : null,
      armSamples: this.lever.rows.length,
      depths: this.depthCount || 0,
      solves: this.solves,
      ms: this.ms,
      offset: this.align.offset,
      axis: this.align.axis.toArray(),
      gyroBias: this.bg.toArray(),
      accBias: this.ba.toArray(),
    };
  }
}
