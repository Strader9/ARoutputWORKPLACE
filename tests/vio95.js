import assert from "node:assert/strict";
import { Vector3 as V, Quaternion as Q, Euler } from "../public/lib/three.js";
import { Lever } from "../public/lever.js";
import { fitLens, distort } from "../public/lens.js";
import { CameraFit } from "../public/camera-fit.js";
const arm = new V(0.033, -0.053, 0.009);
for (const single of [false, true]) {
  const l = new Lever();
  for (let i = 0; i <= 180; i++) {
    const t = i * 0.14,
      q = new Q().setFromEuler(
        new Euler(
          0.27 * Math.sin(6 * t),
          single ? 0 : 0.3 * Math.cos(5 * t),
          single ? 0 : 0.2 * Math.sin(4 * t),
        ),
      );
    l.push(
      arm.clone().applyQuaternion(q),
      q,
      140 * i,
      i ? { linear: true, dt: 0.14, p: [0, 0, 0], v: [0, 0, 0] } : null,
    );
  }
  console.log("lever", single, l.accepted, l.arm.distanceTo(arm));
  assert(single ? l.accepted === 0 : l.arm.distanceTo(arm) < 0.002);
}
const fit = new CameraFit(),
  c = [590, 592, 3, -2, -0.08, 0.02, -0.004, 0.002, -0.001];
for (let i = 0; i < 42 && fit.frames.length < 20; i++) {
  const q = new Q().setFromEuler(
      new Euler(0.5 * Math.sin(i), 0.43 * Math.cos(i), 0.05),
    ),
    worldCoords = [],
    screenCoords = [];
  for (let a = 0; a < 8; a++)
    for (let b = 0; b < 8; b++) {
      const x = a / 7,
        y = b / 7,
        p = new V(x - 0.5, y - 0.5, 0).applyQuaternion(q);
      const [u, v] = distort(
        (p.x + 0.32 * Math.cos(i * 2)) / (p.z + 2.25),
        (p.y + 0.52 * Math.sin(i * 3)) / (p.z + 2.25),
        c,
      );
      if (Math.abs(u) >= 240 || Math.abs(v) >= 320) continue;
      worldCoords.push({ x, y });
      screenCoords.push({ x: 240 + u, y: 320 + v });
    }
  fit.add({ worldCoords, screenCoords }, 1);
}
const model = fit.fit(),
  lens = fitLens(fit.frames, model);
console.log(fit.frames.length, model, lens);
assert(lens && lens.rms < 0.25 && Math.abs(lens.c[4] - c[4]) < 0.015);
assert.equal(fitLens(fit.frames.slice(0, 5), model), null);
