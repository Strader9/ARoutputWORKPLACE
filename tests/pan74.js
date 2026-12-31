import { chromium } from "playwright-core";
import express from "express";
import assert from "node:assert/strict";
const server = express()
  .use("/ar-p6", express.static("dist/fullscreen"))
  .use(express.static("dist/p61"))
  .listen(18996, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({
    viewport: { width: 390, height: 781 },
    isMobile: true,
    hasTouch: true,
  });
  p.on("pageerror", console.error);
  await p.route("**/ar-p6/?s=dog", async (route) => {
    const r = await route.fetch();
    const body = (await r.text()).replace(
      "boot().catch",
      `window.measure=()=>{
 const v=placement.center.clone().applyMatrix4(root.matrix).project(camera)
 const k=Math.max(innerWidth/w,innerHeight/h)
 return [v.x*w*k/2,-v.y*h*k/2,size,root.matrix.elements.slice(0,12)]
 };boot().catch`,
    );
    await route.fulfill({ response: r, body });
  });
  await p.goto("http://127.0.0.1:18996/ar-p6/?s=dog");
  await p.click("#demo");
  await p.waitForFunction(() => window.sample?.index === 80, null, {
    timeout: 45000,
  });
  const c = await p.context().newCDPSession(p);
  async function move(dx, dy, start = 60, end = 60) {
    for (let i = 0; i <= 6; i++) {
      const u = i / 6;
      await c.send("Input.dispatchTouchEvent", {
        type: i ? "touchMove" : "touchStart",
        touchPoints: [-1, 1].map((sign, id) => ({
          id: id + 1,
          x: innerX + dx * u + sign * (start + (end - start) * u),
          y: innerY + dy * u,
        })),
      });
    }
    await c.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await p.waitForTimeout(180);
  }
  let innerX = 195,
    innerY = 390;
  const pos = () => p.evaluate(() => measure());
  const fixed = await pos();
  await move(36, 55);
  assert.deepEqual(await pos(), fixed);
  await p.click("#screen");
  await p.waitForTimeout(200);
  await move(0, 0, 60, 70);
  const a = await pos();
  await move(44, 105);
  const z = await pos();
  console.log("before/after", a.slice(0, 3), z.slice(0, 3));
  assert(Math.abs(z[0] - a[0] - 44) < 2 && Math.abs(z[1] - a[1] - 105) < 2);
  assert.deepEqual(a.slice(2), z.slice(2));
  await move(-44, -105);
  const back = await pos();
  assert(Math.hypot(back[0] - a[0], back[1] - a[1]) < 2);
  await move(0, 90);
  await p.click("#fixed");
  assert.deepEqual((await pos()).slice(0, 2), fixed.slice(0, 2));
  await p.click("#screen");
  await p.waitForTimeout(200);
  assert(Math.abs((await pos())[1] - a[1] - 90) < 2);
  await p.click("#zero");
  await p.waitForTimeout(200);
  assert(Math.hypot(...(await pos()).slice(0, 2)) < 1);
  assert.equal((await pos())[2], a[2]);
  await p.setViewportSize({ width: 781, height: 390 });
  innerX = 390;
  innerY = 195;
  await p.waitForTimeout(200);
  await move(-80, 46);
  const m = await pos();
  assert(Math.hypot(m[0] + 80, m[1] - 46) < 2);
  console.log("PASS landscape, reset, zoom, mode isolation");
} finally {
  await b.close();
  server.close();
}
