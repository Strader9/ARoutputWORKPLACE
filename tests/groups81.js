import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ar-login-"));
const base = "http://127.0.0.1:18971/ar7",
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
    PORT: 18970,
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
  await p.click("#close");
  await p.click("#groups");
  await p.fill("#groupName", "生物课");
  await p.locator('#groupWorks input[value="' + id + '"]').check();
  const saveGroup = async () => {
    const [resp] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.url().includes("/api/groups") && r.request().method() === "POST",
      ),
      p.click("#groupSave"),
    ]);
    const result = await resp.json();
    assert(resp.ok(), JSON.stringify(result));
    await p.waitForSelector('#groupPanel[aria-busy="false"]');
    await p.waitForFunction(
      () => document.querySelector("#groupImage").naturalWidth > 0,
    );
    return result;
  };
  const group = await saveGroup();
  const details = async (url = group.url) =>
    (await fetch(url + "/catalog")).json();
  assert.equal((await details()).cards.length, 0);
  assert.equal((await fetch(base + "/g/missing/catalog")).status, 404);
  assert.equal((await fetch(studio + "api/groups")).status, 401);
  assert.equal((await fetch(base + "/api/groups")).status, 404);
  assert.equal(await p.locator("#groupOpen").getAttribute("href"), group.url);
  const png = await (
    await p.request.get(
      await p.locator("#groupDownload").evaluate((a) => a.href),
    )
  ).body();
  assert.equal(png.toString("ascii", 1, 4), "PNG");
  assert(png.readUInt32BE(16) >= 1200);
  console.log(
    "PASS create, unpublished, QR, admin boundary",
    png.readUInt32BE(16),
  );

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
  assert.equal((await details()).cards[0].works[0].title, d.title);
  await p.click("#groupClose");
  await p.click("#groups");
  await p.fill("#groupName", "人体结构");
  await p.fill("#groupSearch", "心脏");
  assert.equal(await p.locator("#groupWorks input").count(), 1);
  const updated = await saveGroup();
  assert.equal(updated.url, group.url);
  assert.equal((await details()).group, "人体结构");
  const post = async (body) =>
    p.request.post(studio + "api/groups/" + group.id, {
      headers: { "X-Studio": "1", Origin: new URL(base).origin },
      data: body,
    });
  assert.equal((await post(group)).status(), 409);
  assert.equal(
    (await post({ ...updated, members: ["unknown"] })).status(),
    409,
  );
  assert.equal((await details()).cards.length, 1);
  await p.screenshot({ path: "dist/Studio81.png" });
  await p.click("#groupNew");
  await p.fill("#groupName", "多学科");
  for (const box of await p.locator("#groupWorks input").all())
    await box.check();
  const other = await saveGroup();
  assert.notEqual(group.url, other.url);
  assert.equal((await details(other.url)).cards.length, 2);
  await p.locator("#groupList button").filter({ hasText: "人体结构" }).click();
  console.log(
    "PASS rename, search, permanent URL, concurrent edits, multi-group",
  );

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
  await q.goto(group.url + "?test");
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
  await q.evaluate((url) => showCard(url), dogImg);
  await q.waitForTimeout(2600);
  assert.equal(models.length, 0);
  await q.evaluate((url) => showCard(url), heartImg);
  await q.waitForFunction(
    (t) =>
      document.querySelector("#sync").textContent === t && window.sample?.pose,
    d.title,
    { timeout: 20000 },
  );
  assert.equal(models.length, 1);
  assert(models[0].endsWith(d.node.model));
  console.log("PASS camera ignored outside card, matched inside");
  const nextId = "e".repeat(32);
  db.prepare("INSERT INTO releases VALUES(?,?,2,?,?,?)").run(
    nextId,
    id,
    JSON.stringify({ ...d, title: "心脏 v2" }),
    "digest2",
    Date.now(),
  );
  db.prepare("UPDATE scenes SET live=? WHERE id=?").run(nextId, id);
  assert.equal((await details()).cards[0].works[0].id, nextId);
  db.prepare("UPDATE scenes SET live=? WHERE id=?").run(live, id);
  assert.equal((await details()).cards[0].works[0].id, live);
  await q.goto(other.url + "?test");
  await q.click("#go");
  for (const [url, title] of [
    [dogImg, dog.title],
    [heartImg, d.title],
  ]) {
    await q.evaluate((src) => showCard(src), url);
    await q.waitForFunction(
      (t) =>
        document.querySelector("#sync").textContent === t &&
        window.sample?.pose,
      title,
      { timeout: 20000 },
    );
  }
  console.log("PASS republish, rollback, group switching");
  await q.goto(group.url);
  await p.locator('#groupWorks input[value="' + id + '"]').uncheck();
  assert.equal((await saveGroup()).url, group.url);
  await q.reload();
  await q.waitForSelector('.hero p:text("暂无已发布")');
  assert(await q.isDisabled("#go"));
  assert.equal((await details(other.url)).cards.length, 2);
  assert.equal((await catalog()).cards.length, 2);
  console.log("PASS removal, empty group and unaffected universal");
  db.close();
} finally {
  svc.kill();
  await b.close();
}
