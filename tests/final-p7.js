import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
const p = await b.newPage({ viewport: { width: 1440, height: 940 } });
const q = await b.newPage({
  isMobile: true,
  hasTouch: true,
  viewport: { width: 390, height: 844 },
});
for (const tab of [p, q]) tab.on("pageerror", console.error);
const idle = () =>
  p.waitForFunction(
    () =>
      !document.querySelector("main").inert &&
      document.querySelector("#viewport canvas"),
    null,
    { timeout: 80000 },
  );
try {
  await p.goto("http://127.0.0.1:8870/");
  await idle();
  assert.equal(await p.inputValue("#scenes"), "000000000000");
  await p.setInputFiles("#imgFile", "dist/P7-dog.jpg");
  await idle();
  await p.click("#save");
  await idle();
  await p.click("#release");
  await p.waitForSelector('#heading:text("已发布")');
  const link = await p.getAttribute("#body a", "href");
  await p.waitForFunction(
    () => document.querySelector("#body img").naturalWidth > 0,
  );
  await p.screenshot({ path: "dist/P7-publish.png" });
  await q.goto(link);
  const result = await q.evaluate(async () => {
    const { content } = await import("./view.js");
    const { doc } = await (await fetch(location.pathname + "/manifest")).json();
    const a = await content(
      location.pathname + "/resource/" + doc.node.model,
      doc,
    );
    const running = () => a.mixer.stats.actions.inUse;
    a.play("found");
    const counts = [running()];
    a.play("locked");
    counts.push(running());
    a.play("tap");
    counts.push(running());
    const clip = doc.node.tracks[1].clip;
    a.control(clip, "pause");
    a.mixer.update(0.15);
    const elapsed = a.mixer._actions.map((x) => x.time);
    a.control(clip, "stop");
    counts.push(running());
    a.control(clip, "restart");
    counts.push(running());
    return { counts, elapsed };
  });
  console.log(result);
  assert.deepEqual(result.counts, [7, 8, 9, 8, 9]);
  assert.equal(result.elapsed.filter((x) => x === 0).length, 1);
  await q.click("#demo");
  await q.waitForFunction(() => window.sample?.index === 80, null, {
    timeout: 60000,
  });
  assert(await q.evaluate(() => sample.cloud >= 24 && sample.calls > 0));
  await q.click("#screen");
  await q.waitForTimeout(300);
  await q.screenshot({ path: "dist/P7-phone.png" });
  const c = await q.context().newCDPSession(q);
  for (const d of [40, 55, 65, 80, 0])
    await c.send("Input.dispatchTouchEvent", {
      type: d === 40 ? "touchStart" : d ? "touchMove" : "touchEnd",
      touchPoints: d
        ? [
            { x: 195 - d, y: 400, id: 1 },
            { x: 195 + d, y: 400, id: 2 },
          ]
        : [],
    });
  await q.waitForSelector("#sizeReset:visible");
  assert.equal(parseInt(await q.innerText("#sizeReset")), 200);
  await q.click("#sizeReset");
  await q.setViewportSize({ width: 844, height: 390 });
  await q.waitForTimeout(400);
  await q.screenshot({ path: "dist/P7-wide.png" });
  console.log(
    "PASS published card, independent tracks, pinch, portrait and landscape",
    link,
  );
} finally {
  await b.close();
}
