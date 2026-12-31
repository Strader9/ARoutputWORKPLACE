// A physically consistent sideways camera motion. Neither depth nor pose is supplied to the player.
import express from "express";
import { chromium, webkit } from "playwright-core";
import assert from "node:assert/strict";
const before = process.argv.includes("--before");
const server = express()
  .use("/ar-p6", express.static(before ? "dist/before85" : "dist/fullscreen"))
  .use(express.static("dist/p61"))
  .listen(18986, "127.0.0.1");
const b = process.argv.includes("--webkit")
  ? await webkit.launch()
  : await chromium.launch({
      executablePath:
        process.env.CHROME ||
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
      args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
    });
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  if (process.argv.includes("--webkit"))
    await p.addInitScript(() =>
      Object.defineProperty(navigator, "userAgent", {
        value: "iPhone MicroMessenger",
      }),
    );
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (m.type() === "warning" || m.type() === "error")
      console.log(m.text().slice(0, 220));
  });
  await p.route("**/ar-p6/?test", async (r) => {
    const res = await r.fetch();
    await r.fulfill({
      response: res,
      body: (await res.text())
        .replace('get("s") || "canyon"', 'get("s") || "flow"')
        .replace(
          "boot().catch",
          `window.measure=()=>{
    const original=item, initialMixer=mixer, originalMap=table.map;
    window.restarts=0;
    const play=item.play.bind(item);
    item.play=(...args)=>{window.restarts++;return play(...args)};
    window.samePlacement=()=>original===item&&initialMixer===mixer&&table.map===originalMap&&!window.restarts;
    window.shots=window.renders=0;window.start=performance.now()
    const draw=output.drawImage.bind(output)
    output.drawImage=(...a)=>{draw(...a);shots++}
    const render=renderer.render.bind(renderer)
    renderer.render=(...a)=>{render(...a);renders++}
    };boot().catch`,
        ),
    });
  });
  await p.goto("http://127.0.0.1:18986/ar-p6/?test");
  await p.waitForSelector("#go:enabled");
  const weak = process.argv.includes("--weak");
  const plain = process.argv.includes("--plain");
  await p.evaluate(
    async ({ weak, plain }) => {
      const { doc } = await (await fetch("./flow/manifest.json")).json();
      const pic = new Image();
      pic.src = "./flow/resource/" + doc.target.image;
      await pic.decode();
      const c = document.createElement("canvas");
      c.width = 480;
      c.height = 640;
      const ctx = c.getContext("2d");
      const F = 320 / Math.tan(Math.PI / 8);
      const draw = (x, show) => {
        let seed = window.blank ? 6321 : 178;
        const rand = () =>
          (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
        ctx.fillStyle = "#ddd";
        ctx.fillRect(0, 0, 480, 640);
        ctx.save();
        ctx.translate(240, 320);
        ctx.rotate(window.roll || 0);
        ctx.translate(-240, -320);
        if (weak) {
          if (!plain)
            for (const [a, b, l] of [
              [44, 65, 5],
              [139, 56, 9],
              [307, 56, 5],
              [417, 62, 8],
              [59, 192, 6],
              [430, 214, 6],
              [49, 410, 8],
              [410, 425, 7],
              [56, 561, 8],
              [170, 573, 5],
              [318, 569, 8],
              [428, 552, 5],
            ]) {
              ctx.fillStyle = "rgb(213,213,213)";
              ctx.fillRect(a - (x * F) / 3, b, l, l);
            }
        } else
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
            320 - ((F / 3) * 600) / 900,
            F / 3,
            ((F / 3) * 1200) / 900,
          );
        ctx.restore();
        if (window.returnCard) {
          const width = window.cardSize,
            left = window.center - width / 2;
          ctx.fillStyle = "#ddd";
          if (window.blank) ctx.fillRect(0, 0, 480, 640);
          ctx.drawImage(
            pic,
            left,
            320 - (width * 2) / 3,
            width,
            (width * 4) / 3,
          );
        }
        if (window.blank && weak) {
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
      if (!navigator.mediaDevices || !c.captureStream) {
        // Desktop WebKit without capture services: present the same synthetic
        // camera surface at the video element boundary.
        const video = document.querySelector("video");
        Object.defineProperty(navigator, "mediaDevices", {
          configurable: true,
          value: { getUserMedia: async () => ({ getTracks: () => [] }) },
        });
        Object.defineProperties(video, {
          srcObject: { value: null, writable: true },
          play: { value: async () => {} },
          readyState: { value: 4 },
          videoWidth: { value: 480 },
          videoHeight: { value: 640 },
          requestVideoFrameCallback: {
            value: (cb) =>
              setTimeout(
                () =>
                  cb(performance.now(), {
                    mediaTime: performance.now() / 1000,
                  }),
                33,
              ),
          },
        });
        const drawImage = CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage = function (src, ...args) {
          return drawImage.call(this, src === video ? c : src, ...args);
        };
      } else
        navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
    },
    { weak, plain },
  );
  if (plain)
    await p.evaluate(() => {
      window.turn = 0;
      setInterval(() => {
        const e = new Event("deviceorientation");
        Object.assign(e, { alpha: 0, beta: 0, gamma: window.turn });
        dispatchEvent(e);
      }, 16);
    });
  if (process.argv.includes("--imu"))
    await p.evaluate(() => {
      setInterval(() => {
        const e = new Event("devicemotion");
        Object.assign(e, {
          rotationRate: { alpha: 0.08, beta: 0.3, gamma: -0.12 },
          acceleration: { x: 0.05, y: -0.02, z: 0.01 },
        });
        dispatchEvent(e);
      }, 12);
    });
  await p.click("#go");

  await p.waitForFunction(
    () => window.sample?.stable >= 3 || window.sample?.locked,
    null,
    { timeout: 20000 },
  );
  await p.waitForTimeout(1600);
  console.log(
    "initial",
    await p.evaluate(() => [sample.locked, sample.n, sample.x, sample.via]),
  );
  if (process.argv.includes("--immediate")) {
    await p.waitForFunction(() => sample.locked);
    const start = await p.evaluate(() => [sample.x, sample.time]);
    await p.evaluate(() => {
      window.slow = true;
      window.hold = 0;
    });
    await p.waitForTimeout(700);
    const still = await p.evaluate(() => [sample.x, sample.time, sample.calls]);
    console.log("instant removal", start, still);
    assert(
      still[2] > 0 && Math.abs(still[0] - start[0]) < 3 && still[1] > start[1],
    );
    await p.evaluate(() => {
      window.returnCard = true;
      window.center = 322;
      window.cardSize = 210;
    });
    await p.waitForTimeout(650);
    assert(
      await p.evaluate(() => sample.calls && Math.abs(sample.x - 240) < 4),
    );
    await p.evaluate(() => {
      window.returnCard = false;
      window.hold = 2;
    });
    await p.waitForTimeout(650);
    const shifted = await p.evaluate(() => [
      sample.x,
      sample.n,
      sample.via,
      sample.calls,
    ]);
    console.log("small move", shifted);
    assert(shifted[3] && Math.abs(shifted[0] - 231) < 5);
    await p.evaluate(() => {
      window.slow = false;
      setFrame(0);
    });
    // Start a separate placement for the calibrated three-dimensional walk.
    await p.evaluate(() => {
      const reset = document.querySelector("#reset");
      reset.click();
      reset.click();
    });
    await p.waitForFunction(
      () => sample.locked && Math.abs(sample.x - 240) < 3,
    );
  }
  if (!weak) {
    for (let i = 1; i <= 15; i++) {
      await p.evaluate((i) => setFrame(i), i);
      await p.waitForTimeout(155);
    }
    await p.waitForFunction(() => sample.spatial);
  }
  await p.evaluate((weak) => {
    window.hold = weak ? 3 : 15;
    window.slow = true;
    measure();
  }, weak);
  await p.waitForTimeout(1300);
  const initial = await p.evaluate(() => [
    sample.x,
    sample.n,
    sample.locked,
    sample.via,
    sample.calls,
  ]);
  console.log(
    "card removed",
    initial,
    await p.evaluate(() => [
      (1000 * shots) / (performance.now() - start),
      (1000 * renders) / (performance.now() - start),
    ]),
  );

  assert(initial[2] && initial[4]);
  if (process.argv.includes("--imu")) {
    const stats = await p.evaluate(() => sample.vio);
    console.log("VIO", stats);
    assert(stats.solves > 2);
    await p.evaluate(() => document.getElementById("manualAR").click());
    assert(
      await p.evaluate(() =>
        document
          .querySelector("#instructions")
          .textContent.includes("用图卡标定相机"),
      ),
    );
    await p.evaluate(() => document.getElementById("done").click());
  }
  if (process.argv.includes("--modes")) {
    for (const center of [330, 385, 310]) {
      await p.evaluate((x) => {
        window.returnCard = true;
        window.cardSize = 180;
        window.center = x;
      }, center);
      await p.waitForTimeout(1150);
      const pos = await p.evaluate(() => (sample.calls ? sample.x : null));
      console.log("moved card", center, "anchor", pos);
      assert(pos != null && Math.abs(pos - (before ? center : initial[0])) < 8);
    }
    await p.evaluate(() => {
      window.returnCard = false;
    });
    for (let i = 0; i < 2; i++) {
      await p.evaluate(() => document.getElementById("screen").click());
      await p.waitForTimeout(280);
      await p.evaluate(() => document.getElementById("fixed").click());
      await p.waitForFunction(
        (x) =>
          sample.calls &&
          sample.via === "三维定位" &&
          Math.abs(sample.x - x) < 8,
        before ? 310 : initial[0],
        { timeout: 3000 },
      );
    }
    console.log("PASS repeated mode switch");
  }
  await p.evaluate(() => {
    window.blank = true;
  });
  await p.waitForTimeout(1100);
  assert(await p.evaluate(() => sample.paused && sample.spatial));
  const held = await p.evaluate(() => window.sample);
  if (!before) assert(held.locked && !held.visible && !held.calls);
  for (const [width, x] of [
    [324, 270],
    [230, 155],
    [370, 260],
  ]) {
    const start = Date.now();
    await p.evaluate(
      ([w, x]) => {
        window.returnCard = true;
        window.cardSize = w;
        window.center = x;
      },
      [width, x],
    );
    const ok = await p
      .waitForFunction(
        (x) => sample.calls && Math.abs(sample.x - x) < 8 && sample.spatial,
        x,
        { timeout: 3000 },
      )
      .then(
        () => true,
        () => false,
      );
    console.log(
      "card recovery",
      width,
      x,
      ok,
      Date.now() - start,
      await p.evaluate(() => [
        sample.via,
        sample.x,
        sample.time,
        sample.playing,
      ]),
    );
    if (before && !ok) break;
    assert(ok);
    if (!before) {
      assert(
        await p.evaluate(
          () => samePlacement() && sample.locked && sample.via === "图卡定位",
        ),
      );
      assert((await p.evaluate(() => sample.time)) > held.time);
    }
    await p.waitForTimeout(350);
    assert(await p.evaluate(() => sample.playing && sample.calls > 0));
  }
  if (!before) {
    await p.evaluate(() => {
      window.returnCard = false;
      window.blank = false;
    });
    await p.waitForFunction(
      (expected) =>
        sample.via === "三维定位" &&
        sample.calls > 0 &&
        Math.abs(sample.x - expected) < 7,
      initial[0],
      { timeout: 4000 },
    );
    console.log("PASS restored original map after removing card");
    assert(await p.evaluate(() => samePlacement()));
    await p.evaluate(() => document.getElementById("reset").click());
    await p.waitForFunction(
      () => !sample.visible && !sample.locked && !sample.calls,
    );
    console.log("PASS explicit cancel hides the resident model");
  }
} finally {
  await b.close();
  server.close();
}
