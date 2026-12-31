import { Matrix4 as M, Vector3 as V, Quaternion as Q } from "./lib/three.js";
import { pnp, project } from "./space.js?v=94";
// Compact binary intensity comparisons. No camera frame or raw patch goes to disk.
let seed = 9521;
const rand = () =>
  ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % 21) - 10;
const offsets = Array.from({ length: 256 }, () => rand() * 480 + rand());
function code(gray, u, v) {
  const x = Math.round(u),
    y = Math.round(v);
  if (x < 12 || y < 12 || x >= 468 || y >= 628) return null;
  const d = new Uint32Array(4),
    center = y * 480 + x;
  let diff = 0;
  for (let i = 0; i < 128; i++) {
    const a = center + offsets[i * 2],
      b = center + offsets[i * 2 + 1];
    const val =
      gray[a] +
      gray[a + 1] +
      gray[a + 480] +
      gray[a + 481] -
      gray[b] -
      gray[b + 1] -
      gray[b + 480] -
      gray[b + 481];
    diff += Math.abs(val);
    if (val > 0) d[i >> 5] |= 1 << (i & 31);
  }
  return diff > 1700 ? d : null;
}
function bits(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0xf0f0f0f) * 0x1010101) >>> 24;
}
const pop = (a, b) =>
  bits(a[0] ^ b[0]) + bits(a[1] ^ b[1]) + bits(a[2] ^ b[2]) + bits(a[3] ^ b[3]);
