// Offline fixture directories contain manifest.json and resource/ from a release.
// Serve one work at a time, including releases sharing the very same target.
import express from "express";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const app = express();
let current;
const dirs = process.argv.slice(2);
if (!dirs.length)
  dirs.push(
    "dist/ar-canyon",
    "dist/p6/ar-p6/dog",
    ...["flow", "dog", "heart", "sky", "long", "."].map(
      (id) => "dist/p61/ar-p6/" + id,
    ),
  );
app.use("/v/item/resource", (req, res, next) => current.send(req, res, next));
app.get("/v/item/manifest", (_, r) => r.json(current.manifest));
app.get("/scan", (_, r) => r.sendFile(resolve("public/player.html")));
app.get("/scan/catalog", (_, r) =>
  r.json({
    cards: [
      {
        mind: current.manifest.doc.target.mind,
        works: [{ id: "item", title: current.manifest.doc.title }],
      },
    ],
  }),
);
app.get("/other", (_, r) => r.sendFile(resolve(current.other)));
const server = app
  .use(express.static(process.env.TEST_READER || "public"))
  .listen(0, "127.0.0.1");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const dir of dirs) {
    const manifest = JSON.parse(readFileSync(resolve(dir, "manifest.json")));
    const { doc } = manifest;
    const other = doc.target.image.startsWith("af00ee")
      ? "cards/flow.jpg"
      : "cards/heart.jpg";
    current = {
      manifest,
      other,
      send: express.static(resolve(dir, "resource")),
    };
    const p = await browser.newPage({
      viewport: { width: 390, height: 820 },
      isMobile: true,
      hasTouch: true,
    });
    let phase = "start",
      loads = 0;
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (r.url().endsWith("/" + doc.node.model)) loads++;
    });
    try {
      await p.goto("http://127.0.0.1:" + server.address().port + "/scan?test");
      await p.evaluate(async (src) => {
        const ims = await Promise.all(
          [src, "/other"].map(async (url) => {
            const im = new Image();
            im.src = url;
            await im.decode();
            return im;
          }),
        );
        const c = document.createElement("canvas");
        c.width = 480;
        c.height = 640;
        const g = c.getContext("2d");
        window.cam = { img: 0, w: 310, x: 0, angle: 0 };
        navigator.mediaDevices.getUserMedia = async () => {
          setInterval(() => {
            const { img, w, x, angle } = cam;
            g.fillStyle = "#333";
            g.fillRect(0, 0, 480, 640);
            if (img < 0) return;
            const im = ims[img],
              h = (w * im.height) / im.width;
            g.save();
            g.translate(240 + x, 320);
            g.rotate((angle * Math.PI) / 180);
            g.drawImage(im, -w / 2, -h / 2, w, h);
            if (img === 0 && cam.glare !== undefined) {
              g.translate(cam.glare * w, 0);
              g.scale(0.26 * w, 0.43 * h);
              const glow = g.createRadialGradient(0, 0, 0, 0, 0, 1);
              glow.addColorStop(0, "white");
              glow.addColorStop(0.75, "white");
              glow.addColorStop(1, "rgba(255,255,255,0)");
              g.fillStyle = glow;
              g.fillRect(-1, -1, 2, 2);
            }
            g.restore();
            if (cam.dim) {
              g.fillStyle = "rgba(16,16,16,0.44)";
              g.fillRect(0, 0, 480, 640);
            }
          }, 50);
          return c.captureStream(20);
        };
      }, "/v/item/resource/" + doc.target.image);
      await p.click("#go");
      await p.waitForFunction(
        () => window.sample?.visible && sample.calls > 0,
        null,
        { timeout: 22000 },
      );
      const frame = await p.$("iframe");
      const lesson = await frame?.contentFrame();
      if (lesson) {
        await p.waitForFunction(() => {
          const el = document.querySelector("iframe");
          return !el.hidden && getComputedStyle(el).visibility === "visible";
        });
        await lesson.waitForFunction(
          () => !document.querySelector("[data-book-rising]"),
          null,
          { timeout: 8000 },
        );
        await lesson.evaluate(() => {
          window.restarted = false;
          new MutationObserver(() => {
            if (document.querySelector("[data-book-rising]"))
              window.restarted = true;
          }).observe(document, {
            subtree: true,
            attributes: true,
            attributeFilter: ["data-book-rising"],
          });
        });
      }
      await p.waitForTimeout(450);
      phase = "zoom";
      const gaps = await p.evaluate(
        async ([varyExposure, stress]) => {
          const lost = [];
          for (let i = 1; i <= 32; i++) {
            cam.dim = varyExposure && ((i >= 4 && i <= 13) || i >= 22);
            if (stress)
              cam.glare = i >= 5 && i <= 12 ? 0.045 * (i - 8) : undefined;
            cam.w = Math.round(310 * 1.05 ** Math.min(i, 32 - i));
            await new Promise((ok) => setTimeout(ok, 145));
            if (!sample.visible || document.querySelector("iframe")?.hidden)
              lost.push(i);
          }
          return lost;
        },
        [!!process.env.EXPOSURE117, !!process.env.STRESS118],
      );
      phase = "away";
      const clock = await p.evaluate(() => {
        cam.img = -1;
        return sample.time;
      });
      await p.waitForFunction(() => !sample.visible, null, { timeout: 5500 });
      phase = "other";
      const wrong = await p.evaluate(async () => {
        cam.img = 1;
        const start = performance.now();
        do {
          await new Promise(requestAnimationFrame);
          if (sample.visible) return true;
        } while (performance.now() - start < 1200);
        return false;
      });
      await p.evaluate(() => (cam.img = -1));
      await p.waitForTimeout(650);
      phase = "rotated return";
      await p.evaluate(() =>
        Object.assign(cam, { img: 0, x: -140, w: 450, angle: 22 }),
      );
      await p.waitForFunction(
        () => {
          const m = sample.pose;
          return (
            sample.visible &&
            !sample.paused &&
            m &&
            Math.abs((-773 * m[12]) / m[14] + 140) < 18 &&
            Math.abs((-Math.atan2(m[1], m[0]) * 180) / Math.PI - 22) < 5
          );
        },
        null,
        { timeout: 6500 },
      );
      await p.waitForTimeout(300);
      if (lesson) {
        assert.equal(await (await p.$("iframe")).contentFrame(), lesson);
        await p.waitForFunction(
          () => {
            const el = document.querySelector("iframe");
            return !el.hidden && getComputedStyle(el).visibility === "visible";
          },
          null,
          { timeout: 2500 },
        );
        assert(
          await lesson.evaluate(
            () =>
              window.restarted === false &&
              !document.querySelector("[data-book-rising]"),
          ),
        );
      }
      const end = await p.evaluate(() => sample.time);
      console.log(doc.title, {
        loads,
        wrong,
        gaps,
        clock: [clock, end],
        errors,
      });
      assert.equal(loads, 1);
      assert(!wrong);
      assert.equal(gaps.length, 0);
      assert(end >= clock);
      assert.deepEqual(errors, []);
    } catch (e) {
      process.exitCode = 1;
      console.log(
        "FAIL",
        doc.title,
        phase,
        e.message.slice(0, 120),
        loads,
        errors,
        await p.evaluate(() => [
          document.querySelector("#state")?.textContent,
          window.sample?.visible,
          window.sample?.via,
          window.sample?.pose?.slice(12),
        ]),
      );
    } finally {
      await p.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
