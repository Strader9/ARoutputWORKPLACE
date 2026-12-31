import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const server = express()
  .use(express.static("dist/p61"))
  .listen(18983, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  p.on("pageerror", console.error);
  const c = await p.context().newCDPSession(p);
  const url = "http://127.0.0.1:18983/ar-p6/?s=dog";
  async function pinch(a, b) {
    const r = await p.locator("#stage").boundingBox();
    const send = (type, d) =>
      c.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: d
          ? [1, -1].map((sign, id) => ({
              x: r.x + r.width / 2 + sign * d,
              y: r.y + r.height / 2,
              id: id + 1,
            }))
          : [],
      });
    await send("touchStart", a);
    for (let i = 1; i <= 5; i++) await send("touchMove", a + ((b - a) * i) / 5);
    await send("touchEnd");
    await p.waitForTimeout(160);
    const n = parseInt(await p.innerText("#sizeReset"));
    console.log(n);
    assert(Math.abs(n - (100 * b) / a) < 2);
    assert.equal(await p.evaluate(() => visualViewport.scale), 1);
  }
  await p.goto(url);
  await p.click("#manual");
  await p.waitForSelector('#state:text("手动查看")');
  await pinch(36, 72);
  await p.click("#sizeReset");
  assert(await p.isHidden("#sizeReset"));
  await p.goto(url);
  await p.click("#demo");
  await p.waitForFunction(() => window.sample?.index === 80, null, {
    timeout: 45000,
  });
  await p.screenshot({ path: "dist/Dog-100.png" });
  await pinch(40, 64);
  await p.screenshot({ path: "dist/Dog-160.png" });
  await p.click("#screen");
  assert.equal(parseInt(await p.innerText("#sizeReset")), 160);
  await p.click("#sizeReset");
  await pinch(80, 40);
  await p.click("#fixed");
  await p.click("#sizeReset");
  assert(await p.isHidden("#sizeReset"));
  await pinch(40, 80);
  await p.click("#reset");
  assert(await p.isHidden("#sizeReset"));
  console.log("PASS pinch, restore, switch and cancel");
} finally {
  await b.close();
  server.close();
}
