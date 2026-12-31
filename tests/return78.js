// A physically consistent sideways camera motion. Neither depth nor pose is supplied to the player.
import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const before = process.argv.includes("--before");
const server = express()
  .use("/ar-p6", express.static(before ? "dist/before78" : "dist/fullscreen"))
  .use(express.static("dist/p61"))
  .listen(18988, "127.0.0.1");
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
  await p.route("**/ar-p6/?test", async (r) => {
    const res = await r.fetch();
    await r.fulfill({
      response: res,
      body: (await res.text())
        .replace(
          "async function trackLatest(frame) {",
          "async function trackLatest(frame) { if(window.noSolve)return;",
        )
        .replace(
          "boot().catch",
          `window.measure=()=>{
    window.shots=window.renders=0;window.start=performance.now()
    window.readAnchor=()=>({matrix:root.matrixWorld.toArray(),fixed:placement.fixed.toArray(),renders,shots,busy});
    window.hideModel=()=>{root.visible=false;dirty=false;};
    const draw=output.drawImage.bind(output)
    output.drawImage=(...a)=>{draw(...a);shots++}
    const render=renderer.render.bind(renderer)
    renderer.render=(...a)=>{render(...a);renders++}
    };boot().catch`,
        ),
    });
  });
  await p.goto("http://127.0.0.1:18988/ar-p6/?test");
  await p.waitForSelector("#go:enabled");
  const weak = process.argv.includes("--weak");
  const plain = process.argv.includes("--plain");
  await p.evaluate(
    async ({ weak, plain }) => {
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
            320 - ((F / 3) * 764) / 1080,
            F / 3,
            ((F / 3) * 1528) / 1080,
          );
        ctx.restore();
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
  if (plain) {
    assert(!initial[2] && !initial[4]);
    for (const deg of [8, 19, 32, 50, 67, 85, 70, 55, 38, 23, 10, 0]) {
      await p.evaluate((d) => (window.turn = d), deg);
      await p.waitForTimeout(85);
      if (deg === 85 && !before) {
        await p.waitForTimeout(6500);
        const away = await p.evaluate(() => window.sample);
        assert(
          away.bridge &&
            away.visible &&
            !away.calls &&
            Math.abs(away.x - 240) > 240,
        );
        console.log("PASS anchor outside frustum after 6.5 seconds");
        // Simulate a delayed recognition worker with rendering suspended.
        // Only the live camera callbacks can advance the world transform.
        await p.evaluate(() => (window.noSolve = true));
        await p.waitForFunction(() => !readAnchor().busy);
        const start = await p.evaluate(() => {
          hideModel();
          return readAnchor();
        });
        for (const yaw of [100, 125, 155, 180, 145, 110, 85]) {
          await p.evaluate((d) => (window.turn = d), yaw);
          const state = await p
            .waitForFunction(
              (d) => {
                const s = readAnchor(),
                  m = s.matrix;
                const a = Math.atan2(m[12], -m[14]);
                return Math.cos(a - (d * Math.PI) / 180) > 0.9999 ? s : false;
              },
              yaw,
              { timeout: 1600 },
            )
            .then((h) => h.jsonValue());
          assert.deepEqual(state.fixed, start.fixed);
          assert.equal(state.renders, start.renders);
          assert(state.shots > start.shots);
          if (yaw > 90) assert(state.matrix[14] > 0);
        }
        await p.evaluate(() => (window.noSolve = false));
        console.log(
          "PASS offscreen camera transforms through 180 degrees and back, no renders or worker replies",
        );
      }
    }
    const r = await p.evaluate(() => [sample.bridge, sample.x, sample.locked]);
    console.log("rotation only", r);
    assert(r[0] && !r[2] && Math.abs(r[1] - 240) < 4);
    await p.evaluate(() => {
      window.slow = false;
      setFrame(0);
    });
    await p.waitForFunction(
      () => !sample.bridge && sample.calls > 0 && sample.stable >= 3,
      null,
      { timeout: 4000 },
    );
    console.log("card restored");
    process.exitCode = 0;
  } else {
    await p.evaluate(() => {
      window.blank = true;
      window.shots = window.renders = 0;
      window.t0 = performance.now();
    });
    await p.waitForTimeout(1800);
    console.log(
      "blank",
      await p.evaluate(() => [
        sample.calls,
        sample.paused,
        (1000 * shots) / (performance.now() - t0),
      ]),
    );
    assert(await p.evaluate(() => sample.calls === 0 && sample.paused));
    const start = Date.now();
    await p.evaluate((weak) => {
      window.blank = false;
      window.hold = weak ? -2 : -26;
      window.roll = weak ? 0 : 0.085;
    }, weak);
    const expected = weak ? 249 : 353;
    const ok = await p
      .waitForFunction(
        (x) => sample.calls > 0 && Math.abs(sample.x - x) < 5,
        expected,
        { timeout: 3500 },
      )
      .then(
        () => true,
        () => false,
      );
    const elapsed = Date.now() - start;
    console.log(
      "recover",
      ok,
      elapsed,
      await p.evaluate(() => [sample.x, sample.n, sample.via, sample.locked]),
    );
    if (!before && !plain) {
      assert(initial[2] && initial[4]);
      assert(ok);
    }
  }
} finally {
  await b.close();
  server.close();
}
