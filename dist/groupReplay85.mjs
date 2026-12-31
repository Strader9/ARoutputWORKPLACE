// A physically consistent sideways camera motion. Neither depth nor pose is supplied to the player.
import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const before = process.argv.includes("--before");
import fs from 'node:fs';
const group="/g/"+"a".repeat(32);
const server=express()
.get(group,(_,r)=>r.sendFile("public/player.html",{root:process.cwd()}))
.get(group+"/catalog",(_,r)=>r.json({group:"test",cards:["flow","heart"].map(id=>{
 const {doc}=JSON.parse(fs.readFileSync("dist/p61/ar-p6/"+id+"/manifest.json"));
 return {mind:doc.target.mind,works:[{id,title:doc.title}]}
})}))
.get("/v/:id/manifest",(q,r)=>r.sendFile("dist/p61/ar-p6/"+q.params.id+"/manifest.json",{root:process.cwd()}))
.use("/v",express.static("dist/p61/ar-p6"))
.use(express.static("public",{index:false}))
  .use("/ar-p6", express.static(before ? "dist/before85" : "dist/fullscreen"))
  .use(express.static("dist/p61"))
  .listen(18986, "127.0.0.1");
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
  await p.route("**/app.js*", async (r) => {
    const res = await r.fetch();
    await r.fulfill({
      response: res,
      body: (await res.text())
        .replace('get("s") || "canyon"', 'get("s") || "flow"')
        .replace(
          "boot().catch",
          `window.measure=()=>{
    window.shots=window.renders=0;window.start=performance.now()
    const draw=output.drawImage.bind(output)
    output.drawImage=(...a)=>{draw(...a);shots++}
    const render=renderer.render.bind(renderer)
    renderer.render=(...a)=>{render(...a);renders++}
    };boot().catch`,
        ),
    });
  });
  await p.route('**/recording.mp4',r=>r.fulfill({path:process.env.AR_VIDEO_13,contentType:"video/mp4"}));
await p.goto("http://127.0.0.1:18986"+group+"?test");
  await p.waitForSelector("#go:enabled");
  const weak = process.argv.includes("--weak");
  const plain = process.argv.includes("--plain");
  await p.evaluate(
    async ({ weak, plain }) => {
      const { doc } = await (await fetch("/v/flow/manifest.json")).json();
      const pic = new Image();
      pic.src = "/v/flow/resource/" + doc.target.image;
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
        if(window.clip13){ctx.fillStyle="#ccc";ctx.fillRect(0,0,480,640);ctx.drawImage(clip13,0,158,clip13.videoWidth,clip13.videoHeight-158,80,0,320,640)}
 if (window.returnCard) {
          const width = window.cardSize,
            left = window.center - width / 2;
          ctx.fillStyle = "#ddd";
          ctx.fillRect(0, 0, 480, 640);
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

  assert(initial[2] && initial[4]);
  await p.evaluate(() => {
    window.blank = true;
  });
  await p.waitForTimeout(1100);
  assert(await p.evaluate(() => sample.paused && sample.spatial));

await p.evaluate(async()=>{
 const v=document.createElement("video");v.muted=true;
 v.src=URL.createObjectURL(await (await fetch('/recording.mp4')).blob());
 await new Promise(r=>v.onloadedmetadata=r);v.currentTime=9;await new Promise(r=>v.onseeked=r);await v.play();
 window.clip13=v;
});
const stats=await p.evaluate(async()=>{
 const start=performance.now();let first=0,seen=0,total=0,missing=0,longest=0;
 while(clip13.currentTime<30 && performance.now()-start<23000){
 await new Promise(r=>setTimeout(r,50));total++;
 if(sample.calls>0&&sample.pose&&!sample.bridge){if(!first)first=performance.now()-start;seen++;missing=0}else longest=Math.max(longest,++missing)
 }
 return {first,seen,total,longest}
});console.log("replay",stats,await p.locator("#sync").textContent());
}finally{await b.close();server.close()}
