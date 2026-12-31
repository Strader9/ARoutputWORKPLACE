import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
const data = fs.mkdtempSync(os.tmpdir() + "/paper89-");
const svc = spawn(process.execPath, ["server.js"], {
  cwd: "dist/p7/runtime",
  env: { ...process.env, PORT: "18980", DATA_DIR: data, EMPTY_STUDIO: "1" },
  windowsHide: true,
});
svc.stderr.pipe(process.stderr);
const base = "http://127.0.0.1:18980/";
const b = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
const p = await b.newPage({ viewport: { width: 1440, height: 880 } });
function watch(p) {
  p.setDefaultTimeout(18000);
  p.on("pageerror", (e) => console.log("error", e.message.slice(0, 120)));
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 125));
  });
}
watch(p);
try {
  await p.waitForTimeout(950);
  await p.goto(base);
  await p.fill("#title", "地球的宇宙环境");
  await p.setInputFiles("#glbFile", process.argv[2]);
  await p.waitForFunction(() =>
    document.querySelector("#mesh").textContent.includes("太阳系"),
  );
  console.log(await p.locator("#mesh").textContent());
  await p.waitForTimeout(300);
  await p.setInputFiles("#imgFile", "dist/solar-book/notebook-cover-a5.png");
  await p.waitForSelector("#viewport iframe", { timeout: 45000 });
  const child = await (await p.$("#viewport iframe")).contentFrame();
  await child.waitForFunction(() => window.__solar?.ue?.bookPreview?.page);
  await child.waitForFunction(() => __solar.ue.bookPreview.raising);
  await p.waitForTimeout(2400);
  await p.screenshot({ path: "dist/lift90.png" });
  await child.waitForFunction(() => window.__solar.ue.t > 0.2);
  console.log(
    "scene",
    await child.evaluate(() => [
      __solar.ue.t,
      __solar.ue.renderer.info.render.calls,
      innerWidth,
      innerHeight,
    ]),
  );
  assert(await child.evaluate(() => __solar.ue.renderer.info.render.calls > 0));
  await p.screenshot({ path: "dist/lesson90.png" });
  await p.click("#save");
  await p.click("#preview");
  await p.waitForSelector("#modal a");
  const preview = await p.locator("#modal a").first().getAttribute("href");
  console.log("preview", preview);
  await p.click("#close");
  const pub = await b.newPage({ viewport: { width: 390, height: 820 } });
  watch(pub);
  await pub.addInitScript(() => {
    if (!navigator.mediaDevices) return;
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement("canvas");
      c.width = 480;
      c.height = 640;
      const img = new Image();
      img.src = "/testbook.png";
      await img.decode();
      const g = c.getContext("2d");
      setInterval(() => {
        g.fillStyle = "#888";
        g.fillRect(0, 0, 480, 640);
        g.drawImage(img, 60, 65, 360, 510);
      }, 33);
      return c.captureStream(30);
    };
  });
  await pub.route("**/testbook.png", (r) =>
    r.fulfill({ path: "dist/solar-book/notebook-cover-a5.png" }),
  );
  await pub.goto(preview);
  await pub.click("#go");
  await pub.waitForSelector("#stage iframe", { timeout: 30000 });
  console.log("PASS preview");
  await pub.goto("about:blank");
  await p.click("#release");
  await p.waitForSelector("#modal a");
  const url = await p.locator("#modal a").first().getAttribute("href");
  assert(url.includes("/s/"));
  console.log("live", url);
  await pub.goto(url);
  await pub.click("#go");
  await pub.waitForSelector("#stage iframe", { timeout: 28000 });
  const sky = await (await pub.$("#stage iframe")).contentFrame();
  await sky.waitForFunction(() => window.__solar?.ue?.bookPreview?.raising);
  await pub.waitForTimeout(2800);
  await pub.screenshot({ path: "dist/start90.png" });
  await sky.waitForFunction(
    () =>
      window.__solar?.ue?.t > 0.1 && __solar.ue.renderer.info.render.calls > 0,
  );
  await pub.screenshot({ path: "dist/mobile90.png" });
  console.log(
    "PASS published AR",
    await sky.evaluate(() => [
      __solar.ue.t,
      __solar.ue.renderer.info.render.calls,
    ]),
  );

  await sky.click("#play");
  await pub.waitForTimeout(200);
  let day = await sky.evaluate(() => __solar.days);
  await pub.waitForTimeout(400);
  assert.equal(day, await sky.evaluate(() => __solar.days));
  await sky.click("#play");
  await sky.click('[data-object="earth"]', { timeout: 4500 });
  await sky.waitForFunction(() => __solar.ue.tab === "size");
  await sky.click('[data-earth-fact="radius"]', { timeout: 3500 });
  assert(await sky.evaluate(() => __solar.ue.earthSize.radius.visible));
  console.log("PASS tag and earth facts");
  await pub.waitForTimeout(1100);
  await pub.screenshot({ path: "dist/earth90.png" });
  await sky.click("#back");
  await sky.click("#play-original-opening");
  await sky.waitForFunction(() => document.body.classList.contains("opening"));
  await pub.waitForTimeout(2000);
  await pub.screenshot({ path: "dist/flip90.png" });
  await sky.click("#launchSkip", { timeout: 3500 });
  await sky.waitForFunction(() => !document.body.classList.contains("opening"));
  const center = () =>
    sky.evaluate(() => {
      const m = __solar.ue;
      const p = m.project(m.obj.sun.p);
      return [p.x, p.y];
    });
  await pub.waitForTimeout(500);
  const fixed = await center();
  await pub.click("#screen");
  await pub.waitForTimeout(350);
  await pub.screenshot({ path: "dist/orbit90.png" });
  const screen = await center();
  const cdp = await pub.context().newCDPSession(pub);
  const touch = (type, pts) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: pts.map(([x, y], id) => ({ x, y, id })),
    });
  await touch("touchStart", [
    [90, 300],
    [240, 300],
  ]);
  await touch("touchMove", [
    [100, 340],
    [285, 340],
  ]);
  await pub.waitForTimeout(160);
  await touch("touchEnd", []);
  await pub.waitForTimeout(320);
  console.log("zoom", await pub.locator("#sizeReset").textContent());
  await pub.screenshot({ path: "dist/pan90.png" });
  const pan = await center();
  console.log("positions", fixed, screen, pan);
  assert(
    Math.abs(pan[0] - screen[0] - 27.5) < 5 &&
      Math.abs(pan[1] - screen[1] - 40) < 5,
  );
  await pub.click("#fixed");
  await pub.waitForTimeout(350);
  const again = await center();
  console.log("restored", again);
  assert(Math.hypot(again[0] - fixed[0], again[1] - fixed[1]) < 6);
  await pub.click("#play");
  await sky.waitForFunction(() => __solar.ue.bookPreview.raising);
  console.log("PASS playback, Earth, modes and replay");
  const group = await (
    await p.request.post(base + "api/groups", {
      headers: { "x-studio": "1" },
      data: { name: "课件", members: [url.split("/").at(-1)] },
    })
  ).json();
  for (const link of [base + "scan", group.url]) {
    await pub.goto(link);
    await pub.click("#go");
    await pub.waitForSelector("#stage iframe", { timeout: 30000 });
    const live = await (await pub.$("#stage iframe")).contentFrame();
    await live.waitForFunction(
      () =>
        window.__solar?.ue?.t > 0.05 &&
        __solar.ue.renderer.info.render.calls > 0,
    );
    console.log("PASS", link);
  }
  await p.click("#close");
  await p.setInputFiles("#glbFile", {
    name: "panel.html",
    mimeType: "text/html",
    buffer: Buffer.from(
      '<!doctype html><html><body><h1>Page</h1><script>document.body.dataset.ready="yes"<\/script></body></html>',
    ),
  });
  await p.waitForFunction(() =>
    document.querySelector("#mesh").textContent.includes("互动网页"),
  );
  const panel = await (
    await p.waitForSelector("#viewport iframe")
  ).contentFrame();
  await panel.waitForFunction(() => document.body.dataset.ready === "yes");
  assert(
    await panel.evaluate(() => {
      try {
        return !parent.document;
      } catch {
        return true;
      }
    }),
  );
  console.log("PASS generic HTML, sandbox");
} catch (e) {
  for (const context of b.contexts())
    for (const page of context.pages())
      await page.screenshot({ path: "dist/fail90.png" }).catch(() => {});
  console.log(e.message.slice(0, 200));
  console.log(
    await p.evaluate(() =>
      ["status", "mesh", "empty"]
        .map((id) => document.getElementById(id)?.textContent)
        .concat(document.querySelector("output")?.textContent),
    ),
  );
  throw e;
} finally {
  await b.close();
  svc.kill();
}
