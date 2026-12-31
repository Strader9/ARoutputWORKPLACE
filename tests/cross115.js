import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Matrix4, Group, Vector3, Quaternion } from "../public/lib/three.js";
import { Placement, CameraCadence, imageShift } from "../public/placement.js";
const source = readFileSync(
  "release104/runtime/public/placement.js",
  "utf8",
).replace(
  "./lib/three.js",
  new URL("../public/lib/three.js", import.meta.url).href,
);
const { Placement: Old } = await import(
  "data:text/javascript;base64," + Buffer.from(source).toString("base64")
);
const heading = (time, yaw) => ({
  time,
  kind: "gyro",
  q: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw),
});
const project = (m, point = new Vector3(0.28, 0.12, 0.37)) => {
  const v = point.applyMatrix4(m);
  return (-773 * v.x) / v.z;
};
const pose = (x = 0, depth = 3, tilt = 0) =>
  new Matrix4().makeRotationY(tilt).setPosition((x * depth) / 773, 0, -depth);
const motion = (t, stationary = true) => ({
  epoch: 2,
  verifiedAt: t,
  lastGood: t,
  chainStart: 0,
  lastTravel: -Infinity,
  offset: new Vector3(),
  stillSince: stationary ? 0 : Infinity,
  still: stationary,
});
const rms = (steps) =>
  Math.sqrt(steps.reduce((sum, v) => sum + v * v, 0) / steps.length);
function jitter(Type, hz, screen, gyro = true) {
  const p = new Type(new Group()),
    dt = 1000 / hz,
    errs = [];
  let last;
  for (let i = 0; i < 5 * hz; i++) {
    const t = i * dt,
      s = i === 0 ? 0 : i % 2 ? 1 : -1,
      head = gyro ? heading(t, 0.003 * s) : null;
    if (!screen || i === 0)
      p.observe(
        pose(2 * s, 3 + 0.03 * s, 0.045 * s),
        t,
        head,
        true,
        "cam",
        i % 4 === 1,
        t,
        true,
        motion(t),
      );
    const m = screen
      ? p.pose("screen", head)
      : p.forFrame(
          { clock: "cam", time: t + dt * 0.4 },
          gyro ? heading(t + dt * 0.4, -0.003 * s) : null,
          t + dt * 0.4,
          motion(t + dt * 0.4),
        );
    const x = project(m);
    if (i > 4) errs.push(x - last);
    last = x;
  }
  return rms(errs);
}
for (const hz of [12, 15, 24, 30, 60]) {
  const dt = 1000 / hz;
  for (const [mode, gyro] of [
    ["fixed", true],
    ["fixed", false],
    ["screen", true],
  ]) {
    const a = jitter(Old, hz, mode === "screen", gyro),
      b = jitter(Placement, hz, mode === "screen", gyro);
    console.log(
      hz,
      mode,
      gyro ? "gyro" : "no gyro",
      a.toFixed(3),
      "->",
      b.toFixed(3),
    );
    assert(b < a * 0.7);
  }
  const c = new CameraCadence(),
    p = new Placement(new Group());
  let last = 0;
  for (let i = 0; i < 100; i++) {
    const media = i * dt,
      now = 1000 + media + (i % 2 ? 5 : 0);
    const stamp = c.sample(now, { time: now, clock: "回调" }, media);
    assert(stamp.time > last);
    if (i > 10) assert(Math.abs(stamp.time - last - dt) < 2);
    last = stamp.time;
    p.observe(
      pose((70 * i) / hz),
      media,
      null,
      true,
      "cam",
      true,
      media,
      true,
      motion(media, false),
    );
    if (i > 6)
      assert(Math.abs(project(p.live, new Vector3()) - (70 * i) / hz) < 2);
  }
  assert(Math.abs(c.period - dt) < 1);
  for (let i = 0; i < 6; i++) c.solved(80);
  assert(c.buffer && c.limit <= 40);
  for (let i = 0; i < 10; i++) c.solved(5);
  assert(!c.buffer);
}
const p = new Placement(new Group());
p.observe(pose(), 0, heading(0, 0), true, "cam", false, 0, true, motion(0));
p.observe(
  pose(46),
  40,
  heading(40, 0.01),
  true,
  "cam",
  false,
  40,
  true,
  motion(40),
);
assert.equal(p.fixed.elements[12], 0);
for (let t = 80; t <= 600; t += 40) {
  p.observe(null, t, null, true, "cam", false, t, true, motion(t));
  assert(p.live && p.live.equals(p.fixed) && !p.unverified(t));
}
p.observe(null, 1000, null, true, "cam", false, 1000, true, null);
assert(!p.live);
p.observe(pose(55), 1100, null, true, "cam", false, 1100, true, null);
p.observe(pose(55), 1150, null, true, "cam", false, 1150, true, null);
assert(Math.abs(project(p.live, new Vector3()) - 55) < 1);
const m = p.pose("screen", heading(1200, 0.5)).clone();
assert(p.pose("screen", heading(1200, 0.5)).equals(m));
const image = Uint8Array.from({ length: 120 * 160 }, (_, i) =>
  Math.floor(126 + 120 * Math.sin(i * 135.033 + i * i * 0.433)),
);
assert(imageShift(image, image, heading(0, 0.006).q).stationary);
assert(
  !imageShift(image, image.slice().reverse(), new Quaternion())?.stationary,
);
console.log(
  "PASS slow pan, camera timing, stationary gap, outlier rejection, blank loss and reentry",
);
