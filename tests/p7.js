import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import fs from "node:fs";
const origin = "http://127.0.0.1:8870";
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
const errors = [];
for (const tab of [p, q]) {
  tab.on("pageerror", (e) => {
    console.log(e.message);
    errors.push(e.message);
  });
  tab.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 150));
  });
  tab.setDefaultTimeout(18000);
}
const idle = () =>
  p.waitForFunction(
    () =>
      !document.querySelector("header").inert &&
      document.querySelector("#scenes").value,
    null,
    { timeout: 85000 },
  );
const title = "小狗岛 · 云端派对";
const link = () => p.getAttribute("#body a", "href");
try {
  await p.goto(origin);
  await idle();
  const all = await (await fetch(origin + "/api/scenes")).json();
  let id = all.find((a) => a.title === title)?.id;
  if (!id) {
    await p.click("#new");
    await p.fill("#decision input", title);
    await p.click("#decision .accent");
    await idle();
    assert(await p.isVisible("#empty"));
    id = await p.inputValue("#scenes");
  } else {
    await p.selectOption("#scenes", id);
    await idle();
  }
  console.log("id", id);
  const info = async () =>
    await (await fetch(origin + "/api/scenes/" + id)).json();
  if (!(await info()).doc.node.model) {
    for (const [kind, path] of [
      ["glb", "kit/dog.glb"],
      ["img", "cards/dog.jpg"],
    ]) {
      const f = p.waitForEvent("filechooser");
      await p.click("#" + kind + "Pick");
      await (await f).setFiles(path);
      await idle();
      console.log(await p.innerText("#features"), await p.innerText("#mesh"));
    }
    await p.click("#library");
    await p.waitForSelector(".asset");
    assert((await p.locator(".asset").count()) >= 2);
    await p.fill("#body input", "dog.jpg");
    await p.click(".asset:visible button:first-child");
    await idle();
    await p.waitForSelector("#viewport canvas");
    for (const [k, v] of Object.entries({
      width: 105,
      rx: 13,
      ry: -17,
      paperWidth: 180,
    }))
      await p.fill("#" + k, String(v));
    for (const name of [
      "dog_long_Hop",
      "dog_round_Blink",
      "dog_mini_Float",
      "cloud_1_Float",
      "cloud_3_Float",
      "Curl_Wiggle",
      "Comet_Tail",
      "Water_Touch",
    ]) {
      await p.selectOption("#clip", name);
      await p.click("#add");
    }
    const cards = p.locator("#tracks section");
    assert.equal(await cards.count(), 9);
    await cards.last().locator("select").selectOption("tap");
    await cards.nth(6).locator("select").selectOption("locked");
    await cards.nth(1).locator("input").first().fill("1.5");
    await cards.nth(1).locator("input").last().fill("3");
    await p.click("#animate");
    await cards.nth(1).getByText("暂停").click();
    await cards.nth(1).getByText("继续").click();
    await cards.nth(1).getByText("停止").click();
    await cards.nth(1).getByText("单轨重播").click();
    await p.click("#save");
    await idle();
  }
  await p.click("#animate");
  await p.locator("#tracks section").first().scrollIntoViewIfNeeded();
  await p.screenshot({ path: "dist/P7-studio.png" });
  await p.click("#preview");
  await p.waitForSelector("#body img");
  const prev = await link();
  await q.goto(prev);
  await q.click("#manual");
  await q.waitForSelector('#state:text("手动查看")');
  await q.waitForFunction(() => document.querySelector("#sync").dataset.digest);
  const hash = await q.getAttribute("#sync", "data-digest");
  await p.click("#close");
  const width = (await info()).doc.node.width === 105 ? "109" : "105";
  await p.fill("#width", width);
  await p.click("#save");
  await idle();
  await q.waitForFunction(
    (h) => document.querySelector("#sync").dataset.digest !== h,
    hash,
  );
  assert.equal(await q.innerText("#state"), "手动查看");
  console.log("sync ok", prev.split("/p/")[0]);
  const publish = async () => {
    await p.click("#release");
    await p.waitForSelector('#heading:text("已发布")');
    await p.waitForFunction(
      () => document.querySelector("#body img")?.naturalWidth > 0,
    );
    const url = await link();
    await p.click("#close");
    return url;
  };
  const url = await publish();
  console.log("published", url);
  assert.equal((await fetch(prev + "/manifest")).status, 410);
  const one = (await fetch(url)).url;
  await p.fill("#width", "106");
  await p.click("#save");
  await idle();
  assert.equal((await fetch(url)).url, one);
  assert.equal(await publish(), url);
  assert.notEqual((await fetch(url)).url, one);
  await p.click("#history button:enabled");
  await p.click("#decision .accent");
  await idle();
  assert.equal((await fetch(url)).url, one);
  console.log("rollback ok");
  await q.goto(url);
  await q.click("#demo");
  await q.waitForFunction(() => window.sample?.index === 80, null, {
    timeout: 65000,
  });
  assert(await q.evaluate(() => sample.cloud >= 24 && sample.calls > 0));
  await q.click("#screen");
  await q.waitForTimeout(400);
  await q.screenshot({ path: "dist/P7-phone.png" });
  await q.setViewportSize({ width: 844, height: 390 });
  await q.waitForTimeout(400);
  await q.screenshot({ path: "dist/P7-wide.png" });
  assert.equal(
    (await fetch(new URL(url).origin + "/ar7/api/scenes")).status,
    404,
  );
  assert.equal(
    (await fetch(new URL(url).origin + "/ar7/editor.html")).status,
    404,
  );
  assert.deepEqual(errors, []);
  console.log("PASS P7");
} catch (e) {
  console.log(
    (await p.innerText("body")).slice(-220),
    (await q.innerText("body")).slice(0, 160),
  );
  throw e;
} finally {
  await b.close();
}

