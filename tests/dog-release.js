import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const origin = "http://127.0.0.1:8790";
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
const p = await b.newPage({ viewport: { width: 1440, height: 960 } });
p.on("console", (m) => {
  if (m.type() === "error") console.error(m.text().slice(0, 130));
});
p.on("pageerror", console.error);
const idle = async () =>
  p.waitForFunction(
    () =>
      !document.querySelector("main").inert &&
      document.querySelector("#viewport canvas"),
    null,
    { timeout: 90000 },
  );
const api = async (path) => (await fetch(origin + "/api/scenes" + path)).json();
const title = "小狗岛 · 跳跃体验";
try {
  const scenes = await api("");
  const existing = scenes.find((s) => s.title === title);
  await p.goto(origin);
  await idle();
  if (existing) {
    assert(!(await api("/" + existing.id)).live, "already live");
    await p.selectOption("#scenes", existing.id);
    await idle();
  } else {
    p.once("dialog", (d) => d.accept(title));
    await p.click("#new");
    await idle();
  }
  assert.equal(await p.inputValue("#title"), title);
  const id = await p.inputValue("#scenes");
  console.log("scene", id);
  for (const [k, f] of [
    ["glb", "kit/dog.glb"],
    ["img", "cards/dog.jpg"],
  ]) {
    const promise = p.waitForEvent("filechooser");
    await p.click("#" + k + "Pick");
    await (await promise).setFiles(f);
    await idle();
    console.log(k, await p.innerText("#features"), await p.innerText("#mesh"));
  }
  for (const [key, v] of Object.entries({
    paperWidth: 180,
    width: 117,
    rx: 13,
    ry: -17,
    rz: 0,
    x: 0,
    y: 0,
    z: 0,
  }))
    await p.fill("#" + key, String(v));
  await p.selectOption("#policy", "optional");
  await p.selectOption("#clip", "dog_party_Hop");
  await p.selectOption("#trigger", "found");
  await p.click("#animate");
  await p.waitForTimeout(300);
  await p.screenshot({ path: "dist/Dog-Studio.png" });
  await p.click("#save");
  await idle();
  const saved = await api("/" + id);
  for (const [f, h] of [
    ["kit/dog.glb", saved.doc.node.model],
    ["cards/dog.jpg", saved.doc.target.image],
  ])
    assert.equal(
      createHash("sha256").update(fs.readFileSync(f)).digest("hex"),
      h,
    );
  assert.equal(saved.doc.node.clip, "dog_party_Hop");
  assert.equal(saved.doc.target.width, 0.18);
  await p.click("#preview");
  await p.waitForSelector("#body img");
  const q = await b.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await q.goto(await p.getAttribute("#body a", "href"));
  await q.click("#demo");
  await q.waitForFunction(() => window.sample?.index === 80, null, {
    timeout: 65000,
  });
  assert(await q.evaluate(() => sample.calls > 0 && sample.cloud >= 24));
  await q.screenshot({ path: "dist/Dog-Preview.png" });
  await p.click("#close");
  await p.click("#release");
  await p.click("#body button");
  await p.waitForSelector('#heading:text("已发布")');
  await p.waitForFunction(
    () => document.querySelector("#body img")?.naturalWidth > 0,
  );
  const link = await p.getAttribute("#body a", "href");
  const dl = p.waitForEvent("download");
  await p.click("#body a[download]");
  await (await dl).saveAs("dist/Dog-Local.png");
  await p.screenshot({ path: "dist/Dog-Published.png" });
  const live = await api("/" + id);
  await q.goto(link);
  assert(q.url().endsWith("/v/" + live.live));
  await q.click("#manual");
  await q.waitForSelector('#state:text("手动查看")');
  assert.deepEqual(
    (await (await fetch(q.url() + "/manifest")).json()).doc,
    saved.doc,
  );
  console.log("PASS", id, link, live.live);
} finally {
  await b.close();
}
