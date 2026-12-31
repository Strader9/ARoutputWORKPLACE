import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const app = express();
if (process.argv[2])
  app.get("/recording", (_, res) => res.sendFile(process.argv[2]));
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
    const samples = [];
    const edge = (x) =>
      Uint8Array.from({ length: 120 * 160 }, (_, i) =>
        i % 120 < x ? 15 : 210,
      );
    const shift = imageShift(edge(75), edge(53), new Quaternion());
    if (!shift || Math.abs(shift.x * f + 88) > 1)
      throw Error("missed plain monitor edge");
    const blank = new Uint8Array(120 * 160);
    if (imageShift(blank, blank, new Quaternion()))
      throw Error("invented motion on blank surface");
    const project = (time, first) => {
      const h = { q: new Quaternion(), time, kind: "imu" };
      const flow = capture.capture(cam, time, h);
      p.observe(
        first ? new Matrix4().makeTranslation(0, 0, -3) : null,
        time,
        h,
        true,
        "cam",
        false,
        time,
        true,
        flow,
      );
      const e = p.live?.elements;
      if (!video && !first && p.unverified(time))
        throw Error("continuous verified pan hidden");
      return e
        ? [
            Math.round(240 - (f * e[12]) / e[14]),
            Math.round(320 + (f * e[13]) / e[14]),
          ]
        : null;
    };
    if (video) {
      const v = document.createElement("video");
      v.src = "/recording";
      v.muted = true;
      await new Promise((ok, no) => {
        v.onloadeddata = ok;
        v.onerror = () => no(Error("decode"));
      });
      for (let i = 0; i <= 120; i++) {
        const time = 8 + i / 24;
        await new Promise((ok) => {
          v.onseeked = ok;
          v.currentTime = time;
        });
        c.drawImage(v, 0, 360, 720, 960, 0, 0, 480, 640);
        const xy = project((i * 1000) / 24, !i);
        if (i % 3 === 0) samples.push([time, xy]);
      }
      return samples;
    }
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
    let t = 0;
    for (const [dx, dy] of [
      [-24, 0],
      [0, -32],
      [24, 0],
      [0, 32],
    ]) {
      capture.reset();
      p.clear();
      for (let j = 0; j <= 40; j++) {
        const i = j <= 20 ? j : 40 - j;
        c.drawImage(backdrop, -530 + i * dx, -450 + i * dy);
        const xy = project(t, j === 0);
        t += 40;
        if (
          i > 10 &&
          (!xy || Math.hypot(xy[0] - 240 - i * dx, xy[1] - 320 - i * dy) > 5)
        )
          throw Error("Offscreen translation did not advance with the camera");
        if (j === 20 || j === 40)
          samples.push({ xy, truth: [240 + i * dx, 320 + i * dy] });
      }
    }
    return samples;
  }, !!process.argv[2]);
  console.log(JSON.stringify(result));
  if (!process.argv[2])
    for (const { xy, truth } of result)
      assert(xy && Math.hypot(xy[0] - truth[0], xy[1] - truth[1]) < 5);
} finally {
  await b.close();
  server.close();
}
