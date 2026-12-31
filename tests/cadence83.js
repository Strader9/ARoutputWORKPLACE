// A physically consistent sideways camera motion. Neither depth nor pose is supplied to the player.
import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const before = process.argv.includes("--before");
const server = express()
  .use("/ar-p6", express.static(before ? "dist/before83" : "dist/fullscreen"))
  .use(express.static("dist/p61"))
  .listen(18961, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
});
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  p.on("pageerror", console.error);
  await p.route("**/ar-p6/vio-client.js*", async (r) => {
    const res = await r.fetch();
    await r.fulfill({
      response: res,
      body: (await res.text()).replace(
        "else p.resolve(data);",
        "else if(window.slow) setTimeout(()=>p.resolve(data),42);else p.resolve(data);",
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
    window.shots=window.renders=0;window.gaps=[];let shotAt=performance.now();window.err=[];let expected=null
    const draw=output.drawImage.bind(output)
    output.drawImage=(...a)=>{draw(...a);shots++;gaps.push(performance.now()-shotAt);shotAt=performance.now();expected=240-output.getImageData(4,4,1,1).data[0]/2}
    const render=renderer.render.bind(renderer)
    renderer.render=(...a)=>{render(...a);renders++;if(expected!==null && root.visible && shots>10){const p=new T.Vector3().setFromMatrixPosition(root.matrix).project(camera);err.push(Math.abs(240+240*p.x-expected))}}
    };boot().catch`,
      ),
    });
  });
  if (process.argv.includes("--legacy"))
    await p.addInitScript(() => {
      window.createImageBitmap = undefined;
    });
  if (process.argv.includes("--reject-xr"))
    await p.addInitScript(() => {
      Object.defineProperty(navigator, "xr", {
        value: {
          isSessionSupported: async () => true,
          requestSession: async () => {
            window.rejectedXR = true;
            throw new DOMException("Unsupported", "NotSupportedError");
          },
        },
      });
    });
  await p.goto("http://127.0.0.1:18961/ar-p6/?test");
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
      const shade = Math.round((x * F * 2) / 3);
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
            (window.slow ? 15 + 5 * Math.sin(performance.now() / 360) : i),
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
  if (process.argv.includes("--reject-xr")) {
    await p.click("#spatialEntry");
    await p.waitForFunction(
      () =>
        window.rejectedXR &&
        document.querySelector("video").srcObject?.active &&
        !document.querySelector("#spatialEntry").hidden &&
        sample.locked,
    );
    console.log("PASS rejected XR session returned to scanning");
  }

  for (let i = 1; i <= 15; i++) {
    await p.evaluate((i) => setFrame(i), i);
    await p.waitForTimeout(175);
  }
  await p.waitForFunction(() => sample.spatial);
  const result = await p.evaluate(async () => {
    window.slow = true;
    measure();
    const start = performance.now(),
      seq = sample.seq;
    const xs = [];
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 50));
      xs.push(sample.spatial && sample.calls > 0 ? sample.x : null);
    }
    const sec = (performance.now() - start) / 1000;
    return {
      displayError: err.reduce((a, b) => a + b, 0) / err.length,
      camera: shots / sec,
      p95: gaps.sort((a, b) => a - b)[Math.floor(0.95 * gaps.length)],
      maxGap: gaps.at(-1),
      render: renders / sec,
      track: (sample.seq - seq) / sec,
      lost: xs.filter((x) => x == null).length,
      min: Math.min(...xs),
      max: Math.max(...xs),
    };
  });
  console.log(before ? "old" : "new", result);
  if (!before) {
    assert(result.camera > result.track * 1.3);
    assert(result.lost < 4);
    assert(result.displayError < 5);
    assert(result.max - result.min > 30);
  }
} finally {
  await b.close();
  server.close();
}
