import { chromium } from "playwright-core";
import express from "express";
import assert from "node:assert/strict";
const dir = process.argv.includes("--before")
  ? "dist/fps-before/fullscreen"
  : "dist/fullscreen";
const s = express()
  .use("/ar-p6", express.static(dir))
  .use(express.static("dist/p61"))
  .listen(18995, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const id of ["dog", "flow"]) {
    const p = await b.newPage({
      viewport: { width: 390, height: 781 },
      isMobile: true,
      hasTouch: true,
    });
    p.on("pageerror", console.error);
    await p.route("**/ar-p6/?s=" + id, async (r) => {
      const res = await r.fetch();
      const body = (await res.text())
        .replace(
          "boot().catch",
          `window.readPerf=()=>({time:mixer.time,calls:renderer.info.render.calls,tri:renderer.info.render.triangles,width:renderer.domElement.width});boot().catch`,
        )
        .replace(
          "count++;\n  if (t - epochFPS",
          "window.drawn=(window.drawn||0)+1;count++;\n  if (t - epochFPS",
        );
      await r.fulfill({ response: res, body });
    });
    await p.goto("http://127.0.0.1:18995/ar-p6/?s=" + id);
    await p.click("#demo");
    await p.waitForFunction(() => window.sample?.index === 80, null, {
      timeout: 60000,
    });
    console.log(
      dir,
      id,
      "fixed",
      await p.evaluate(() => [sample.cloud, readPerf()]),
    );
    await p.click("#screen");
    await p.waitForTimeout(800);
    const m = await p.evaluate(async () => {
      const start = performance.now(),
        time = readPerf().time;
      window.drawn = 0;
      await new Promise((r) => setTimeout(r, 3500));
      return {
        ...readPerf(),
        fps:
          Math.round((10000 * window.drawn) / (performance.now() - start)) / 10,
        elapsed: readPerf().time - time,
      };
    });
    console.log(id, m);
    assert(m.fps > 0 && m.elapsed > 3 && m.calls > 0);
    if (id === "flow" && !dir.includes("before")) assert(m.calls < 20);
    await p.close();
  }
} finally {
  await b.close();
  s.close();
}
