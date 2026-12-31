// A physically consistent sideways camera motion. Neither depth nor pose is supplied to the player.
import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const before = process.argv.includes("--before");
const server = express()
  .use("/ar-p6", express.static(before ? "dist/before77" : "dist/fullscreen"))
  .use(express.static("dist/p61"))
  .listen(18978, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
});
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (m.type() === "warning" || m.type() === "error")
      console.log(m.text().slice(0, 220));
  });
  await p.route("**/ar-p6/vio-client.js*", async (r) => {
    const res = await r.fetch();
    await r.fulfill({
      response: res,
      body: (await res.text()).replace(
        "else p.resolve(data);",
        "else if(window.slow && window.delay) setTimeout(()=>p.resolve(data),42);else p.resolve(data);",
      ),
    });
  });
  await p.route("**/ar-p6/?test", async (r) => {
    const res = await r.fetch();
    await r.fulfill({
      response: res,
      body: (await res.text()).replace(
        "boot().catch",
        `window.measure=()=>{
    window.shots=window.renders=0;window.err=[];window.common=[];let expected=null
    const draw=output.drawImage.bind(output)
    output.drawImage=(...a)=>{draw(...a);shots++;expected=240-truth[Math.round(output.getImageData(4,4,1,1).data[0]/8)]}
    const render=renderer.render.bind(renderer)
    renderer.render=(...a)=>{render(...a);renders++;if(expected!==null && root.visible && shots>10){const p=new T.Vector3().setFromMatrixPosition(root.matrix).project(camera);const d=240-expected,r=(d*3/(320/Math.tan(Math.PI/8))-.255)*.38;const e=Math.hypot(d*Math.cos(r)+240*p.x,d*Math.sin(r)-320*p.y);err.push(e);if(Math.abs(d)<115)common.push(e)}}
    };boot().catch`,
      ),
    });
  });
  await p.goto("http://127.0.0.1:18978/ar-p6/?test");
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
      ctx.save();
      ctx.translate(240, 320);
      ctx.rotate(window.slow ? (x - 0.255) * 0.38 : 0);
      ctx.translate(-240, -320);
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
      ctx.restore();
      if (window.blank) {
        ctx.fillStyle = "#555";
        ctx.fillRect(0, 0, 480, 640);
      }
      window.truth ??= new Array(32);
      const key = (window.index77 = ((window.index77 ?? 0) + 1) % 32);
      truth[key] = (x * F) / 3;
      const shade = key * 8;
      ctx.fillStyle = "rgb(" + [shade, shade, shade].join(",") + ")";
      ctx.fillRect(0, 0, 10, 10);
    };
    let i = 0;
    window.setFrame = (j) => {
      i = j;
    };
    setInterval(
      () =>
        draw(
          0.017 *
            (window.slow
              ? (window.hold ??
                15 +
                  56 * Math.sin((performance.now() - window.startMove) / 940))
              : i),
          !window.slow && i < 13,
        ),
      33,
    );
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
  }, null);
  await p.click("#go");
  await p.waitForFunction(() => window.sample?.locked, null, {
    timeout: 30000,
  });

  for (let i = 1; i <= 15; i++) {
    await p.evaluate((i) => setFrame(i), i);
    await p.waitForTimeout(175);
  }
  console.log(
    await p.evaluate(() => [sample.locked, sample.cloud, sample.via]),
  );
  await p.waitForFunction(() => sample.spatial, null, { timeout: 4000 });
  const result = await p.evaluate(async () => {
    window.slow = true;
    window.startMove = performance.now();
    measure();
    const start = performance.now(),
      seq = sample.seq;
    const xs = [];
    for (let i = 0; i < 123; i++) {
      await new Promise((r) => setTimeout(r, 50));
      xs.push(sample.spatial && sample.calls > 0 ? sample.x : null);
    }
    const sec = (performance.now() - start) / 1000;
    return {
      common: common.reduce((a, b) => a + b, 0) / common.length,
      displayError: err.reduce((a, b) => a + b, 0) / err.length,
      camera: shots / sec,
      render: renders / sec,
      track: (sample.seq - seq) / sec,
      lost: xs.filter((x) => x == null).length,
      min: Math.min(...xs),
      max: Math.max(...xs),
    };
  });
  console.log(before ? "old" : "new", result);
  if (!before) {
    assert(result.camera > 23);
    assert(result.lost < 4);
    assert(result.displayError < 5);
    assert(result.max - result.min > 400);
    await p.evaluate(() => {
      window.hold = 42;
      window.blank = true;
    });
    await p.waitForTimeout(700);
    await p.waitForFunction(() => sample.paused);
    await p.evaluate(() => {
      window.blank = false;
    });
    await p.waitForFunction(
      () => sample.spatial && sample.calls > 0 && sample.x < 80,
      null,
      { timeout: 4000 },
    );
    console.log("restored", await p.evaluate(() => sample.x));
  }
} finally {
  await b.close();
  server.close();
}
