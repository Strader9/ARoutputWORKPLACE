import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
const dir = fs.mkdtempSync(os.tmpdir() + "/test-studio-"),
  salt = randomBytes(16).toString("hex"),
  password = randomBytes(16).toString("hex");
fs.writeFileSync(
  dir + "/admin.json",
  JSON.stringify({
    salt,
    hash: scryptSync(password, salt, 64, {
      N: 32768,
      maxmem: 67108864,
    }).toString("hex"),
  }),
);
const port = 20000 + Math.floor(Math.random() * 10000),
  base = "http://127.0.0.1:" + (port + 1) + "/ar7",
  studio = base + "/studio/";
const svc = spawn(process.execPath, ["server.js"], {
  windowsHide: true,
  cwd: process.argv[2] || ".",
  env: {
    ...process.env,
    EMPTY_STUDIO: "0",
    DATA_DIR: dir,
    PORT: port,
    PUBLIC_ORIGIN: base,
    NODE_ENV: "production",
  },
});
svc.stderr.pipe(process.stderr);
let b;
try {
  b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    args: ["--enable-unsafe-swiftshader"],
  });
  const p = await b.newPage({ viewport: { width: 1366, height: 768 } }),
    errors = [];
  p.setDefaultTimeout(12000);
  p.on("pageerror", (e) => errors.push(e.message));
  for (let i = 0; i < 30; i++) {
    try {
      if ((await fetch(studio)).ok) break;
    } catch {}
    await p.waitForTimeout(120);
  }
  await p.goto(studio);
  await p.fill("[name=password]", password);
  await p.click("button");
  await p.waitForSelector("#viewport canvas");
  const x = () => p.inputValue("#x"),
    click = (id) => p.click("#" + id);
  const rect = await p.locator("#viewport canvas").first().boundingBox();
  async function drag(x, y, u, v) {
    const X = rect.x + rect.width / 2 + x,
      Y = rect.y + rect.height / 2 + y;
    await p.mouse.move(X, Y);
    await p.mouse.down();
    await p.mouse.move(X + u, Y + v, { steps: 8 });
    await p.mouse.up();
  }
  const main = p.locator("#viewport");
  const capture = async () => {
    await p.waitForTimeout(150);
    return main.screenshot();
  };
  const initial = await capture();
  await click("toggleCard");
  assert.equal(await p.innerText("#hideCard"), "显示");
  const model = await capture();
  await click("hideModel");
  assert.equal(await p.innerText("#toggleModel"), "显示模型");
  const empty = await capture();
  await click("hideCard");
  const card = await capture();
  assert.equal(
    new Set([initial, model, empty, card].map((b) => b.toString("base64")))
      .size,
    4,
  );
  await click("toggleModel");
  assert((await capture()).equals(initial));
  assert(await p.isDisabled("#undo"));
  console.log("PASS four visibility states, unchanged draft");
  await click("full");
  assert(!(await p.isVisible("#hideModel")));
  await click("toggleModel");
  await click("focusModel");
  assert.equal(await p.innerText("#toggleModel"), "隐藏模型");
  await click("full");
  await click("reset");
  await click("settingsBtn");
  await p.check("#safe");
  assert(await p.isVisible("#phoneFrame"));
  await p.uncheck("#safe");
  await click("settingsBtn");
  await click("toggleModel");
  await click("library");
  await p.locator(".asset[data-type=model]").getByText("预览").first().click();
  await p.waitForSelector(".previewModel canvas");
  const preview = p.locator(".previewModel");
  const rb = await preview.boundingBox();
  await p.waitForTimeout(200);
  const first = await preview.screenshot();
  await p.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await p.mouse.down();
  await p.mouse.move(rb.x + rb.width / 2 + 80, rb.y + rb.height / 2 - 14, {
    steps: 4,
  });
  await p.mouse.up();
  assert(!first.equals(await preview.screenshot()));
  await click("close");
  await p.waitForTimeout(200);
  assert.equal(await p.innerText("#toggleModel"), "显示模型");
  assert(await p.isDisabled("#undo"));
  console.log("PASS focus, settings, isolated library preview");
  await click("toggleModel");
  await p.setInputFiles("#glbFile", {
    name: "buttons.html",
    mimeType: "text/html",
    buffer: Buffer.from(
      '<!doctype html><html><body><button style="position:absolute;left:540px;top:300px;width:200px;height:120px" onclick="this.innerText=Number(this.innerText)+1">0</button></body></html>',
    ),
  });
  await p.click("#decision .accent");
  await p.waitForSelector("#viewport iframe");
  if (await p.isVisible("#jobsClose")) await click("jobsClose");
  const lesson = await (await p.$("#viewport iframe")).contentFrame(),
    counter = lesson.locator("button");
  await counter.waitFor();
  // Hit the middle of the visible 16:9 lesson through the transformed iframe.
  const clickCenter = async () => {
    await p.waitForTimeout(200);
    const r = await main.boundingBox();
    await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  };
  await click("htmlInteract");
  await clickCenter();
  assert.equal(await counter.innerText(), "1");
  await p.click('[data-mode="translate"]');
  assert(
    await p
      .locator("#viewport iframe")
      .evaluate((el) => el.inert && el.style.pointerEvents === "none"),
  );
  await drag(103, 28, 32, 10);
  assert.notEqual(await x(), "0");
  await click("undo");
  assert.equal(await x(), "0");
  await click("snapTool");
  for (const [key, id] of [
    ["e", "ry"],
    ["r", "width"],
  ]) {
    await p.keyboard.press(key);
    await p.waitForTimeout(160);
    const old = await p.inputValue("#" + id);
    await drag(105, 28, 38, 4);
    const next = await p.inputValue("#" + id);
    console.log(key, old, next);
    assert.notEqual(next, old);
    assert.equal(+next % (key === "e" ? 15 : 5), 0);
    await click("undo");
    assert.equal(await p.inputValue("#" + id), old);
  }
  await p.keyboard.press("q");
  await drag(95, 18, 36, 0);
  assert.equal(await x(), "0");
  await click("toggleModel");
  await p.waitForSelector("#viewport iframe", { state: "hidden" });
  await click("toggleModel");
  await click("htmlInteract");
  await clickCenter();
  assert.equal(await counter.innerText(), "2");
  await click("exitLesson");
  assert(await p.isVisible("#toggleModel"));
  console.log(
    "PASS lesson interaction, Q/W/E/R, snapping, undo, retained lesson state",
  );
  await p.setViewportSize({ width: 390, height: 844 });
  await click("toggleModel");
  await click("toggleModel");
  await click("leftToggle");
  await click("htmlInteract");
  assert(!(await p.isVisible("#hideModel")));
  await clickCenter();
  assert.equal(await counter.innerText(), "3");
  await click("exitLesson");
  console.log("PASS narrow viewport");
  assert.deepEqual(errors, []);
} finally {
  await b?.close();
  svc.kill();
}
