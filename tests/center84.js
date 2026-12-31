import express from "express";
import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
const old = process.argv.includes("--before");
const base = "http://127.0.0.1:18984";
const app = express();
app.get("/v/test", (_, res) =>
  res.type("html").send(fs.readFileSync("public/player.html", "utf8")),
);
app.get("/v/test/manifest", (_, res) =>
  res.sendFile("dist/p61/ar-p6/flow/manifest.json", { root: process.cwd() }),
);
app.use("/v/test/resource", express.static("dist/p61/ar-p6/flow/resource"));
if (old)
  app.get(
    ["/app.js", "/placement.js", "/vio-client.js", "/vio-worker.js"],
    (q, r) => r.sendFile("dist/before84" + q.path, { root: process.cwd() }),
  );
const server = app.use(express.static("public")).listen(18984, "127.0.0.1");
const b = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({ viewport: { width: 390, height: 840 } });
  p.on("pageerror", console.error);
  await p.route("**/app.js", async (r) => {
    const res = await r.fetch();
    await r.fulfill({
      response: res,
      body:
        (await res.text()) +
        `
window.measure84=()=>{
 const render=renderer.render.bind(renderer);
 window.errors=[];
 renderer.render=(...a)=>{
   render(...a);
   if(!root.visible){errors.push(null);return}
   const X=item.restCenter.clone().applyMatrix4(item.object.matrixWorld).project(camera);
   const actualX=(X.x+1)*240, actualY=(1-X.y)*320;
   const targetX=output.getImageData(5,5,1,1).data[0]+112;
   errors.push(Math.hypot(actualX-targetX,actualY-320))
 }
}`,
    });
  });
  await p.goto(base + "/v/test?test");
  await p.evaluate(async () => {
    const img = new Image();
    img.src =
      "/v/test/resource/" +
      (await (await fetch("/v/test/manifest")).json()).doc.target.image;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 640;
    const c = canvas.getContext("2d"),
      f = 320 / Math.tan(Math.PI / 8);
    window.yaw = 0;
    const paint = () => {
      let angle = window.yaw;
      const shift = window.moving
        ? Math.round(54 * Math.sin(performance.now() / 420))
        : 0;
      c.fillStyle = "#dadada";
      c.fillRect(0, 0, 480, 640);
      const project = (x) => {
        const depth = 2.65 + x * Math.sin(angle);
        return [
          240 + shift + (f * x * Math.cos(angle)) / depth,
          (f * 4) / 3 / depth,
        ];
      };
      for (let j = 0; j < 300; j++) {
        const [x, h] = project(j / 300 - 0.5),
          [x2] = project((j + 1) / 300 - 0.5);
        c.drawImage(img, j * 3, 0, 3, 1200, x, 320 - h / 2, x2 - x + 0.6, h);
      }
      c.fillStyle =
        "rgb(" + [128 + shift, 128 + shift, 128 + shift].join(",") + ")";
      c.fillRect(0, 0, 12, 12);
    };
    paint();
    setInterval(paint, 33);
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(30);
  });
  await p.click("#go");
  await p.waitForFunction(() => window.sample?.pose, null, { timeout: 14000 });
  await p.evaluate(() => measure84());
  for (const angle of [0, 25, 42]) {
    await p.evaluate(async (angle) => {
      const initial = yaw;
      for (let k = 1; k <= 20; k++) {
        window.yaw = initial + (((angle * Math.PI) / 180 - initial) * k) / 20;
        await new Promise((r) => setTimeout(r, 40));
      }
      window.errors = [];
    }, angle);
    await p.waitForTimeout(1000);
    console.log(
      old ? "P83" : "P84",
      angle,
      await p.evaluate(() => [
        sample.via,
        errors.length,
        errors.filter((x) => x === null).length,
        errors.at(-1),
      ]),
    );
  }
  await p.evaluate(() => {
    window.moving = true;
    window.errors = [];
  });
  await p.waitForTimeout(4800);
  const stats = await p.evaluate(() => {
    let ok = errors.filter(Number.isFinite);
    return {
      visible: ok.length,
      total: errors.length,
      mean: ok.reduce((s, x) => s + x, 0) / ok.length,
    };
  });
  console.log(stats);
  if (!old) assert(stats.visible > 100 && stats.mean < 10);
} finally {
  await b.close();
  server.close();
}
