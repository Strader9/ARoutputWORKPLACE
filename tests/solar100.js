import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const app = express();
app.get("/favicon.ico", (_, r) => r.sendStatus(204));
app.get("/fixture", (_, r) =>
  r.sendFile(resolve("dist/p61/ar-p6/flow/manifest.json")),
);
app.get("/solar", (_, r) =>
  r.sendFile(resolve("dist/solar-book/local-preview.html")),
);
if (process.argv[2]) app.use(express.static(process.argv[2]));
const server = app.use(express.static("public")).listen(0, "127.0.0.1");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 820 } });
  page.on("pageerror", (e) => console.log("error", e.message.slice(0, 140)));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 140));
  });
  await page.goto(
    "http://127.0.0.1:" + server.address().port + "/placement.js",
  );
  await page.evaluate(async () => {
    document.body.innerHTML =
      "<canvas style='width:390px;height:820px'></canvas>";
    const { content } = await import("/view.js"),
      T = await import("/lib/three.js");
    const { doc } = await (await fetch("/fixture")).json();
    doc.node.tracks = ["found", "locked"].map((trigger) => ({
      clip: "行星运动",
      trigger,
      speed: 1,
      loops: 0,
    }));
    const item = await content("/solar", doc);
    const camera = new T.PerspectiveCamera(45, 0.75, 0.01, 100);
    const renderer = { domElement: document.querySelector("canvas") };
    item.prepareHTML(renderer);
    item.object.position.set(0, 0, -3);
    item.object.updateMatrixWorld(true);
    window.events = [];
    addEventListener("message", (e) => {
      if (e.data?.type === "paper-frame") return;
      if (typeof e.data === "string") events.push(e.data);
    });
    window.show = (visible) => item.syncHTML(renderer, camera, visible);
    window.move = (x) => {
      item.object.position.x = x;
      item.object.updateMatrixWorld(true);
      show(true);
    };
    window.begin = () => {
      item.beginPlacement();
      item.play("found");
      show(true);
    };
    window.lock = () => {
      item.play("locked");
      show(true);
    };
  });
  await page.waitForFunction(() => events.includes("lesson-ready"), null, {
    timeout: 15000,
  });
  const child = await (await page.$("iframe")).contentFrame();
  assert.equal(
    await page.locator("iframe").evaluate((f) => f.style.visibility),
    "hidden",
  );
  await page.evaluate(() => begin());
  await page.waitForFunction(() => events.includes("lesson-painted"));
  await child.waitForFunction(() => __solar.ue.bookPreview.raising);
  await page.waitForTimeout(800);
  await page.evaluate(() => move(20));
  assert(await page.locator("iframe").evaluate((f) => f.hidden));
  await page.waitForTimeout(750);
  assert(await child.evaluate(() => __solar.ue.bookPreview.raising));
  await page.evaluate(() => move(0));
  assert(!(await page.locator("iframe").evaluate((f) => f.hidden)));
  await child.waitForFunction(() => !__solar.ue.bookPreview.raising, null, {
    timeout: 22000,
  });
  await page.evaluate(() => lock());
  await page.waitForTimeout(400);
  assert(!(await child.evaluate(() => __solar.ue.bookPreview.raising)));
  await page.evaluate(() => begin());
  await child.waitForFunction(() => __solar.ue.bookPreview.raising);
  assert.equal(await page.locator("iframe").count(), 1);
  console.log(
    "PASS prepared hidden, first paint, hide/resume, no lock replay, fresh placement",
  );
} finally {
  await browser.close();
  server.close();
}
