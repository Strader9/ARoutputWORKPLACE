import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const app = express();
app.get("/favicon.ico", (_, res) => res.sendStatus(204));
const url = process.env.TEST_WORK;
const manifest = await (await fetch(url + "/manifest")).json();
const { doc } = manifest;
const html = await (await fetch(url + "/resource/" + doc.node.model)).text();
app.get("/solar", (_, r) => r.type("html").send(html));
app.get("/scan", (_, r) => r.sendFile(resolve("public/player.html")));
app.get("/scan/catalog", (_, r) =>
  r.json({
    cards: [{ mind: doc.target.mind, works: [{ id: "solar", title: "宇宙" }] }],
  }),
);
app.get("/v/solar/manifest", (_, r) => r.json(manifest));
app.get("/v/solar/resource/" + doc.node.model, (_, r) =>
  r.type("html").send(html),
);
for (const id of [doc.target.image, doc.target.mind]) {
  const bytes = Buffer.from(
    await (await fetch(url + "/resource/" + id)).arrayBuffer(),
  );
  app.get("/v/solar/resource/" + id, (_, r) =>
    r
      .type(id === doc.target.image ? "png" : "application/octet-stream")
      .send(bytes),
  );
}
if (process.argv[2]) app.use(express.static(process.argv[2]));
const server = app.use(express.static("public")).listen(0, "127.0.0.1");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 820 },
    isMobile: true,
    hasTouch: true,
  });
  p.on("pageerror", (e) =>
    console.log(e.message.slice(0, 200), e.stack?.slice(0, 300)),
  );
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 300));
  });
  await p.goto("http://127.0.0.1:" + server.address().port + "/placement.js");
  await p.evaluate(async (doc) => {
    document.body.innerHTML =
      "<canvas style='width:390px;height:820px'></canvas>";
    const { content } = await import("/view.js"),
      T = await import("/lib/three.js");
    const item = await content("/solar", doc);
    const camera = new T.PerspectiveCamera(45, 0.75, 0.01, 100);
    const renderer = { domElement: document.querySelector("canvas") };
    window.events = [];
    addEventListener("message", (e) => {
      if (typeof e.data === "string") events.push(e.data);
    });
    item.prepareHTML(renderer);
    item.object.position.set(0, 0, -3);
    item.object.updateMatrixWorld(true);
    window.show = (visible) => item.syncHTML(renderer, camera, visible);
    window.move = (x, y) => {
      item.object.position.set(x, y, -3);
      item.object.updateMatrixWorld(true);
      show(true);
    };
    window.begin = () => {
      item.beginPlacement();
      item.play("found");
      show(true);
    };
    show(false);
  }, doc);
  await p.waitForTimeout(1100);
  await p.evaluate(() => begin());
  await p.waitForFunction(() => events.includes("lesson-painted"), null, {
    timeout: 8000,
  });
  const c = await (await p.$("iframe")).contentFrame();
  assert(await c.evaluate(() => __solar.ue.renderer.info.render.calls > 0));
  const raising = () =>
    c.evaluate(() =>
      document.querySelector("#stage").hasAttribute("data-book-rising"),
    );
  assert(await raising());
  await p.evaluate(() => move(12, 0));
  assert(await p.locator("iframe").evaluate((f) => f.hidden));
  await p.waitForTimeout(3100);
  await p.evaluate(() => move(0, 0));
  await p.waitForTimeout(200);
  assert(await raising());
  await c.waitForFunction(
    () => !document.querySelector("#stage").hasAttribute("data-book-rising"),
  );
  for (const [x, y] of [
    [0.85, 0],
    [0, -1.1],
    [0, 0],
  ]) {
    await p.evaluate(([x, y]) => move(x, y), [x, y]);
    await p.waitForTimeout(300);
    const point = await c.evaluate(() => {
      const cam = __solar.ue.paperRenderCamera;
      return cam.position.clone().set(0, 0, 0).project(cam).toArray();
    });
    console.log("projected origin", point);
    if (x) assert(point[0] > 0.78);
    if (y) assert(point[1] < -0.75);
    if (!x && !y) assert(Math.hypot(...point.slice(0, 2)) < 0.1);
    assert(!(await raising()));
  }
  console.log("PASS published entrance pause/resume and edge projection");
  await p.goto("http://127.0.0.1:" + server.address().port + "/scan?test");
  await p.evaluate(async (url) => {
    const im = new Image();
    im.src = url;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 640;
    const g = c.getContext("2d");
    navigator.mediaDevices.getUserMedia = async () => {
      setInterval(() => {
        g.fillStyle = "#333";
        g.fillRect(0, 0, 480, 640);
        const w = window.width104 || 310;
        if (!window.away) {
          g.save();
          g.translate(240 + (window.shift104 || 0), 307.5);
          g.rotate(((window.roll116 || 0) * Math.PI) / 180);
          g.drawImage(im, -w / 2, (-w * 175) / 620, w, (w * 175) / 310);
          g.restore();
        }
      }, 50);
      return c.captureStream(20);
    };
  }, "/v/solar/resource/" + doc.target.image);
  await p.click("#go");
  await p.waitForFunction(
    () =>
      window.sample?.visible &&
      document.querySelector("iframe")?.style.visibility === "visible",
    null,
    { timeout: 18000 },
  );
  const lesson = await (await p.$("iframe")).contentFrame();
  await lesson.waitForFunction(
    () =>
      __solar.ue.renderer.info.render.calls > 0 &&
      !document.querySelector("#stage").hasAttribute("data-book-rising"),
  );
  if (process.env.NEAR104) {
    const lost = await p.evaluate(async () => {
      const lost = [];
      for (let i = 0; i <= 48; i++) {
        window.width104 = Math.round(310 * 1.05 ** Math.min(i, 48 - i));
        await new Promise((r) => setTimeout(r, 135));
        if (!sample.visible || document.querySelector("iframe").hidden)
          lost.push([i, sample.source]);
      }
      return lost;
    });
    console.log("zoom gaps", lost);
    assert.equal(lost.length, 0);
  }
  await p.evaluate(() => (window.away = true));
  await p.waitForFunction(() => !sample.visible);
  if (process.env.NEAR104) {
    await p.waitForTimeout(1850);
    await p.evaluate(() => {
      window.shift104 = 235;
      window.away = false;
    });
    await p.waitForFunction(
      () =>
        sample.visible &&
        !sample.paused &&
        document.querySelector("iframe").style.visibility === "visible",
      null,
      { timeout: 4500 },
    );
    const e = await p.evaluate(() => sample.pose);
    console.log("partial return", (-773 * e[12]) / e[14]);
    assert(Math.abs((-773 * e[12]) / e[14] - 235) < 16);
    await p.evaluate(() => (window.shift104 = 0));
  }
  await p.evaluate(() => (window.away = false));
  await p.waitForFunction(() => sample.visible && !sample.paused, null, {
    timeout: 8000,
  });
  if (process.env.ANGLE116) {
    await p.evaluate(() => (window.away = true));
    await p.waitForFunction(() => !sample.visible, null, { timeout: 6500 });
    await p.evaluate(() => {
      window.shift104 = -145;
      window.width104 = 465;
      window.roll116 = 25;
      window.away = false;
    });
    await p.waitForFunction(
      () => {
        const m = sample.pose;
        if (!sample.visible || sample.paused || !m) return false;
        const angle = (-Math.atan2(m[1], m[0]) * 180) / Math.PI;
        return (
          document.querySelector("iframe").style.visibility === "visible" &&
          Math.abs((-773 * m[12]) / m[14] + 145) < 16 &&
          Math.abs(angle - 25) < 5
        );
      },
      null,
      { timeout: 4500 },
    );
    assert.equal(await (await p.$("iframe")).contentFrame(), lesson);
    console.log("PASS partial rotated return with 1.5x magnification");
  }
  assert(
    await lesson.evaluate(
      () => !document.querySelector("#stage").hasAttribute("data-book-rising"),
    ),
  );
  console.log("PASS published card scan, loss and return, same lesson");
} finally {
  await browser.close();
  server.close();
}
