import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const app = express();
const cards = ["flow", "dog", "heart", "sky", "long"].map((id) => {
  const dir = resolve("dist/p61/ar-p6", id);
  const manifest = JSON.parse(readFileSync(dir + "/manifest.json"));
  app.get("/v/" + id + "/manifest", (_, res) => res.json(manifest));
  app.use("/v/" + id + "/resource", express.static(dir + "/resource"));
  return { mind: manifest.doc.target.mind, works: [{ id, title: id }] };
});
const path = "/g/" + "a".repeat(32);
app.get([path, "/scan"], (_, res) =>
  res.sendFile(resolve("public/player.html")),
);
app.get([path + "/catalog", "/scan/catalog"], (_, res) =>
  res.json({ group: "test", cards }),
);
if (process.argv[2]) app.use(express.static(process.argv[2]));
app.use(express.static("public"));
const server = app.listen(0, "127.0.0.1");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const route of [path, "/scan"]) {
    const p = await browser.newPage({
      viewport: { width: 390, height: 820 },
      isMobile: true,
      hasTouch: true,
    });
    const errors = [];
    let modelLoads = 0;
    p.on("request", (r) => {
      if (r.url().endsWith(".glb")) modelLoads++;
    });
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 200));
    });
    await p.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const c = document.createElement("canvas");
        c.width = 480;
        c.height = 640;
        const ctx = c.getContext("2d");
        const scene = document.createElement("canvas");
        scene.width = 480;
        scene.height = 640;
        const background = scene.getContext("2d");
        background.fillStyle = "#888";
        background.fillRect(0, 0, 480, 640);
        let seed = 214;
        const rand = () =>
          (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
        for (let j = 0; j < 2500; j++) {
          background.fillStyle = rand() > 0.5 ? "#eee" : "#222";
          background.fillRect(
            rand() * 480,
            rand() * 640,
            rand() * 9 + 3,
            rand() * 9 + 3,
          );
        }
        let i = 0,
          card;
        window.showCard = async (url) => {
          if (!url) {
            card = null;
            return;
          }
          const image = new Image();
          image.src = url;
          await image.decode();
          card = image;
        };
        const update = () => {
          dispatchEvent(
            Object.assign(new Event("deviceorientation"), {
              alpha: 0,
              beta: 15,
              gamma: 0,
            }),
          );
          ctx.fillStyle = ++i % 2 ? "#aaa" : "#555";
          ctx.fillRect(0, 0, 480, 640);
          if (card && !window.lost) ctx.drawImage(scene, 0, 0);
          if (card) ctx.drawImage(card, 120, 160, 240, 320);
        };
        update();
        setInterval(update, 35);
        const stream = c.captureStream(25);
        window.track = stream.getVideoTracks()[0];
        return stream;
      };
    });
    await p.goto("http://127.0.0.1:" + server.address().port + route + "?test");
    await p.click("#go");
    await p.waitForFunction(
      () => document.querySelector("#state").textContent.includes("寻找识别图"),
      null,
      { timeout: 15000 },
    );
    await p.waitForTimeout(500);
    const state = await p.evaluate(() => window.track.readyState);
    assert.equal(state, "live", "camera stopped while waiting for first card");
    await p.evaluate(() => {
      const ctx = document.querySelector("#frame").getContext("2d");
      window.pixel = () => ctx.getImageData(100, 100, 1, 1).data[0];
      window.first = pixel();
    });
    await p.waitForFunction(() => pixel() !== first, null, { timeout: 3000 });
    assert.deepEqual(errors, []);
    console.log("PASS", route, "five cards, sensor active, preview advancing");
    if (route === path) {
      const { doc } = JSON.parse(
        readFileSync("dist/p61/ar-p6/flow/manifest.json"),
      );
      await p.evaluate(
        (url) => showCard(url),
        "/v/flow/resource/" + doc.target.image,
      );
      await p.waitForFunction(
        () => window.sample?.visible && sample.calls > 0,
        null,
        { timeout: 18000 },
      );
      assert.equal(await p.evaluate(() => window.track.readyState), "live");
      assert.deepEqual(errors, []);
      console.log("PASS first model rendered");
      await p.waitForFunction(() => sample.locked, null, { timeout: 10000 });
      const time = await p.evaluate(() => {
        window.lost = true;
        showCard(null);
        return sample.time;
      });
      await p.waitForFunction(() => sample.paused && !sample.visible, null, {
        timeout: 4000,
      });
      const dog = JSON.parse(readFileSync("dist/p61/ar-p6/dog/manifest.json"));
      await p.evaluate(
        (url) => showCard(url),
        "/v/dog/resource/" + dog.doc.target.image,
      );
      await p.waitForTimeout(950);
      assert(await p.evaluate(() => !sample.visible && sample.locked));
      await p.evaluate(
        (url) => showCard(url),
        "/v/flow/resource/" + doc.target.image,
      );
      await p.waitForFunction(
        () => sample.visible && !sample.paused && sample.via === "图卡定位",
        null,
        { timeout: 5000 },
      );
      assert(await p.evaluate((start) => sample.time > start, time));
      assert.equal(modelLoads, 1);
      console.log(
        "PASS same-card recovery, wrong card rejected, single model request",
      );
    }
    await p.close();
  }
} finally {
  await browser.close();
  server.close();
}
