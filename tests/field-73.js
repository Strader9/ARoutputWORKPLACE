import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { integrate } from "../public/motion.js";
const {
  instance: { exports: wasm },
} = await WebAssembly.instantiate(fs.readFileSync("public/lib/vio.wasm"));
const series = Array.from({ length: 12 }, (_, i) => ({
  time: i * 10,
  gyro: [0, 0, 1],
  acc: [0, 0, 2],
}));
const d = integrate(wasm, series, 0, 100);
assert(
  Math.abs(d.q[2] - Math.sin(0.05)) < 1e-7 && Math.abs(d.p[2] - 0.01) < 1e-7,
);
assert.equal(integrate(wasm, [series[0], series[11]], 0, 100), null);
assert.equal(integrate(wasm, [], 0, 100), null);
const server = express()
  .use("/ar-p6",express.static("dist/fullscreen")).use(express.static("dist/p61"))
  .listen(18795, "127.0.0.1");
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on("pageerror", console.error);
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
  });
  await page.goto("http://127.0.0.1:18795/ar-p6/?test");
  await page.waitForSelector("#go:enabled");
  assert.equal(await page.locator("#stage:visible").count(), 0);
  assert(!(await page.locator("body").innerText()).includes("峡谷"));
  assert(
    !(await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .some(
          (r) => r.name.includes("/resource/") || r.name.includes("opencv.js"),
        ),
    )),
  );
  await page.screenshot({ path: "tests/home.png" });
  await page.click("#help");
  await page.click("#done");
  await page.click("#homeOrbit");
  await page.click("#homeFixed");
  await page.evaluate(async () => {
    const { doc } = await (await fetch("./manifest.json")).json();
    document.querySelector("footer img").src = "./resource/" + doc.target.image;
    await document.querySelector("footer img").decode();
    const { replay } = await import("./replay.js");
    const c = document.createElement("canvas"),
      r = document.createElement("canvas");
    for (const a of [c, r]) {
      a.width = 480;
      a.height = 640;
    }
    const ctx = c.getContext("2d"),
      draw = await replay(
        r.getContext("2d"),
        document.querySelector("footer img").src,
      );
    let i = 0;
    window.setFrame = (v) => (i = v);
    const g = () => {
      draw(Math.min(25, i));
      ctx.fillStyle = "#888";
      ctx.fillRect(0, 0, 480, 640);
      if (i < 26) ctx.drawImage(r, 0, 0);
      else if (i < 100) {
        const a = ((i - 25) * Math.PI) / 180,
          F = 320 / Math.tan(Math.PI / 8);
        for (let y = -320; y < 320; y++) {
          const srcY = y / (Math.cos(a) - (y * Math.sin(a)) / F),
            k = 1 / (1 + (srcY * Math.sin(a)) / F);
          ctx.drawImage(
            r,
            0,
            320 + srcY,
            480,
            1,
            240 * (1 - k),
            y + 320,
            480 * k,
            1,
          );
        }
      }
      if (i === 101 || i === 102) {
        ctx.drawImage(
          document.querySelector("footer img"),
          i === 101 ? 136 : 153,
          137,
          258,
          365,
        );
      }
      if (i === 12) {
        ctx.fillStyle = "#bf8861";
        ctx.fillRect(0, 180, 125, 260);
      }
    };
    g();
    setInterval(g, 50);
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(20);
    window.DeviceMotionEvent = class {
      static async requestPermission() {
        return "granted";
      }
    };
    window.motion = setInterval(() => {
      const event = new Event("devicemotion");
      Object.assign(event, {
        rotationRate: { alpha: 0, beta: 0, gamma: 0 },
        acceleration: { x: 0, y: 0, z: 0 },
      });
      dispatchEvent(event);
    }, 10);
  });
  await page.click("#go");
  await page.waitForFunction(() => window.sample?.locked);
  console.log("auto lock", await page.evaluate(() => sample.n));
  let inertial = false;
  for (const i of [4, 8, 12, 16, 20, 25, 27, 29, 31, 33, 35, 100, 25]) {
    await page.evaluate((i) => {
      if (i === 25) clearInterval(window.motion);
      setFrame(i);
    }, i);
    await page.waitForTimeout(510);
    const s = await page.evaluate(() => sample);
    console.log(
      i,
      s.n,
      s.x?.toFixed(1),
      s.y?.toFixed(1),
      s.angle?.toFixed(1),
      s.mode,
      s.blocked,
      s.calls,
    );
    if (s.mode === "视觉+惯性") inertial = true;
    if (i === 12) assert(s.blocked > 0);
    if (i === 100) assert(s.calls === 0 && s.paused);
    else {
      assert(s.calls > 0 && Math.hypot(s.x - 240, s.y - 320) < 6);
      if (i === 35) assert(Math.abs(s.angle - 10) < 3);
    }
  }
  assert(inertial);
  for (const [i, x] of [
    [101, 265],
    [102, 282],
  ]) {
    await page.evaluate((i) => setFrame(i), i);
    await page.waitForFunction(
      (x) =>
        sample.via === "识别图" &&
        sample.calls > 0 &&
        Math.abs(sample.x - x) < 4,
      x,
      { timeout: 9000 },
    );
    const m = await page.evaluate(() => sample);
    console.log("image only", m.n, m.x, m.y, m.locked);
    assert(m.locked && m.n === 0);
  }
  await page.evaluate(() => setFrame(25));
  await page.waitForFunction(
    () => sample.locked && sample.n > 16 && sample.calls > 0,
  );

  await page.evaluate(() => setFrame(100));
  await page.waitForFunction(() => sample.paused);
  const before = await page.evaluate(() => sample);
  await page.waitForTimeout(1450);
  const held = await page.evaluate(() => sample);
  assert.equal(held.calls, 0);console.log("occluded seconds",held.time-before.time,held.playing);assert(held.time-before.time>1.15&&held.playing);
  assert.deepEqual(held.pose, before.pose);
  await page.click("#screen");
  await page.waitForFunction(() => sample.placement === "screen");
  const screen = await page.evaluate(() => sample);
  await page.evaluate(() => setFrame(33));
  await page.waitForTimeout(500);
  assert.deepEqual(await page.evaluate(() => sample.pose), screen.pose);
  await page.evaluate(() => {
    window.tilt = (beta, gamma = 0) => {
      const e = new Event("deviceorientation");
      Object.assign(e, { alpha: 0, beta, gamma });
      dispatchEvent(e);
    };
    tilt(0);
  });
  await page.waitForFunction(() => sample.heading === "设备姿态");
  await page.evaluate(() => tilt(30));
  await page.waitForFunction(() => sample.angle > 24);
  const top = await page.evaluate(() => sample);
  console.log("tilt, centre", top.angle, top.center, screen.center);
  assert(Math.abs(top.angle - screen.angle - 30) < 2);
  assert(Math.hypot(...top.center.map((x, i) => x - screen.center[i])) < 1e-6);
  await page.screenshot({ path: "tests/screen.png" });
  await page.click("#zero");
  await page.waitForFunction(() => Math.abs(sample.angle) < 5);
  await page.evaluate(() => tilt(30, 24));
  await page.waitForFunction(() => Math.abs(sample.pose[8]) > 0.25);
  await page.evaluate(() => tilt(30));
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    let n = 0;
    const id = setInterval(() => {
      const e = new Event("devicemotion");
      Object.assign(e, { rotationRate: { alpha: 0, beta: 60, gamma: 0 } });
      dispatchEvent(e);
      if (++n > 28) clearInterval(id);
    }, 16);
  });
  await page.waitForFunction(
    () => sample.heading === "陀螺仪" && sample.angle > 10,
  );
  console.log("gyro-only", await page.evaluate(() => sample.angle));

  await page.click("#fixed");
  await page.waitForFunction(
    () => sample.locked && !sample.paused && sample.placement === "fixed",
  );
  await page.screenshot({ path: "tests/fixed.png" });
  assert.notDeepEqual(await page.evaluate(() => sample.pose), screen.pose);
  await page.click("#reset");
  await page.waitForFunction(() => sample.calls === 0);
  await page.evaluate(() => setFrame(0));
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => sample.calls), 0);
  await page.click("#screen");
  await page.click("#reset");
  await page.waitForFunction(
    () => sample.calls > 0 && sample.placement === "screen",
  );
  await page.evaluate(() => setFrame(100));
  await page.waitForTimeout(600);
  assert(await page.evaluate(() => sample.calls > 0));
  console.log("PASS orbit, animation, switch, cancel, scan in screen mode");
  console.log(
    "PASS static subdirectory / motion / mask / tilt / retain and recover",
  );
} finally {
  await browser.close();
  server.close();
}

