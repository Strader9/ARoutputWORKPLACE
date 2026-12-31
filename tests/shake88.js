import assert from "node:assert/strict";
import {
  Mesh,
  BoxGeometry,
  Matrix4,
  Vector3,
  Quaternion,
  Euler,
} from "../public/lib/three.js";
import { Placement } from "../public/placement.js";
const F = 773;
const make = () => new Placement(new Mesh(new BoxGeometry()));
const pose = (x, y = 0, d = 3, rx = 0, ry = 0) =>
  new Matrix4()
    .makeRotationFromEuler(new Euler(rx, ry, 0))
    .setPosition((d * x) / F, (d * y) / F, -d);
const pixel = (m, v = new Vector3()) => {
  const p = v.clone().applyMatrix4(m);
  return p.multiplyScalar(-F / p.z);
};
const rms = (a) => Math.sqrt(a.reduce((sum, v) => sum + v * v, 0) / a.length);
for (const source of ["card", "map", "handoff"]) {
  const a = make(),
    err = [],
    step = [];
  const edge = new Vector3(0.25, 0.18, 0.45),
    truth = pixel(pose(34), edge);
  let prev,
    seed = 53;
  const noise = () =>
    2 * ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) -
    1;
  const heading = (time) => ({
    q: new Quaternion().setFromAxisAngle(
      new Vector3(0, 1, 0),
      noise() * 0.0019,
    ),
    time,
    kind: "imu",
  });
  for (let i = 0; i < 300; i++) {
    const time = i * 50,
      map = pose(34 + 0.35 * noise()),
      card = pose(
        34 + 1.25 * noise(),
        noise(),
        3 + 0.019 * noise(),
        noise() * 0.023,
        noise() * 0.025,
      );
    const bg = source === "map" || (source === "handoff" && i % 8 >= 5);
    a.observe(
      bg ? a.fromMap(map) : card,
      time,
      heading(time),
      true,
      "cam",
      bg,
      time,
      true,
    );
    if (!bg) a.registerCard(map, card);
    const p = pixel(
      a.forFrame(
        { clock: "cam", time: time + 28 },
        heading(time + 28),
        time + 28,
      ),
      edge,
    );
    if (i > 30) {
      err.push(p.distanceTo(truth));
      step.push(p.distanceTo(prev));
    }
    prev = p;
  }
  console.log(source, { edgeRMS: rms(err), stepRMS: rms(step) });
  if (!process.argv.includes("--report"))
    assert(rms(err) < 1.15 && rms(step) < 0.65);
}
for (const speed of [1, 4, 9]) {
  const a = make(),
    lag = [];
  for (let i = 0; i < 70; i++) {
    const x = Math.min(i, 44) * speed - 125,
      t = 40 * i;
    a.observe(pose(x), t, null, true, "cam", false, t, true);
    if (i > 8 && i < 44) lag.push(x - pixel(a.fixed).x);
  }
  console.log("movement", speed, rms(lag));
  assert(rms(lag) < 1.9);
}
