import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
const data = fs.mkdtempSync(os.tmpdir() + "/paper89-");
const svc = spawn(process.execPath, ["server.js"], {
  cwd: "dist/p7/runtime",
  env: { ...process.env, PORT: "18979", DATA_DIR: data, EMPTY_STUDIO: "1" },
  windowsHide: true,
});
svc.stderr.pipe(process.stderr);
const base = "http://127.0.0.1:18979/";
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
  await p.click("#animate");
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
  await p.screenshot({ path: "dist/lesson89.png" });
  await p.click("#save");
  await p.click("#preview");
  await p.waitForSelector("#modal a");
  const preview = await p.locator("#modal a").first().getAttribute("href");
  console.log("preview", preview);
  await p.click("#close");
  const pub = await b.newPage({ viewport: { width: 390, height: 820 } });
  watch(pub);
  await pub.addInitScript(() => {
    if(!navigator.mediaDevices)return;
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
  await pub.goto(preview);await pub.click("#go");
  await pub.waitForSelector("#stage iframe",{timeout:30000});
  console.log("PASS preview");await pub.goto("about:blank");
  await p.click("#release");
  await p.waitForSelector("#modal a");
  const url = await p.locator("#modal a").first().getAttribute("href");
  assert(url.includes("/s/"));
  console.log("live", url);
  await pub.goto(url);
  await pub.click("#go");
  await pub.waitForSelector("#stage iframe", { timeout: 28000 });
  const sky = await (await pub.$("#stage iframe")).contentFrame();
  await sky.waitForFunction(
    () =>
      window.__solar?.ue?.t > 0.1 && __solar.ue.renderer.info.render.calls > 0,
  );
  await pub.screenshot({ path: "dist/lesson-mobile.png" });
  console.log(
    "PASS published AR",
    await sky.evaluate(() => [
      __solar.ue.t,
      __solar.ue.renderer.info.render.calls,
    ]),
  );
  await pub.getByText("打开课件 ↗").click();
  await pub.waitForSelector("dialog[open] iframe");
  const full = await (await pub.$("dialog[open] iframe")).contentFrame();
  await full.waitForFunction(() => !!window.__solar?.ue);
  await pub.getByText("返回 AR").click();
  console.log("PASS return");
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
