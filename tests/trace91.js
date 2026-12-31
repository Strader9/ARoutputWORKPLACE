import express from "express";
import { chromium, webkit } from "playwright-core";
import assert from "node:assert/strict";
const before = process.argv.includes("--before");
const app = express();
if (before) app.use(express.static("dist/before91"));
const server = app.use(express.static("public")).listen(18991, "127.0.0.1");
const browser = process.argv.includes("--webkit")
  ? await webkit.launch()
  : await chromium.launch({
      executablePath:
        process.env.CHROME ||
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
      args: ["--enable-unsafe-swiftshader"],
    });
try {
  const page = await browser.newPage();
  await page.route("**/vio-worker.js*", async (r) => {
    const response = await r.fetch();
    await r.fulfill({
      response,
      body: (await response.text()).replace(
        "...processFrame(d)",
        "...processFrame(d), views:table.views?.map(k=>k.map.cloud.size)",
      ),
    });
  });
  await page.goto("http://127.0.0.1:18991/placement.js");
  const result = await page.evaluate(async () => {
    const { Tracker } = await import("/vio-client.js"),
      { Matrix4 } = await import("/lib/three.js");
    const t = new Tracker({ samples: [] }),
      f = 320 / Math.tan(Math.PI / 8);
    await t.call({
      init: {
        w: 480,
        h: 640,
        f,
        ratio: 1.33,
        target: { width: 0.18, left: 0, right: 0, top: 0, bottom: 0 },
      },
    });
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 640;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    let seed = 178,
      frame = 0;
    const rand = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const dots = Array.from({ length: 12500 }, () => [
      rand() * 2150 - 140,
      rand() * 640,
      rand() * 255,
      5 + rand() * 9,
      4 + rand() * 7,
    ]);
    const card = Array.from({ length: 800 }, () => [
      rand() * 244 - 122,
      rand() * 320 - 160,
      rand() * 255,
      6,
      8,
    ]);
    let bench = false;
    function draw(x, show, cover = 0, blur = 0) {
      ctx.fillStyle = "#aaa";
      ctx.fillRect(0, 0, 480, 640);
      const dot = (u, v, c, w, h) => {
        ctx.fillStyle = "rgb(" + [c, c, c] + ")";
        ctx.fillRect(u, v, w, h);
      };
      for (const [u, v, c, w, h] of dots) {
        const px =
          u -
          (x * f) /
            (bench
              ? v < 125
                ? 2.4
                : v > 518
                  ? 4.2
                  : 3
              : [2.5, 3.5, 4.3][Math.floor(v / 120) % 3]);
        if (px > -20 && px < 480) dot(px, v, c, w, h);
      }
      if (show) {
        const cx = 240 - (x * f) / 3;
        dot(cx - 129, 148, 255, 258, 344);
        for (const [u, v, c, w, h] of card) dot(cx + u, 320 + v, c, w, h);
        dot(cx - 129, 148, 105, 258 * cover, 344);
      }
      if (blur) {
        ctx.filter = "blur(" + blur + "px)";
        ctx.drawImage(canvas, 0, 0);
        ctx.filter = "none";
      }
    }
    const pose = (x) => new Matrix4().makeTranslation(-x, 0, -3);
    const run = (lock = null, paper = false, measured = null) =>
      t.frame(
        ctx,
        { time: ++frame * 40, clock: "cam" },
        lock,
        paper,
        !!measured,
        measured,
      );
    draw(0, true);
    await run(pose(0), true);
    await run(pose(0));
    let r;
    for (let i = 1; i <= 14; i++) {
      draw(i * 0.017, true);
      await run(null, true);
      r = await run(null, false, pose(i * 0.017));
    }
    const report = { cloud: r.cloud, partial: [], trip: [], returns: [] };
    for (const cover of [0, 0.35, 0.55, 0.65, 0.75]) {
      draw(0.238, true, cover, 1);
      const partial = await run(null, true);
      report.partial.push([
        cover,
        partial.n,
        partial.pose
          ? +(
              240 +
              (f * partial.pose.elements[12]) / -partial.pose.elements[14]
            ).toFixed(1)
          : null,
      ]);
    }
    report.moving = [];
    for (let i = 1; i <= 10; i++) {
      const x = 0.238 + 0.012 * i;
      draw(x, true, 0.65, 1);
      const p = (await run(null, true)).pose;
      report.moving.push(
        p
          ? +Math.abs(f * (p.elements[12] / -p.elements[14] + x / 3)).toFixed(2)
          : null,
      );
    }
    const check = async (x) => {
      draw(x, false);
      const a = performance.now();
      r = await run();
      times.push(performance.now() - a);
      if (!r.pose) return null;
      return Math.abs(f * (r.pose.elements[12] / -r.pose.elements[14] + x / 3));
    };
    const times = [];
    for (let i = 0; i < 160; i++) {
      const x = 0.238 + 0.024 * i,
        e = await check(x);
      if (i % 20 === 19)
        report.trip.push([
          i + 1,
          e === null ? null : +e.toFixed(1),
          r.views || [],
        ]);
    }
    for (const x of [1.5, 3.45, 0.24]) {
      ctx.fillStyle = "#aaa";
      ctx.fillRect(0, 0, 480, 640);
      const gap = await run();
      if (x === 1.5) {
        report.predict = gap.prediction?.[12];
        for (let i = 0; i < 5; i++) report.expired = !(await run()).prediction;
      }
      let ok = 0;
      for (let j = 1; j <= 22; j++) {
        const e = await check(x);
        if (e !== null && e < 12) {
          ok = j;
          break;
        }
      }
      report.returns.push(ok);
    }
    report.p95 = times.sort((a, b) => a - b)[Math.floor(0.95 * times.length)];
    if (r.atlas) {
      const id = "atlas-test",
        pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
      t.worker.postMessage({ archiveControl: { id } });
      await pause(800);
      const { storage } = await import("/atlas.js");
      const saved = await storage("get", id);
      if (
        !saved.frames.every(
          (f) => f.d instanceof Uint32Array && f.xyz instanceof Float32Array,
        )
      )
        throw Error("archive encoding");
      const fresh = new Tracker({ samples: [] });
      await fresh.call({
        init: {
          w: 480,
          h: 640,
          f,
          ratio: 1.33,
          atlasId: id,
          target: { width: 0.18, left: 0, right: 0, top: 0, bottom: 0 },
        },
      });
      await pause(200);
      draw(0, true);
      await fresh.frame(ctx, { time: 5, clock: "cam" }, pose(0), true);
      await fresh.frame(ctx, { time: 10, clock: "cam" }, pose(0));
      for (let i = 1; i <= 4; i++)
        r = await fresh.frame(
          ctx,
          { time: i * 40 + 10, clock: "cam" },
          null,
          false,
          true,
        );
      report.archive = [saved?.frames.length, r.atlas, r.spatial];
      fresh.clear();
      await storage("delete", id);
      if (await storage("get", id)) throw Error("delete failed");
      const { makeWarp } = await import("/lens.js");
      const warp = makeWarp({ c: [f, f, 0, 0, 0, 0, 0, 0, 0] }, 480, 640);
      if (warp) {
        ctx.fillStyle = "red";
        ctx.fillRect(0, 0, 480, 320);
        ctx.fillStyle = "blue";
        ctx.fillRect(0, 320, 480, 320);
        warp.draw(canvas, ctx);
        if (
          ctx.getImageData(240, 200, 1, 1).data[0] < 245 ||
          ctx.getImageData(240, 430, 1, 1).data[2] < 245
        )
          throw Error("rectification");
        report.warp = true;
        warp.dispose();
      }
    }
    bench = true;
    const { Quaternion } = await import("/lib/three.js");
    for (let i = 0; i <= 15; i++) {
      draw(0.016 * i, i === 0);
      const time = ++frame * 40;
      r = await t.frame(
        ctx,
        {
          time,
          clock: "cam",
          orientation: { q: new Quaternion(), time, kind: "test" },
        },
        i ? null : pose(0),
        false,
        true,
      );
    }
    report.bootstrap = [
      r.estimatedScale,
      r.cloud,
      r.pose?.elements[12],
      r.fused,
    ];
    t.clear();
    return report;
  });
  console.log(JSON.stringify(result));
  if (!before) {
    assert(result.cloud >= 24);
    assert(result.archive?.[1].recoveries && result.archive[2]);
    assert(Math.abs(result.predict + 4.078) < 0.05);
    assert(result.expired);
    const [approx, n, dx, fused] = result.bootstrap;
    assert(approx && n >= 24 && Math.abs(dx + 0.24) < 0.025 && fused);
    assert(result.moving.every((e) => e !== null && e < 2));
    assert(result.returns.every((x) => x > 0 && x <= 4));
    assert(
      result.partial.every(([, n, x]) => n >= 12 && Math.abs(x - 178.71) < 2),
    );
    assert(result.trip.every(([, e]) => e !== null && e < 4));
  }
} finally {
  await browser.close();
  server.close();
}
