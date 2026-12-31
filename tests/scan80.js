import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ar-login-"));
const base = "http://127.0.0.1:18951/ar7",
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
    PORT: 18950,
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

  await p.click("#universal");
  assert.equal(
    await p.locator("#body a").first().getAttribute("href"),
    base + "/scan",
  );
  await p.waitForFunction(
    () => document.querySelector("#body img")?.naturalWidth > 0,
  );
  const db = new DatabaseSync(dir + "/studio.db");
  const catalog = async () => (await fetch(base + "/scan/catalog")).json();
  const dog = (await catalog()).cards[0].works[0];
  const dogDoc = JSON.parse(
    db.prepare("select doc from releases where id=?").get(dog.id).doc,
  );
  const m = JSON.parse(fs.readFileSync("dist/p61/ar-p6/heart/manifest.json"));
  const d = m.doc;
  for (const [o, k, kind] of [
    [d.target, "image", "image"],
    [d.target, "mind", "mind"],
    [d.node, "model", "model"],
  ]) {
    const file = o[k];
    o[k] = file.split(".")[0];
    fs.copyFileSync("dist/p61/ar-p6/heart/resource/" + file, dir + "/" + o[k]);
    db.prepare("insert or ignore into assets values(?,?,?)").run(
      o[k],
      kind,
      JSON.stringify(kind === "image" ? m.image : {}),
    );
  }
  const live = "a".repeat(32),
    id = "b".repeat(32);
  db.prepare("insert into scenes values(?,1,?,null)").run(
    id,
    JSON.stringify({ ...d, title: "DraftOnly" }),
  );
  assert.equal((await catalog()).cards.length, 1);
  db.prepare("insert into releases values(?,?,1,?,?,?)").run(
    live,
    id,
    JSON.stringify(d),
    "digest",
    Date.now(),
  );
  db.prepare("update scenes set live=? where id=?").run(live, id);
  assert.equal((await catalog()).cards.length, 2);
  assert(!JSON.stringify(await catalog()).includes("DraftOnly"));
  console.log("PASS QR, live only");
  const q = await b.newPage({
    viewport: { width: 390, height: 810 },
    isMobile: true,
    hasTouch: true,
  });
  q.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 140));
  });
  q.on("pageerror", console.error);
  const models = [];
  q.on("request", (r) => {
    if ([dogDoc.node.model, d.node.model].some((x) => r.url().endsWith(x)))
      models.push(r.url());
  });
  await q.addInitScript(() => {
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 640;
    const ctx = c.getContext("2d");
    window.showCard = async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, 480, 640);
      ctx.drawImage(img, 48, 64, 384, 512);
    };
    navigator.mediaDevices.getUserMedia = async () => {
      setInterval(() => ctx.fillRect(0, 0, 2, 2), 50);
      return c.captureStream(20);
    };
  });
  await q.goto(base + "/scan?test");
  await q.click("#homeOrbit");
  await q.click("#go");
  const dogImg = base + "/v/" + dog.id + "/resource/" + dogDoc.target.image,
    heartImg = base + "/v/" + live + "/resource/" + d.target.image;
  await q.waitForFunction(
    () => document.querySelector("#state").textContent.includes("寻找识别图"),
    null,
    { timeout: 15000 },
  );
  assert.equal(models.length, 0);
  for (const [img, name] of [
    [dogImg, dog.title],
    [heartImg, d.title],
    [dogImg, dog.title],
  ]) {
    await q.evaluate((url) => showCard(url), img);
    await q.waitForFunction(
      (title) =>
        document.querySelector("#sync").textContent === title &&
        window.sample?.pose,
      name,
      { timeout: 22000 },
    );
    console.log("PASS", name, models.length);
  }
  assert(models[0].endsWith(dogDoc.node.model));
  db.prepare("update scenes set live=null where id=?").run(id);
  assert.equal((await catalog()).cards.length, 1);

  db.prepare("update scenes set live=? where id=?").run(live, id);
  const duplicate = "c".repeat(32),
    scene2 = "d".repeat(32);
  db.prepare("insert into scenes values(?,1,?,?)").run(
    scene2,
    JSON.stringify(d),
    duplicate,
  );
  db.prepare("insert into releases values(?,?,1,?,?,?)").run(
    duplicate,
    scene2,
    JSON.stringify({ ...d, title: "第二颗心脏" }),
    "duplicate",
    Date.now(),
  );
  assert.equal((await catalog()).cards.length, 2);
  await q.reload();
  await q.click("#go");
  await q.evaluate((url) => showCard(url), heartImg);
  await q.getByRole("button", { name: "第二颗心脏" }).click({ timeout: 15000 });
  await q.waitForFunction(
    () =>
      document.querySelector("#sync").textContent.startsWith("第二颗心脏") &&
      window.sample?.pose,
    null,
    { timeout: 18000 },
  );
  await q.evaluate((url) => showCard(url), dogImg);
  await q.waitForFunction(
    (t) =>
      document.querySelector("#sync").textContent === t && window.sample?.pose,
    dog.title,
    { timeout: 20000 },
  );
  console.log("PASS duplicate chooser and fixed mode change");
  db.close();
} finally {
  svc.kill();
  await b.close();
}
