import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const app = express();
const url = process.env.TEST_WORK;
const { doc } = await (await fetch(url + "/manifest")).json();
const img = Buffer.from(
  await (await fetch(url + "/resource/" + doc.target.image)).arrayBuffer(),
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
    await t.call({
      init: {
        w: 480,
        h: 640,
        f,
        target: { width: 0.18, left: 0, right: 0, top: 0, bottom: 0 },
        ratio: 381 / 677,
      },
    });
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 640;
    const g = c.getContext("2d", { willReadFrequently: true });
    const src = new Image();
    src.src = "/target";
    await src.decode();
    const samples = [];
    async function sample(phase, w, x = 0) {
      g.fillStyle = "#333";
      g.fillRect(0, 0, 480, 640);
      const h = (w * src.height) / src.width;
      g.drawImage(src, 240 + x - w / 2, 320 - h / 2, w, h);
      const i = samples.length;
      const r = await t.frame(
        g,
        { time: 10 + i * 65, clock: "cam" },
        i ? null : new Matrix4().makeTranslation(0, 0, -f / w),
        true,
      );
      const m = r.pose?.elements;
      const width = m ? -f / m[14] : 0;
      samples.push([
        phase,
        w,
        x,
        Math.round(width),
        m ? Math.round(width * m[12]) : null,
        r.n,
      ]);
    }
    for (let i = 0; i <= 56; i++) {
      let k = Math.min(i, 56 - i);
      await sample("zoom", Math.round(310 * 1.05 ** k), k * 5);
    }
    for (let i = 1; i <= 19; i++) await sample("out", 310, i * 24);
    for (let i = 0; i < 26; i++) await sample("away", 310, 460);
    for (let i = 19; i >= 0; i--) await sample("in", 310, i * 24);
    t.clear();
    return samples;
  });
  const valid = ([, w, x, v, y]) =>
    Math.abs(w - v) < w * 0.09 && Math.abs(x - y) < 15;
  const missed = result.slice(1).filter((r) => r[2] < 300 && !valid(r));
  console.log(
    JSON.stringify({
      missed: missed.slice(0, 8),
      count: missed.length,
      edges: result.filter((r) => r[0] === "in" && r[2] >= 216),
    }),
  );
  assert(!result.some((r) => r[0] === "away" && r[3]));
  assert(missed.length === 0);
} finally {
  await browser.close();
  server.close();
}
