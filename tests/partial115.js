import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const app = express();
import { readFileSync } from "node:fs";
const img = readFileSync(
  process.argv[3] || "dist/PaperAR-Share/02-Solar-Target.png",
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

    await sample("seed", 310);
    const ret = [];
    for (const w of [310, 319, 301]) {
      for (const x of [235, -235, 250, -250, 220, -220, 230, -230]) {
        for (let i = 0; i < 4; i++) await sample("away", 310, 460);
        let frames = 0;
        for (; frames < 12; frames++) {
          await sample("return", w, x);
          const [, , , v, y] = samples.at(-1);
          if (v && Math.abs(y - x) < 12 && Math.abs(w - v) < 20) break;
        }
        ret.push([w, x, frames]);
      }
    }
    t.clear();
    return ret;
  });
  console.log(JSON.stringify(result));
  assert(result.every(([, , frames]) => frames < 12));
} finally {
  await browser.close();
  server.close();
}
