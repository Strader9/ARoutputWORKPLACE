// Optional regression: local extracted 480x640 frames only, no recording is bundled.
import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const folder = process.argv[2];
assert(folder);
const server = express()
  .get("/input/:n", (req, res) => {
    if (!/^\d{3}$/.test(req.params.n)) return res.sendStatus(404);
    res.sendFile(resolve(folder, "p5-" + req.params.n + ".jpg"));
  })
  .use(express.static("dist/p6"))
  .listen(18796, "127.0.0.1");
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
});
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p.on("pageerror", console.error);
  await p.goto("http://127.0.0.1:18796/ar-p6/?test");
  await p.waitForSelector("#go:enabled");
  await p.evaluate(async () => {
    const inputs = await Promise.all(
      Array.from({ length: 172 }, async (_, i) => {
        const img = new Image();
        img.src = "/input/" + String(i + 1).padStart(3, "0");
        await img.decode();
        return img;
      }),
    );
    const v = document.querySelector("video"),
      c = document.createElement("canvas");
    c.width = 480;
    c.height = 640;
    const g = c.getContext("2d");
    g.drawImage(inputs[0], 0, 0);
    setInterval(() => g.drawImage(inputs[0], 0, 0), 100);
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(10);
    // P4 overlay already covers the artwork in frame zero. Supply clear acquisition frames first.
    const { doc } = await (await fetch("./manifest.json")).json();
    const ref = document.querySelector("footer img");
    ref.src = "./resource/" + doc.target.image;
    await ref.decode();
    const scan = document.createElement("canvas");
    scan.width = 480;
    scan.height = 640;
    const scanCtx = scan.getContext("2d");
    scanCtx.fillStyle = "#888";
    scanCtx.fillRect(0, 0, 480, 640);
    scanCtx.drawImage(document.querySelector("footer img"), 110, 136, 260, 368);
    inputs.unshift(...Array(10).fill(scan));
    let i = 0;
    window.results = [];
    const ctx = document
        .querySelector("#frame")
        .getContext("2d", { willReadFrequently: true }),
      draw = ctx.drawImage.bind(ctx);
    ctx.drawImage = (src, ...args) =>
      draw(src === v ? inputs[i] : src, ...args);
    v.requestVideoFrameCallback = (fn) => {
      results.push(sample);
      if (++i < inputs.length) requestAnimationFrame(fn);
    };
  });
  await p.click("#go");
  await p.waitForFunction(() => results.length === 182, null, {
    timeout: 60000,
  });
  const results = await p.evaluate(() => results.slice(10));
  const first = results.findIndex((s) => s.calls > 0);
  console.log({
    first,
    locked: results.findIndex((s) => s.locked),
    held: results.filter((s) => s.paused && s.calls).length,
    drawn: results.filter((s) => s.calls > 0).length,
  });
  assert(
    results.some((s) => s.paused) &&
      results.every((s) => !s.paused || s.calls === 0),
  );
} finally {
  await browser.close();
  server.close();
}
