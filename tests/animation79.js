import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ar-login-"));
const base = "http://127.0.0.1:18931/ar7",
  studio = base + "/studio/";
const password = randomBytes(18).toString("hex");
function reset() {
  const salt = randomBytes(24).toString("hex");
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
}
const svc = spawn(process.execPath, ["start.js"], {
  cwd: "dist/p7/runtime",
  env: {
    ...process.env,
    PORT: 18930,
    PUBLIC_ORIGIN: base,
    NODE_ENV: "production",
    DATA_DIR: dir,
  },
  windowsHide: true,
});
svc.stderr.pipe(process.stderr);
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({ viewport: { width: 1376, height: 820 } });
  p.setDefaultTimeout(12000);
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 200));
  });
  await p.route("**/r721/editor.js", async (r) => {
    const a = await r.fetch();
    await r.fulfill({
      response: a,
      body: (await a.text()) + "\nwindow.stage79=()=>stage;window.doc79=()=>d",
    });
  });
  await p.addInitScript(() => {
    window.prompt = window.confirm = () => {
      throw Error("Unsupported native dialog");
    };
  });
  p.on("pageerror", console.error);
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(studio);
      break;
    } catch {
      await p.waitForTimeout(100);
    }
  }
  assert.equal((await fetch(studio)).status, 503);
  reset();
  assert.equal((await fetch(studio + "api/scenes")).status, 401);
  assert.equal((await fetch(base + "/api/scenes")).status, 404);
  await p.goto(studio.slice(0, -1));
  assert.equal(p.url(), studio + "login");
  await p.fill("[name=password]", "invalid");
  await p.click("button");
  await p.waitForSelector('p:text("账号或密码不正确")');
  async function login() {
    await p.fill("[name=password]", password);
    await p.click("button");
    await p.waitForSelector("#viewport canvas", { timeout: 10000 });
  }
  await login();
  assert.equal(await p.locator("#tracks section").count(), 9);

  const add = async (k) => {
    await p.click('[data-kind="' + k + '"]');
    await p.click("#addFx");
  };
  const save = async () => {
    const wait = p.waitForResponse((r) => r.request().method() === "PUT");
    await p.click("#save");
    assert.equal((await wait).status(), 200);
  };
  const dialog = async (id) => {
    await p.click(id);
    await p.waitForSelector("#body a");
    const link = await p.getAttribute("#body a", "href");
    await p.click("#close");
    return link;
  };
  await p.click("#motionTab");
  await p.waitForSelector("#addFx:enabled");
  await add("float");
  await p.click("#animate");
  assert(await p.evaluate(() => stage79().running()));
  await p.screenshot({ path: "dist/Studio79.png" });
  await p.click("#effects .row button:nth-child(2)");
  assert.equal(await p.innerText("#effects .row button:nth-child(2)"), "继续");
  await p.click("#effects .row button:nth-child(2)");
  await p.click("#pick");
  await p.locator("#viewport canvas").click({ position: { x: 395, y: 370 } });
  console.log("pick", await p.inputValue("#part"));
  assert(+(await p.inputValue("#part")) > 0);
  await add("swing");
  await p.selectOption(
    "#effects details:first-child .params select >> nth=0",
    "tap",
  );
  await save();
  await p.reload();
  await p.click("#motionTab");
  await p.waitForSelector("#addFx:enabled");
  assert.equal(await p.locator("#effects details").count(), 2);
  assert.equal(await p.locator("#tracks section").count(), 9);
  const preview = await dialog("#preview");
  const q = await b.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 781 },
  });
  q.on("pageerror", console.error);
  await q.route("**/r721/app.js", async (r) => {
    const res = await r.fetch();
    await r.fulfill({
      response: res,
      body: (await res.text()) + "\nwindow.reader79=()=>({manual,item,doc})",
    });
  });
  await q.goto(preview);
  await q.click("#manual");
  await q.waitForSelector('#state:text("手动查看")');
  await add("pulse");
  await save();
  await q.waitForFunction(() => reader79().doc.node.effects.length === 3);
  console.log("PASS dog live sync, mixed native and platform animations");
  await q.close();
  const link = await dialog("#release");
  await p.setInputFiles(
    "#glbFile",
    fs.globSync("dist/p61/ar-p6/heart/resource/*.glb")[0],
  );
  await p.waitForFunction(
    () => doc79().node.tracks.length === 0 && !!stage79(),
  );
  console.log("heart parts", await p.evaluate(() => stage79().parts));
  assert.equal(await p.locator("#effects details").count(), 0);
  for (const k of [
    "spin",
    "swing",
    "float",
    "move",
    "pulse",
    "pop",
    "fade",
    "orbit",
    "explode",
    "path",
  ]) {
    await add(k);
    await p.waitForTimeout(110);
    assert(await p.evaluate(() => stage79().running()));
  }
  await p
    .locator(".path canvas")
    .first()
    .click({ position: { x: 41, y: 40 } });
  assert.equal(
    await p.evaluate(() => doc79().node.effects[0].points.length),
    4,
  );
  await p.screenshot({ path: "dist/Studio79path.png" });
  await p.click("#stopAll");
  assert(!(await p.evaluate(() => stage79().running())));
  await save();
  assert.equal(await dialog("#release"), link);
  const reader = await b.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 781 },
  });
  reader.on("pageerror", console.error);
  await reader.goto(link);
  const manifest = await (
    await reader.request.get(reader.url() + "/manifest")
  ).json();
  assert.equal(manifest.doc.node.effects.length, 10);
  await reader.click("#demo");
  await reader.waitForFunction(() => window.sample?.index === 80, null, {
    timeout: 50000,
  });
  assert(await reader.evaluate(() => sample.calls > 0 && sample.playing));
  console.log("PASS static heart published, QR unchanged, animation in AR");
} finally {
  svc.kill();
  await b.close();
}

