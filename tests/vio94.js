import fs from "node:fs";
import assert from "node:assert/strict";
import {
  Quaternion as Q,
  Matrix4 as M,
  Vector3 as V,
  Euler,
} from "../public/lib/three.js";
import { WindowVIO, Alignment } from "../public/vio-window.js";
import { distribute, LoopGraph } from "../public/loop-graph.js";
import { CameraFit, calibratedRect } from "../public/camera-fit.js";
import { project } from "../public/space.js";
const wasm = new WebAssembly.Instance(
  new WebAssembly.Module(fs.readFileSync("public/lib/vio.wasm")),
).exports;
const solver = new WindowVIO(wasm, 0.18);
const pts = Array.from(
  { length: 90 },
  (_, i) =>
    new V(
      ((i % 9) - 4) * 0.166,
      (Math.floor(i / 9) - 4) * 0.19,
      ((i % 7) - 3) * 0.09,
    ),
);
const times = [];
let raw = 0,
  after = 0;
for (let i = 0; i < 170; i++) {
  const time = i * 40;
  const samples = Array.from({ length: 32 }, (_, k) => ({
    time: time - 310 + 10 * k,
    gyro: [0.011, -0.007, 0.004],
    acc: [0.087, -0.034, 0.053],
  }));
  const x = Math.max(0, i - 84) * 0.005;
  const truth = new M().makeTranslation(-x, 0, -3);
  const pose = truth.clone();
  pose.elements[12] += 0.0007 * Math.sin(i * 2);
  const landmarks = pts.map((p, k) => {
    const [u, v] = project(p, truth);
    return [u + 0.23 * Math.sin(i * k), v + 0.19 * Math.cos(i * k), p];
  });
  const edge = solver.delta(samples, time - 40, time);
  const start = performance.now();
  raw += Math.abs(pose.elements[12] + x);
  const ok = solver.observe(
    { pose, rms: 0.45, landmarks },
    { time, clock: "cam", samples },
    edge,
  );
  times.push(performance.now() - start);
  if (i >= 2) assert(ok);
  after += Math.abs(pose.elements[12] + x);
}
const stats = solver.stats();
console.log(
  "bias and CPU p95 ms",
  stats,
  times.sort((a, b) => a - b)[160],
  "input/output mean x error",
  raw / 170,
  after / 170,
);
assert(stats.frames === 6 && stats.solves === 168);
assert(solver.bg.distanceTo(new V(0.011, -0.007, 0.004)) < 0.005);
assert(solver.ba.distanceTo(new V(0.087, -0.034, 0.053)) < 0.04);
assert(after < raw);
assert.equal(solver.delta([], 0, 40), null);
const sync = new Alignment();
for (let i = 0; i < 40; i++) {
  const v = new V(0.07 * Math.sin(i), 0.06 * Math.cos(i), 0.04);
  const a = Array.from({ length: 9 }, (_, k) =>
    v
      .clone()
      .applyAxisAngle(new V(0, 0, 1), -0.045)
      .add(new V(0.004 * (k - 4), 0.003 * (k - 4), 0)),
  );
  sync.push(v, a);
}
console.log("sync", sync.offset, sync.axis.toArray());
assert(sync.offset <= -20 && sync.axis.z > 0.01);
const cal = new CameraFit();
for (let i = 0; i < 18; i++) {
  const q = new Q().setFromEuler(
    new Euler(0.47 * Math.sin(i), 0.5 * Math.cos(i), 0.08),
  );
  const worldCoords = [],
    screenCoords = [];
  for (let a = 0; a < 8; a++)
    for (let b = 0; b < 10; b++) {
      const x = a / 7,
        y = b / 7,
        p = new V(x - 0.5, y - 0.5, 0).applyQuaternion(q);
      worldCoords.push({ x, y });
      screenCoords.push({
        x: 244 + (590 * p.x) / (2.5 + p.z),
        y: 317 + (590 * p.y) / (2.5 + p.z),
      });
    }
  cal.add({ worldCoords, screenCoords }, 1);
}
const model = cal.fit();
console.log("camera", model);
assert(model && Math.abs(model.f - 590) < 6 && Math.abs(model.x - 4) < 3);
assert(calibratedRect(model, 720, 1280));
assert(!calibratedRect({ f: 1100, x: 0, y: 0 }, 480, 640));
const maps = Array.from({ length: 6 }, () => ({
  first: new M(),
  last: new M(),
  cloud: new Map([[0, pts[0]]]),
}));
const correction = distribute(maps, 0, 5, new M().makeTranslation(0.1, 0, 0));
assert(correction[0].equals(new M()) && correction[5].elements[12] > 0.09);
assert(maps[0].cloud.get(0) === pts[0] && maps[2].cloud.get(0).x > pts[0].x);
assert(!distribute(maps, 0, 5, new M().makeTranslation(0.5, 0, 0)));
console.log("PASS VIO and calibration, gap, graph");
// A second reference must independently agree twice before a loop can
// move a submap. The live result can alias map.last in the real solver.
const graph = new LoopGraph();
const map = () => ({
  first: new M(),
  last: new M(),
  cloud: new Map([[0, new V()]]),
});
const root = map(),
  views = [0, 1].map(() => ({ map: map(), pending: new Map() }));
const landmarks = pts.map((p, i) => [
  i % 2 ? 320 : 120,
  i % 4 < 2 ? 400 : 150,
  p,
]);
const base = { views, match: () => ({ pose: new M(), rms: 0.2, landmarks }) };
graph.seen.set(base, 1);
graph.tick = 27;
const active = views[1];
let result;
for (let i = 0; i < 7 && !graph.count; i++) {
  active.map.last = new M().makeTranslation(0.06, 0, 0);
  result = { pose: active.map.last, rms: 0.25, landmarks };
  graph.check(base, root, active, result, null, 8);
  if (!i) assert(!graph.count);
}
assert.equal(graph.count, 1);
assert(Math.abs(result.pose.elements[12]) < 0.005);
assert(root.first.equals(new M()));
const walk = new WindowVIO(wasm, 0.18);
for (let i = 0; i < 20; i++) {
  const time = i * 40,
    samples = Array.from({ length: 20 }, (_, j) => ({
      time: time - 190 + j * 10,
      gyro: [0, 0.24, 0],
      acc: [0, 0, 0],
    }));
  const pose = new M()
    .makeRotationY(-i * 0.0096)
    .multiply(new M().makeTranslation(-0.025 * i, 0, -3));
  const landmarks = pts.map((p) => [...project(p, pose), p]);
  walk.observe(
    { pose, landmarks, rms: 0.25 },
    { samples, time, clock: "cam" },
    walk.delta(samples, time - 40, time),
  );
}
assert(walk.solves >= 16);
assert(walk.stats().depths > 0);
const imu = Array.from({ length: 40 }, (_, i) => ({
  time: 750 + i * 10,
  gyro: [0, 0.24, 0],
  acc: [0, 0, 0],
}));
const forward = walk.bridge(imu, 1040, "cam");
assert(forward && forward.every(Number.isFinite));
const centre = new V().setFromMatrixPosition(
  new M().fromArray(forward).invert(),
);
assert(Math.abs(centre.x - 0.65) < 0.01);
assert(
  !walk.bridge(imu, 1081, "cam") &&
    !walk.bridge(imu, 1000, "callback") &&
    !walk.bridge([], 940, "cam"),
);
console.log("PASS dual-reference closure and moving camera", walk.stats());
