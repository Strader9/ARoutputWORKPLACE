// A textured scene at three depths. The tracker gets two known baselines
// for triangulation, then no card detections, gyro or motion hints.
import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const app = express();
if (process.argv[2]) app.use(express.static(process.argv[2]));
const server = app.use(express.static("public")).listen(0, "127.0.0.1");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try {
  const page = await browser.newPage();
  await page.goto(
    "http://127.0.0.1:" + server.address().port + "/placement.js",
  );
  const results = await page.evaluate(async () => {
    const { Tracker } = await import("/vio-client.js");
    const { Matrix4 } = await import("/lib/three.js");
    const t = new Tracker({ samples: [] }),
      f = 320 / Math.tan(Math.PI / 8);
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 640;
    const g = c.getContext("2d", { willReadFrequently: true });
    const texture = document.createElement("canvas");
    texture.width = 920;
    texture.height = 640;
    const b = texture.getContext("2d");
    let seed = 321;
    const rand = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const fill = () => {
      b.fillStyle = "#888";
      b.fillRect(0, 0, 920, 640);
      for (let i = 0; i < 9500; i++) {
        const k = Math.round(245 * rand());
        b.fillStyle = "rgb(" + k + "," + k + "," + k + ")";
        b.fillRect(
          rand() * 920,
          rand() * 640,
          5 + rand() * 16,
          5 + rand() * 16,
        );
      }
    };
    let time = 0;
    const results = [];
    await t.call({
      init: {
        w: 480,
        h: 640,
        f,
        target: { width: 0.18, left: 0, right: 0, top: 0, bottom: 0 },
        ratio: 0.75,
      },
    });
    try {
      for (const sign of [1, -1, 0]) {
        const planar = sign === 0;
        fill();
        const frame = async (x, light, init = false, measured = false) => {
          g.fillStyle = "#101010";
          g.fillRect(0, 0, 480, 640);
          g.globalAlpha = light;
          [4.55, 3.15, 5.25].forEach((z, j) => {
            const y = j * 214,
              h = Math.min(214, 640 - y);
            g.drawImage(
              texture,
              210 - (x * f) / (planar ? 4.2 : z),
              y,
              480,
              h,
              0,
              y,
              480,
              h,
            );
          });
          g.globalAlpha = 1;
          const pose = new Matrix4().makeTranslation(x, 0, -4.2);
          return t.frame(
            g,
            { time: (time += 50), clock: "cam" },
            init ? pose : null,
            false,
            measured,
            measured ? pose : null,
          );
        };
        await frame(0, 1, true);
        await frame((sign || 1) * 0.135, 1, false, true);
        const fit = await frame((sign || 1) * 0.16, 1, false, true);
        if (!!fit.spatial === planar)
          throw Error("unexpected map type " + fit.cloud);
        const stats = {
          points: fit.cloud,
          normal: 0,
          dim: 0,
          peak: 0,
          wrong: 0,
        };
        for (let i = 0; i < 32; i++) {
          const x = (sign || 1) * (0.16 + Math.min(i, 31 - i) * 0.012),
            dim = i >= 5 && i < 25;
          const r = await frame(x, dim ? 0.54 : 1);
          if (!r.pose || !!r.spatial === planar) continue;
          const e = r.pose.elements,
            err = f * Math.hypot(-e[12] / e[14] - x / 4.2, e[13] / e[14]);
          stats.peak = Math.max(stats.peak, err);
          if (err < 6) stats[dim ? "dim" : "normal"]++;
          else stats.wrong++;
        }
        fill();
        for (let i = 0; i < 6; i++)
          if ((await frame(0, 0.56)).pose) stats.wrong++;
        results.push(stats);
      }
      return results;
    } finally {
      t.clear();
    }
  });
  console.table(results);
  if (!process.env.REPORT_ONLY)
    for (const r of results) {
      assert.equal(r.wrong, 0);
      assert(r.normal >= 11 && r.dim >= 19);
    }
} finally {
  await browser.close();
  server.close();
}
