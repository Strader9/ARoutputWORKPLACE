// A physically consistent sideways camera motion. Neither depth nor pose is supplied to the player.
import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const server = express()
  .use("/ar-p6",express.static("dist/fullscreen")).use(express.static("dist/p61"))
  .listen(18960, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
});
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  p.on("pageerror", console.error);
  await p.goto("http://127.0.0.1:18960/ar-p6/?test");
  await p.waitForSelector("#go:enabled");
  await p.evaluate(async () => {
    const { doc } = await (await fetch("./manifest.json")).json();
    const pic = new Image();
    pic.src = "./resource/" + doc.target.image;
    await pic.decode();
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 640;
    const ctx = c.getContext("2d");
    const F = 320 / Math.tan(Math.PI / 8);
    const draw = (x, show) => {
      let seed = 178;
      const rand = () =>
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      ctx.fillStyle = "#555";
      ctx.fillRect(0, 0, 480, 640);
      for (let i = 0; i < 4000; i++) {
        const u = rand() * 730 - 70,
          v = rand() * 640,
          z = [2.5, 3.5, 4.3][Math.floor(v / 120) % 3];
        ctx.fillStyle = "hsl(0 0% " + rand() * 100 + "%)";
        ctx.fillRect(u - (x * F) / z, v, 5 + 9 * rand(), 4 + rand() * 7);
      }
      if (show)
        ctx.drawImage(
          pic,
          240 - ((x + 0.5) * F) / 3,
          320 - ((F / 3) * 764) / 1080,
          F / 3,
          ((F / 3) * 1528) / 1080,
        );
    };
    let i = 0;
    window.setFrame = (j) => {
      i = j;
    };
    setInterval(() => draw(0.017 * i, i < 13), 65);
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(15);
  }, null);
  await p.click("#go");
  await p.waitForFunction(() => window.sample?.locked, null, {
    timeout: 30000,
  });
  const errors = [];
  for (let i = 1; i <= 18; i++) {
    await p.evaluate((i) => setFrame(i), i);
    await p.waitForTimeout(350);
    const s = await p.evaluate(() => sample);
    console.log(i, s.cloud, s.n, s.via, s.x?.toFixed(1), s.rms?.toFixed(2));
    if (i >= 13)
      errors.push(
        s.spatial && s.calls > 0 && s.via === "三维定位"
          ? Math.abs(s.x - (240 - (0.017 * i * 773) / 3))
          : Infinity,
      );
  }
  await p.screenshot({ path: "tests/parallax.png" });
  console.log("max error", Math.max(...errors));
  assert(Math.max(...errors) < 6);
} finally {
  await b.close();
  server.close();
}