function key(d, i) {
  return i * 1024 + ((d[i >> 1] >>> ((i % 2) * 13)) & 1023);
}
function distance(a, b) {
  const m = a.clone().multiply(b.clone().invert());
  return (
    new V().setFromMatrixPosition(m).length() +
    new Q().setFromRotationMatrix(m).angleTo(new Q()) * 2
  );
}
export function storage(action, id, value) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("paper-ar-local-95", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("maps");
    req.onerror = req.onblocked = () => reject(Error("storage unavailable"));
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction(
            "maps",
            action === "get" ? "readonly" : "readwrite",
          ),
          store = tx.objectStore("maps");
        const op = action === "put" ? store.put(value, id) : store[action](id);
        tx.oncomplete = () => resolve(op.result);
        tx.onabort = () => reject(tx.error);
      } catch (e) {
        reject(e);
      } finally {
        db.close();
      }
    };
  });
}
// Two buffers per keyframe avoid cloning thousands of small arrays on iOS.
function pack({ pose, seq, pts }) {
  const d = new Uint32Array(pts.length * 4),
    xyz = new Float32Array(pts.length * 3);
  pts.forEach((p, i) => {
    d.set(p.d, 4 * i);
    xyz.set(p.xyz, 3 * i);
  });
  return { pose, seq, d, xyz };
}
function unpack({ pose, seq, d, xyz }) {
  if (
    !Array.isArray(pose) ||
    pose.length !== 16 ||
    !pose.every(Number.isFinite) ||
    !Number.isSafeInteger(seq) ||
    !(d instanceof Uint32Array) ||
    !(xyz instanceof Float32Array) ||
    d.length < 96 ||
    d.length > 576 ||
    d.length % 4 ||
    xyz.length * 4 !== d.length * 3 ||
    !xyz.every(Number.isFinite)
  )
    return null;
  return {
    pose,
    seq,
    pts: Array.from({ length: d.length / 4 }, (_, i) => ({
      d: d.subarray(4 * i, 4 * i + 4),
      xyz: xyz.subarray(3 * i, 3 * i + 3),
    })),
  };
}
export class Atlas {
  constructor() {
    this.frames = [];
    this.archive = [];
    this.status = "内存";
    this.recoveries = 0;
    this.serial = 0;
  }
  async enable(id) {
    this.id = id;
    try {
      const saved = await storage("get", id);
      if (this.id !== id) return;
      if (
        saved?.version === 1 &&
        Date.now() - saved.at < 30 * 86400000 &&
        Array.isArray(saved.frames)
      ) {
        this.archive = saved.frames.slice(-64).map(unpack).filter(Boolean);
      }
      this.status = this.archive.length ? "待核验" : "已启用";
      if (this.frames.length) this.save();
    } catch {
      this.status = "存储不可用";
    }
  }
  save() {
    if (!this.id || !this.frames.length || this.scheduled) return;
    const id = this.id;
    this.scheduled = setTimeout(() => {
      this.scheduled = null;
      if (this.id !== id || !this.frames.length) return;
      storage("put", id, {
        version: 1,
        at: Date.now(),
        frames: this.frames.map(pack),
      }).then(
        () => {
          if (this.id === id) this.status = "已保存";
        },
        () => {
          if (this.id === id) this.status = "存储不可用";
        },
      );
    }, 350);
  }
  stop() {
    this.id = null;
    clearTimeout(this.scheduled);
    this.scheduled = null;
  }
  begin(ready) {
    this.pending = null;
    this.verified = false;
    if (this.frames.length) this.archive = this.frames;
    this.frames = [];
    this.origin = ready;
    this.serial = 0;
  }
  add(gray, pose, landmarks, owner) {
    if (
      this.frames.some((f) => distance(pose, new M().fromArray(f.pose)) < 0.16)
    )
      return;
    const pts = [];
    for (const [x, y, p] of landmarks) {
      const d = code(gray, x, y);
      if (d) pts.push({ d, xyz: p.toArray() });
      if (pts.length === 144) break;
    }
    if (pts.length < 24) return;
    const f = { pose: pose.toArray(), pts, seq: ++this.serial };
    owner.archiveId = f.seq;
    this.frames.push(f);
    if (this.frames.length > 64) {
      let best = Infinity,
        index = 1;
      for (let i = 1; i < this.frames.length - 1; i++) {
        const m = new M().fromArray(this.frames[i].pose);
        const cost =
          distance(m, new M().fromArray(this.frames[i - 1].pose)) +
          distance(m, new M().fromArray(this.frames[i + 1].pose));
        if (cost < best) {
          index = i;
          best = cost;
        }
      }
      this.frames.splice(index, 1);
    }
    if (this.frames.length >= 2 || !this.archive.length) this.save();
  }
  // Interpolate pose-graph corrections across archived nodes whose pixel
  // buffers have been retired. Keep the original scan as the fixed gauge.
  rebase(maps, changes) {
    const links = maps
      .map((m, i) => ({ seq: m.archiveId, delta: changes[i] }))
      .filter((l) => l.seq)
      .sort((a, b) => a.seq - b.seq);
    if (!links.length) return;
    for (const f of this.frames) {
      const a = links.filter((l) => l.seq <= f.seq).at(-1),
        b = links.find((l) => l.seq > f.seq) || a;
      if (!a) continue;
      const t = a === b ? 0 : (f.seq - a.seq) / (b.seq - a.seq);
      const q = new Q()
        .setFromRotationMatrix(a.delta)
        .slerp(new Q().setFromRotationMatrix(b.delta), t);
      const m = new M()
        .makeRotationFromQuaternion(q)
        .setPosition(
          new V()
            .setFromMatrixPosition(a.delta)
            .lerp(new V().setFromMatrixPosition(b.delta), t),
        );
      f.pose = new M().fromArray(f.pose).multiply(m.clone().invert()).toArray();
      for (const p of f.pts)
        p.xyz = new V().fromArray(p.xyz).applyMatrix4(m).toArray();
    }
    this.save();
  }
  search(gray, corners, initial = null) {
    const bank = initial ? this.archive : this.frames;
    if (!bank.length) return null;
    const grid = new Map(),
      live = [];
    for (const [u, v] of corners) {
      const d = code(gray, u, v);
      if (!d) continue;
      const index = live.push({ d, u, v }) - 1;
      for (let k = 0; k < 8; k++) {
        const id = key(d, k);
        let list = grid.get(id);
        if (!list) grid.set(id, (list = []));
        if (list.length < 14) list.push(index);
      }
    }
    const candidates = [];
    for (const f of bank) {
      const prior = new M().fromArray(f.pose);
      if (initial && distance(initial, prior) > 0.85) continue;
      const chosen = new Map();
      for (const point of f.pts) {
        let min = 30,
          next = 45,
          j = -1;
        for (let k = 0; k < 8; k++) {
          const indices = grid.get(key(point.d, k));
          if (!indices) continue;
          for (const i of indices) {
            if (i === j) continue;
            const e = pop(point.d, live[i].d);
            if (e < min) {
              next = min;
              min = e;
              j = i;
            } else if (e < next) next = e;
          }
        }
        if (j < 0 || min + 4 >= next || chosen.get(j)?.min <= min) continue;
        const { u, v } = live[j];
        chosen.set(j, { u, v, min, p: new V().fromArray(point.xyz) });
      }
      if (chosen.size >= 22)
        candidates.push({ prior, rows: [...chosen.values()], f });
    }
    for (const { prior, rows, f } of candidates
      .sort((a, b) => b.rows.length - a.rows.length)
      .slice(0, 3)) {
      const r = pnp(rows, initial || prior);
      if (
        !r ||
        r.points.length < 21 ||
        r.rms > 1.35 ||
        distance(r.pose, prior) > 0.8 ||
        (initial && distance(r.pose, initial) > 0.09)
      )
        continue;
      const landmarks = [];
      for (const { u, v, p } of rows) {
        const a = project(p, r.pose);
        if (a && Math.hypot(a[0] - u, a[1] - v) < 2) landmarks.push([u, v, p]);
      }
      if (
        landmarks.length < 24 ||
        new Set(landmarks.map(([x, y]) => +(x > 240) + 2 * (y > 320))).size < 3
      )
        continue;
      const old = this.pending;
      this.pending = { f, pose: r.pose, at: performance.now() };
      if (
        !old ||
        f !== old.f ||
        performance.now() - old.at > 750 ||
        distance(old.pose, r.pose) > 0.17
      )
        return null;
      this.pending = null;
      if (initial) {
        this.frames = this.archive;
        this.archive = [];
        this.serial = Math.max(...this.frames.map((x) => x.seq));
        this.verified = true;
        this.status = this.id ? "已复用" : "内存";
      }
      this.recoveries++;
      return { ...r, landmarks, restored: true, spatial: true };
    }
    this.pending = null;
    return null;
  }
}
