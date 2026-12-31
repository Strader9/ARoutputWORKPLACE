import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const app = express();
import { readFileSync } from "node:fs";
const img = readFileSync(
  process.argv[3] || "dist/PaperAR-Share/02-Solar-Target.png",
);
app.get("/other", (_, r) =>
  r.type("jpg").send(readFileSync(process.argv[4] || "seed/canyon.jpg")),
);
app.get("/target", (_, res) => res.type("png").send(img));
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
    const src = new Image();
    src.src = "/target";
    await src.decode();
    await t.call({
      init: {
        w: 480,
        h: 640,
        f,
        target: { width: 0.18, left: 0, right: 0, top: 0, bottom: 0 },
        ratio: src.height / src.width,
      },
    });
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 640;
    const g = c.getContext("2d", { willReadFrequently: true });
    async function draw(w, x, y, a, seed = false, other = false) {
      g.fillStyle = "#333";
      g.fillRect(0, 0, 480, 640);
      if (w) {
        g.save();
        g.translate(240 + x, 320 + y);
        g.rotate((a * Math.PI) / 180);
        const img = other ? negative : src,
          h = (w * img.height) / img.width;
        g.drawImage(img, -w / 2, -h / 2, w, h);
        g.restore();
      }
      const start = performance.now();
      const r = await t.frame(
        g,
        { time: (time += 65), clock: "cam" },
        seed ? new Matrix4().makeTranslation(0, 0, -f / w) : null,
        true,
      );
      const m = r.pose?.elements;
      if (!m) return null;
      const size = -f / m[14],
        roll = (-Math.atan2(m[1], m[0]) * 180) / Math.PI;
      return [
        Math.round(size),
        Math.round(size * m[12]),
        Math.round(-size * m[13]),
        Math.round(roll),
        r.n,
        Math.round(performance.now() - start),
      ];
    }
    const negative = new Image();
    negative.src = "/other";
    await negative.decode();
    let time = 0;
    const tries = [];
    for (const [w, x, y, a] of [
      [310, 235, 0, 0],
      [420, 235, 0, 0],
      [510, -195, 70, 0],
      [600, 130, 40, 0],
      [310, 220, 0, 18],
      [310, -185, 65, -25],
      [310, 0, 0, 45],
      [320, 25, -260, 30],
      [410, 165, 0, 22],
      [480, -140, 120, -22],
      [520, -90, 0, 34],
      [420, 15, 225, -15],
      [260, 105, 0, 20],
      [280, -135, 170, -10],
      [350, 120, 0, 90],
      [380, 95, 25, 180],
    ]) {
      await draw(310, 0, 0, 0, true);
      await draw(0);
      const before = performance.now();
      let good = 0,
        bad = 0,
        first = null,
        sample;
      for (let i = 0; i < 9; i++) {
        const p = await draw(w, x, y, a);
        if (!p) continue;
        sample = p;
        if (
          Math.abs(p[0] / w - 1) < 0.1 &&
          Math.hypot(p[1] - x, p[2] - y) < 13 &&
          Math.abs(Math.sin(((p[3] - a) * Math.PI) / 360)) < 0.06
        ) {
          if (first === null) first = i + 1;
          good++;
        } else bad++;
        if (good >= 3) break;
      }
      tries.push({
        w,
        x,
        y,
        a,
        first,
        good,
        bad,
        sample: sample?.join(","),
        ms: Math.round(performance.now() - before),
      });
    }
    await draw(310, 0, 0, 0, true);
    const gaps = [];
    for (let i = 1; i <= 56; i++) {
      const step = Math.min(i, 56 - i);
      const w = Math.round(310 * 1.05 ** step);
      const p = await draw(w, step * 5, 0, 0);
      if (
        !p ||
        Math.abs(p[0] / w - 1) > 0.09 ||
        Math.hypot(p[1] - step * 5, p[2]) > 15
      )
        gaps.push([i, p]);
    }
    await draw(310, 0, 0, 0, true);
    await draw(0);
    let wrong = 0;
    for (let i = 0; i < 18; i++)
      if (await draw(310 + 5 * i, i * 3, i * 2, 3 * i, false, true)) wrong++;
    t.clear();
    return { tries, wrong, gaps };
  });
  console.table(result.tries);
  const valid = result.tries.filter((t) => t.good >= 3).length;
  console.log(
    "Recovered",
    valid,
    "of",
    result.tries.length,
    "wrong image hits",
    result.wrong,
  );
  console.log(
    "zoom gaps",
    result.gaps.length,
    JSON.stringify(result.gaps.slice(0, 2)),
  );
  assert(!result.wrong && !result.tries.some((t) => t.bad));
  if (!process.env.REPORT_ONLY) {
    assert(valid >= 14);
    assert.equal(result.gaps.length, 0);
  }
} finally {
  await browser.close();
  server.close();
}
