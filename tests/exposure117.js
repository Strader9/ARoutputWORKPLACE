// Camera pipeline regression. Only local release fixtures are read.
// Set CATALOG_FIXTURES to include additional exported manifest/resource directories.
import express from "express";
import { chromium } from "playwright-core";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const app = express();
const dirs = [
  "dist/ar-canyon",
  ...["flow", "heart", "dog", "long", "sky", "."].map(
    (id) => "dist/p61/ar-p6/" + id,
  ),
];
const root = process.env.CATALOG_FIXTURES;
if (root)
  for (const entry of readdirSync(root, { withFileTypes: true }))
    if (entry.isDirectory()) dirs.push(resolve(root, entry.name));
const targets = new Map();
for (const dir of dirs) {
  const { doc } = JSON.parse(readFileSync(resolve(dir, "manifest.json")));
  const id = doc.target.image.split(".")[0];
  if (targets.has(id)) continue;
  const url = "/image/" + id;
  targets.set(id, { url, title: doc.title });
  app.get(url, (_, res) =>
    res.sendFile(resolve(dir, "resource", doc.target.image)),
  );
}
app.use(express.static(process.argv[2] || "public"));
const server = app.use(express.static("public")).listen(0, "127.0.0.1");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try {
  const p = await browser.newPage();
  await p.goto("http://127.0.0.1:" + server.address().port + "/placement.js");
  const totals = {};
  for (const { url, title } of targets.values()) {
    const other = [...targets.values()].find(
      (t) => t.title !== title && ["冠脉血流", "心脏结构"].includes(t.title),
    ).url;
    const stats = await p.evaluate(
      async ([url, other]) => {
        const { Tracker } = await import("/vio-client.js");
        const { Matrix4 } = await import("/lib/three.js");
        const [src, negative] = await Promise.all(
          [url, other].map(async (url) => {
            const im = new Image();
            im.src = url;
            await im.decode();
            return im;
          }),
        );
        const t = new Tracker({ samples: [] }),
          f = 320 / Math.tan(Math.PI / 8);
        const c = document.createElement("canvas");
        c.width = 480;
        c.height = 640;
        const g = c.getContext("2d", { willReadFrequently: true });
        let time = 0,
          random = 124,
          peakError = 0,
          wrong = 0,
          bad = 0;
        const rand = () =>
          ((random = (Math.imul(random, 1664525) + 1013904223) >>> 0) >>> 24) -
          128;
        await t.call({
          init: {
            w: 480,
            h: 640,
            f,
            target: { width: 0.18, left: 0, right: 0, top: 0, bottom: 0 },
            ratio: src.height / src.width,
          },
        });
        async function frame({
          w = 310,
          x = 0,
          a = 0,
          gain = 1,
          bias = 0,
          shade = 0,
          blur = 0,
          cover = 0,
          glare = null,
          seed = false,
          img = src,
        } = {}) {
          g.fillStyle = "#444";
          g.fillRect(0, 0, 480, 640);
          if (img) {
            const h = (w * img.height) / img.width;
            g.save();
            g.translate(240 + x, 320);
            g.rotate((a * Math.PI) / 180);
            g.drawImage(img, -w / 2, -h / 2, w, h);
            if (cover) {
              g.fillStyle = "#995533";
              g.fillRect(-w / 2, -h / 2, w * cover, h);
            }
            if (glare !== null) {
              // Saturated reflection on glossy paper with a soft transition.
              g.translate(w * glare, 0);
              g.scale(w * 0.31, h * 0.48);
              const spot = g.createRadialGradient(0, 0, 0, 0, 0, 1);
              spot.addColorStop(0, "white");
              spot.addColorStop(0.76, "white");
              spot.addColorStop(1, "rgba(255,255,255,0)");
              g.fillStyle = spot;
              g.fillRect(-1, -1, 2, 2);
            }
            g.restore();
          }
          const data = g.getImageData(0, 0, 480, 640).data;
          const gray = new Uint8Array(480 * 640);
          for (let i = 0; i < gray.length; i++) {
            let value = 0;
            const radius = i % 480 >= blur && i % 480 < 480 - blur ? blur : 0;
            for (let j = i - radius; j <= i + radius; j++)
              value +=
                (data[j * 4] + 2 * data[j * 4 + 1] + data[j * 4 + 2]) / 4;
            const light = gain + shade * ((i % 480) / 480 - 0.5);
            gray[i] = Math.max(
              0,
              Math.min(
                255,
                Math.round(
                  (value * light) / (1 + 2 * radius) +
                    bias +
                    (img ? rand() / 40 : 0),
                ),
              ),
            );
          }
          const r = await t.call(
            {
              paper: true,
              time: (time += 55),
              clock: "cam",
              gray,
              seed: seed
                ? new Matrix4().makeTranslation(0, 0, -f / w).elements
                : null,
            },
            [gray.buffer],
          );
          if (seed) {
            if (!r.ok) throw Error("seed");
            return;
          }
          if (img !== src) {
            wrong += Number(!!r.pose);
            return;
          }
          if (!r.pose) return 0;
          const m = r.pose,
            size = -f / m[14],
            err = Math.hypot(size * m[12] - x, size * m[13]),
            roll = (-Math.atan2(m[1], m[0]) * 180) / Math.PI;
          peakError = Math.max(peakError, err);
          if (!(
            err < 12 &&
            Math.abs(roll - a) < 5 &&
            Math.abs(size / w - 1) < 0.09
          )) {
            bad++;
            return 0;
          }
          return 1;
        }
        const counts = {
          dark: 0,
          blur: 0,
          shade: 0,
          cover: 0,
          glare: 0,
          return: 0,
          reverse: 0,
        };
        try {
          for (const [test, setting] of Object.entries({
            dark: { gain: 0.54, bias: 8 },
            blur: { blur: 2 },
            shade: { gain: 0.77, shade: 0.43, bias: 3 },
            cover: { cover: 0.31 },
          })) {
            await frame({ seed: true });
            for (let i = 0; i < 6; i++)
              counts[test] += await frame({ ...setting, x: i * 4 - 7 });
          }
          await frame({ seed: true });
          for (let i = 0; i < 9; i++)
            counts.glare += await frame({
              glare: (i - 4) * 0.055,
              x: i * 3 - 12,
              gain: 0.84,
              bias: 4,
            });
          await frame({ seed: true });
          for (const [x, w, a, gain] of [
            [-130, 420, -20, 0.66],
            [155, 360, 16, 1],
            [-70, 340, 11, 0.57],
          ]) {
            await frame({ img: null });
            for (let i = 0; i < 5; i++)
              counts.return += await frame({ x, w, a, gain, bias: 5 });
          }
          await frame({ seed: true, gain: 0.58, bias: 5 });
          for (let i = 0; i < 6; i++)
            counts.reverse += await frame({ x: i * 3 });
          await frame({ seed: true });
          await frame({ img: null });
          for (let i = 0; i < 8; i++)
            await frame({ img: negative, gain: i < 4 ? 0.62 : 1, x: i * 3 });
          for (let i = 0; i < 5; i++)
            await frame({
              img: negative,
              gain: 0.84,
              bias: 4,
              glare: (i - 2) * 0.08,
              x: i * 3,
            });
          return { ...counts, wrong, bad, peak: +peakError.toFixed(2) };
        } finally {
          t.clear();
        }
      },
      [url, other],
    );
    console.log(title, JSON.stringify(stats));
    for (const k in stats)
      totals[k] =
        k === "peak"
          ? Math.max(totals[k] || 0, stats[k])
          : (totals[k] || 0) + stats[k];
  }
  console.log("TOTAL", targets.size, JSON.stringify(totals));
  if (!process.env.REPORT_ONLY) {
    assert.equal(totals.wrong + totals.bad, 0);
    for (const k of ["dark", "shade", "cover", "blur", "reverse"])
      assert(totals[k] >= 5 * targets.size, k);
    assert(totals.glare >= 8 * targets.size, "glare");
    assert(totals.return >= 12 * targets.size, "return");
  }
} finally {
  await browser.close();
  server.close();
}
