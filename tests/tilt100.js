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
  const result = await page.evaluate(async () => {
    const { Tracker } = await import("/vio-client.js");
    const { Matrix4 } = await import("/lib/three.js");
    const t = new Tracker({ samples: [] }),
      f = 320 / Math.tan(Math.PI / 8);
    await t.call({
      init: {
        w: 480,
        h: 640,
        f,
        target: { width: 0.18, left: 0, right: 0, top: 0, bottom: 0 },
        ratio: 0.65,
      },
    });
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 640;
    const g = c.getContext("2d", { willReadFrequently: true });
    const src = document.createElement("canvas");
    src.width = 800;
    src.height = 520;
    const b = src.getContext("2d");
    b.fillStyle = "#fff";
    b.fillRect(0, 0, 800, 520);
    let seed = 88;
    const rand = () =>
      (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
    for (let j = 0; j < 1400; j++) {
      b.fillStyle = "hsl(0 0% " + rand() * 90 + "%)";
      b.fillRect(rand() * 800, rand() * 520, rand() * 21 + 5, rand() * 19 + 6);
    }
    const samples = [];
    for (let i = 0; i < 49; i++) {
      const angle = ((i <= 24 ? i : 48 - i) * Math.PI) / 72;
      g.fillStyle = "#333";
      g.fillRect(0, 0, 480, 640);
      for (let v = 160; v < 480; v++) {
        const y =
          ((320 - v) * 2.4) /
          (f * Math.cos(angle) + (320 - v) * Math.sin(angle));
        if (Math.abs(y) > 0.325) continue;
        const width = f / (2.4 - y * Math.sin(angle));
        g.drawImage(
          src,
          0,
          260 - y * 800,
          800,
          1,
          240 - width / 2,
          v,
          width,
          1,
        );
      }
      const r = await t.frame(
        g,
        { time: 10 + i * 40, clock: "cam" },
        i ? null : new Matrix4().makeTranslation(0, 0, -2.4),
        true,
      );
      if (i)
        samples.push([
          i,
          Math.round((angle * 180) / Math.PI),
          r.pose
            ? Math.round(
                (Math.atan2(r.pose.elements[6], r.pose.elements[5]) * 180) /
                  Math.PI,
              )
            : null,
        ]);
    }
    t.clear();
    return samples;
  });
  console.log(JSON.stringify(result.filter(([i]) => i % 4 === 0)));
  const peak = result.find(([, truth]) => truth === 60);
  assert(peak[2] !== null && Math.abs(peak[2] - 60) < 6, "lost at peak tilt");
  assert(
    result.filter(([, truth, a]) => a !== null && Math.abs(a - truth) < 6)
      .length >= 43,
  );
} finally {
  await browser.close();
  server.close();
}
