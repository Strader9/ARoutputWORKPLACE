import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const app = express();
if (process.argv[2]) app.use(express.static(process.argv[2]));
const server = app.use(express.static("public")).listen(0, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try {
  const page = await b.newPage();
  await page.goto(
    "http://127.0.0.1:" + server.address().port + "/placement.js",
  );
  const result = await page.evaluate(async (video) => {
    const { PreviewMotion, Placement, imageShift } =
      await import("/placement.js");
    const { Group, Quaternion, Matrix4 } = await import("/lib/three.js");
    const cam = document.createElement("canvas");
    cam.width = 480;
    cam.height = 640;
    const c = cam.getContext("2d", { willReadFrequently: true });
    const capture = new PreviewMotion(),
      p = new Placement(new Group());
    const f = 320 / Math.tan(Math.PI / 8);
    const backdrop = document.createElement("canvas");
    backdrop.width = 1600;
    backdrop.height = 1600;
    const g = backdrop.getContext("2d");
    let seed = 47;
    const random = () =>
      (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 18000; i++) {
      g.fillStyle = "hsl(0 0% " + random() * 100 + "%)";
      g.fillRect(
        random() * 1600,
        random() * 1600,
        random() * 24,
        random() * 24,
      );
    }
    const results = [];
    for (const hz of [15, 24, 30, 60]) {
      p.clear();
      capture.reset();
      const errors = [];
      let previous;
      for (let i = 0; i < 96; i++) {
        const t = (i * 1000) / hz;
        const x = 21.25 * (Math.abs((i % 16) - 8) - 4),
          y = 10.5 * (Math.abs((i % 10) - 5) - 2);
        c.drawImage(backdrop, -530 + x, -450 + y);
        const motion = capture.capture(cam, t, null);
        if (i % 3 === 0) {
          p.observe(
            new Matrix4().makeTranslation((x * 3) / f, (-y * 3) / f, -3),
            t,
            null,
            true,
            "cam",
            false,
            t,
            true,
            motion,
          );
          previous = p.fixed.clone();
        } else {
          const next = p.forFrame({ time: t, clock: "cam" }, null, t, motion);
          if (!p.fixed.equals(previous)) throw Error("preview wrote to map");
          const e = next.elements;
          errors.push(
            Math.hypot((-f * e[12]) / e[14] - x, (f * e[13]) / e[14] - y),
          );
        }
      }
      results.push([
        hz,
        errors.reduce((a, b) => a + b, 0) / errors.length,
        Math.max(...errors),
      ]);
    }
    // A single sighting, then the target is gone. Move the camera over
    // the background through two abrupt auto-exposure transitions.
    const pans = [];
    for (const [dx, dy] of [
      [24, 0],
      [-25, 0],
      [0, 29],
      [0, -28],
    ]) {
      p.clear();
      capture.reset();
      let unverified = 0,
        peak = 0,
        end = 0;
      for (let i = 0; i <= 40; i++) {
        const k = Math.min(i, 40 - i),
          x = k * dx,
          y = k * dy,
          t = i * 40;
        c.fillStyle = "#101010";
        c.fillRect(0, 0, 480, 640);
        c.globalAlpha = i >= 8 && i < 27 ? 0.56 : 1;
        c.drawImage(backdrop, -530 + x, -450 + y);
        c.globalAlpha = 1;
        const motion = capture.capture(cam, t, null);
        p.observe(
          i ? null : new Matrix4().makeTranslation(0, 0, -3),
          t,
          null,
          true,
          "cam",
          false,
          t,
          true,
          motion,
        );
        const e = p.live?.elements;
        if (!e || p.unverified(t)) unverified++;
        end = e
          ? Math.hypot((-f * e[12]) / e[14] - x, (f * e[13]) / e[14] - y)
          : 999;
        peak = Math.max(peak, end);
      }
      pans.push({ dx, dy, unverified, peak, end });
    }
    // Brightness alone must not invent translation or a world anchor.
    capture.reset();
    let stillDrift = 0;
    for (let i = 0; i < 48; i++) {
      c.fillStyle = "#101010";
      c.fillRect(0, 0, 480, 640);
      c.globalAlpha = [1, 0.53, 0.81, 0.66][i % 4];
      c.drawImage(backdrop, -530, -450);
      c.globalAlpha = 1;
      const obs = capture.capture(cam, i * 40, null);
      stillDrift = Math.max(stillDrift, obs.offset.length() * f);
    }
    capture.reset();
    for (let i = 0; i < 8; i++) {
      c.fillStyle = i % 2 ? "#999" : "#444";
      c.fillRect(0, 0, 480, 640);
      const obs = capture.capture(cam, i * 40, null);
      if (Number.isFinite(obs.verifiedAt) || obs.offset.lengthSq())
        throw Error("blank exposure step accepted");
    }
    return { results, pans, stillDrift };
  });
  console.table(result.results);
  console.table(result.pans);
  console.log("stationary drift (px)", result.stillDrift);
  if (!process.env.REPORT_ONLY) {
    assert(result.stillDrift < 1);
    for (const [hz, mean, max] of result.results)
      assert(mean < 4 && max < 12, "late display error at " + hz);
    for (const { unverified, peak, end } of result.pans)
      assert(
        !unverified && peak < 8 && end < 5,
        "lost offscreen path during exposure change",
      );
  }
} finally {
  await b.close();
  server.close();
}
