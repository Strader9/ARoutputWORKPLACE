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
  const api = async (path, data) =>
    p.evaluate(
      async ([path, data]) => {
        const r = await fetch(
          "./api/" + path,
          data
            ? {
                headers: {
                  "content-type": "application/json",
                  "X-Studio": "1",
                },
                method: "POST",
                body: JSON.stringify(data),
              }
            : {},
        );
        if (!r.ok) throw Error(await r.text());
        return r.json();
      },
      [path, data],
    );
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
  await drag(-300, 0, 50, 20);
  assert.equal(await x(), "0");
  await click("reset");
  await p.click('[data-mode="translate"]');
  await p.waitForTimeout(300);
  await drag(55, 0, 61, 0);
  console.log("move", await x());
  assert(+(await x()) > 10);
  await click("undo");
  assert.equal(await x(), "0");
  await click("redo");
  assert(+(await x()) > 10);
  await click("center");
  assert.equal(await x(), "0");
  await p.fill("#paperWidth", "100");
  assert.equal(await p.inputValue("#width"), "78");
  await click("undo");
  await click("motionTab");
  await click("addFx");
  await click("undo");
  assert.equal(await p.locator("#effects details").count(), 0);
  await click("sceneTab");
  await click("save");
  await click("createCard");
  await p.waitForSelector("#bc");
  // Build the input from the tracked card, without a private print export.
  const print = await b.newPage();
  const dog = fs.readFileSync("cards/dog.jpg").toString("base64");
  await print.setContent(
    '<img style="width:170mm;max-height:260mm;object-fit:contain" src="data:image/jpeg;base64,' +
      dog +
      '">',
  );
  const pdf = await print.pdf({ format: "A4" });
  await print.close();
  await p.setInputFiles("#sourceFile", {
    name: "dog-a4.pdf",
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await p.waitForFunction(
    () =>
      !document.querySelector("#pages").hidden &&
      !document.querySelector("#bc").hidden,
  );
  await click("bpreview");
  console.log("pdf", await p.innerText("#bstate"));

  await p.setInputFiles("#sourceFile", "seed/canyon.jpg");
  await p.waitForFunction(() =>
    document.querySelector("#bstate").textContent.includes("810"),
  );
  await click("btest");
  await p.waitForSelector("#bsim", { timeout: 30000 });
  await click("bsim");
  await p.waitForFunction(
    () => !document.querySelector("#bsim").disabled,
    null,
    { timeout: 30000 },
  );
  console.log("quality", await p.innerText("#breport"));
  assert((await p.innerText("#breport")).includes("正面 ✓"));
  await click("bstore");
  await p.waitForSelector("#jobList section .row button:text('移除')");
  await click("jobsClose");
  await click("library");
  await p.locator(".asset[data-type=model]").getByText("预览").first().click();
  await p.waitForSelector(".previewModel canvas");
  await click("close");
  await p.waitForTimeout(150);
  console.log("PASS library preview and independent card creation");

  await click("preview");
  await p.waitForSelector("#body a");
  assert.equal(await p.locator("#body img").count(), 0);
  const link = await p.getAttribute("#body a", "href");
  assert(link.startsWith(studio + "p/draft-"));
  assert(!(await fetch(link)).ok);
  assert.equal((await p.request.get(link + "/manifest")).status(), 200);
  await click("close");
  const scene = await p.inputValue("#scenes"),
    first = await api("scenes/" + scene);
  await click("release");
  await p.click("#decision .accent");
  await p.waitForSelector('#heading:text("已发布")');
  assert.equal(await p.locator("#body img").count(), 0);
  await click("close");
  const a = await api("scenes/" + scene),
    second = await api("scenes", { ...first.doc, title: "second" });
  const c = await api("scenes/" + second.id + "/publish", {
    rev: second.rev,
    direct: true,
    inline: true,
  });
  assert(!c.qr && !c.url);
  const group = await api("groups", { name: "地理", members: [scene] });
  const db = new DatabaseSync(dir + "/studio.db", { readOnly: true });
  const releases = () => db.prepare("select * from releases order by id").all();
  const before = releases();
  const pub = await b.newPage({ viewport: { width: 390, height: 844 } });
  pub.on("pageerror", (e) => errors.push(e.message));
  const qr = async (url) =>
    (
      await p.request.get(studio + "api/qr?url=" + encodeURIComponent(url))
    ).status();
  assert.equal(await qr(group.url), 200);
  assert.equal(await qr(base + "/scan"), 200);
  for (const path of [
    "/s/" + scene,
    "/v/" + a.live,
    "/p/" + link.split("-").at(-1),
    "/v/" + a.live + "/manifest",
    "/v/" + a.live + "/resource/" + a.doc.target.image,
  ]) {
    assert(!(await fetch(base + path)).ok);
    assert.equal(await qr(base + path), 400);
  }
  assert.equal((await pub.request.get(group.url + "/catalog")).status(), 403);
  await pub.goto(group.url + "?test");
  await pub.waitForSelector("#go:enabled");
  const catalog = async (url) =>
    (await (await pub.request.get(url + "/catalog")).json()).cards;
  const mine = await catalog(group.url);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].works.length, 1);
  const key = mine[0].works[0].id,
    scope = key.split("/")[0],
    url = base + "/v/" + key;
  assert.equal((await pub.request.get(url + "/manifest")).status(), 200);
  assert.equal((await fetch(url + "/manifest")).status, 403);
  assert.equal((await pub.request.get(base + "/scan/catalog")).status(), 403);
  const other = base + "/v/" + scope + "/" + c.live;
  assert.equal((await pub.request.get(other + "/manifest")).status(), 404);
  assert.equal(
    (await pub.request.get(other + "/resource/" + c.doc.target.mind)).status(),
    404,
  );
  await pub.evaluate(
    async (src) => {
      const im = new Image();
      im.src = src;
      await im.decode();
      const c = document.createElement("canvas");
      c.width = 480;
      c.height = 640;
      const ctx = c.getContext("2d");
      navigator.mediaDevices.getUserMedia = async () => {
        setInterval(() => {
          ctx.fillStyle = "#666";
          ctx.fillRect(0, 0, 480, 640);
          ctx.drawImage(im, 90, 108, 300, 424);
        }, 50);
        return c.captureStream(20);
      };
    },
    url + "/resource/" + a.doc.target.image,
  );
  await pub.click("#go");
  await pub.waitForFunction(() => window.sample?.visible, null, {
    timeout: 22000,
  });
  console.log(
    "PASS logged-in preview, QR allowlist, scoped reader + model rendered",
  );
  await pub.goto(base + "/scan");
  await pub.waitForSelector("#go:enabled");
  const all = await catalog(base + "/scan");
  assert.equal(all[0].works.length, 2);
  assert.equal((await pub.request.get(other + "/manifest")).status(), 404);
  await api("groups/" + group.id, {
    rev: group.rev,
    name: "地理",
    members: [c.id],
  });
  assert.equal((await pub.request.get(url + "/manifest")).status(), 404);
  assert.deepEqual(releases(), before);
  db.close();
  assert.deepEqual(errors, []);
  console.log("PASS membership change and total code, release rows unchanged");
} finally {
  await b?.close();
  svc.kill();
}
