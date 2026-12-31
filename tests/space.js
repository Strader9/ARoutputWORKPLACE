import assert from "node:assert/strict";
import { Space, project, F, triangulate } from "../public/space.js";
import { Matrix4, Vector3 } from "../public/lib/three.js";
import express from "express";
import { chromium } from "playwright-core";
const pose = (x) => new Matrix4().makeTranslation(-x, 0, -3);
const map = new Space(pose(0)),
  pts = [];
for (let u = 18; u < 470; u += 22)
  for (let v = 18; v < 630; v += 22) {
    if (u > 80 && u < 400 && v > 106 && v < 534) continue;
    const z = [2.4, 3.5, 4.1][pts.length % 3];
    pts.push(new Vector3(((u - 240) * z) / F, ((320 - v) * z) / F, 3 - z));
  }
const pairs = (x) =>
  pts.map((p, i) => [...project(p, pose(0)), ...project(p, pose(x)), i]);
assert(!triangulate(pose(0), pose(0), pairs(0)).length);
map.learn(pose(0.1), pairs(0.1));
map.learn(pose(0.13), pairs(0.13));
assert(map.ready);
const flat = new Space(pose(0));
for (const x of [0.1, 0.13, 0.16]) {
  flat.learn(
    pose(x),
    pairs(0).map(([u, v, , , id]) => {
      const z = 3 / (1 + ((u - 240) / F) * 0.85);
      return [u, v, u - (F * x) / z, v, id];
    }),
  );
}
assert(!flat.ready, "tilted plane misclassified");
const dirty = pairs(0.16);
dirty.forEach((r, i) => {
  if (i % 4 === 0) r[2] += 36;
});
const solution = map.solve(dirty);
console.log(
  "3D mathematical check",
  solution?.points.length,
  solution?.rms,
  solution?.pose.elements[12],
);
assert(solution && Math.abs(solution.pose.elements[12] + 0.16) < 0.002);
const server = express()
  .use(express.static("public"))
  .listen(18987, "127.0.0.1");
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
});
try {
  const p = await browser.newPage();
  await p.goto("http://127.0.0.1:18987/lib/three.js");
  const result = await p.evaluate(async (F) => {
    const { Tracker } = await import("/vio-client.js"),
      { Matrix4 } = await import("/lib/three.js");
    const tracker = new Tracker({ samples: [] });
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 640;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    const pose = (x) => new Matrix4().makeTranslation(-x, 0, -3);
    await tracker.call({
      init: {
        w: 480,
        h: 640,
        f: F,
        target: { width: 0.2, left: 0, right: 0, top: 0, bottom: 0 },
        ratio: 1.3,
      },
    });
    function draw(x, sheet) {
      let seed = 66;
      const rand = () =>
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      ctx.fillStyle = "#555";
      ctx.fillRect(0, 0, 480, 640);
      for (let i = 0; i < 3900; i++) {
        const u = rand() * 630 - 70,
          v = rand() * 640;
        const depth = [2.4, 3.5, 4.1][Math.floor(v / 120) % 3];
        ctx.fillStyle = "hsl(0 0% " + rand() * 100 + "%)";
        ctx.fillRect(u - (x * F) / depth, v, 4 + 11 * rand(), 3 + rand() * 9);
      }
      if (sheet) {
        ctx.fillStyle = "white";
        ctx.fillRect(
          240 - (F * (x + 0.5)) / 3,
          320 - (F * 0.65) / 3,
          F / 3,
          (F * 1.3) / 3,
        );
      }
    }
    const results = [];
    for (let j = 0; j < 12; j++) {
      const x = 0.016 * j;
      draw(x, j <= 7);
      const r = await tracker.frame(
        ctx,
        { time: 33 * j, clock: "采集" },
        j === 0 ? pose(0) : null,
        false,
        false,
        j <= 7 ? pose(x) : null,
      );
      results.push([
        j,
        r.n,
        r.cloud,
        r.spatial,
        r.rms,
        r.pose?.elements[12],
        r.pose
          ? Math.abs(
              240 +
                (F * r.pose.elements[12]) / -r.pose.elements[14] -
                (240 - (F * x) / 3),
            )
          : null,
      ]);
    }
    tracker.clear();
    return results;
  }, F);
  console.table(result);
  assert(result.slice(8).every((r) => r[3] && r[6] < 4));
} finally {
  await browser.close();
  server.close();
}
