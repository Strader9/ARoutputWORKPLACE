import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ar-login-"));
const base = "http://127.0.0.1:18921/ar7",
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
    PORT: 18920,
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
  const p = await b.newPage();
  await p.addInitScript(() => {
    window.prompt = window.confirm = () => {
      throw Error("Unsupported native dialog");
    };
  });
  p.on("pageerror", console.error);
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
  await p.fill("[name=password]", password);
  await p.click("button");
  await p.waitForSelector("#viewport canvas");
  const c = await p.context().newCDPSession(p);
  await c.send("Network.enable");
  await c.send("Network.clearBrowserCache");
  await c.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 120,
    downloadThroughput: 1250000,
    uploadThroughput: 1250000,
  });
  p.setDefaultTimeout(35000);
  const start = Date.now();
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.waitForFunction(
    () =>
      document.querySelector("#scenes").value &&
      !document.querySelector("main").inert,
  );
  console.log("editable", Date.now() - start);
  await p.waitForSelector("#viewport canvas");
  const bytes = () =>
    p.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .reduce((n, r) => n + r.transferSize, 0),
    );
  console.log("preview", Date.now() - start, await bytes());
  const probe = async (label, fn) => {
    const t = Date.now(),
      s = await bytes();
    await fn();
    await p.waitForFunction(() => !document.querySelector("main").inert);
    console.log(
      label,
      Date.now() - t,
      (await bytes()) - (label === "reload" ? 0 : s),
    );
  };
  await probe("library", async () => {
    await p.click("#library");
    await p.waitForSelector(".asset");
  });
  await probe("reuse GLB", async () => {
    await p
      .locator(".asset")
      .filter({ hasText: "GLB" })
      .first()
      .getByText("使用")
      .click();
    await p.waitForSelector("#modal", { state: "hidden" });
  });
  await p.fill("#width", "98");
  await probe("save", () => p.click("#save"));
  await p.fill("#width", "99");
  await probe("publish modified", async () => {
    await p.click("#release");
    await p.waitForFunction(
      () => document.querySelector("#body img")?.naturalWidth > 0,
    );
  });
  await p.click("#close");
  await probe("reload", async () => {
    await p.reload();
    await p.waitForSelector("#viewport canvas");
  });
  const uploads = [];
  p.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/assets/"))
      uploads.push(r.url().split("/").at(-1));
  });
  const upload = (id, f) =>
    probe(f, async () => {
      await p.setInputFiles("#" + id + "File", f);
      await p.waitForFunction(
        () => !document.querySelector("header").inert,
        null,
        { timeout: 55000 },
      );
    });
  await upload("glb", "kit/dog.glb");
  assert.equal(await p.locator("#tracks section").count(), 9);
  await upload("img", "dist/P7-dog.jpg");
  assert.equal(uploads.length, 0);
  await upload("img", "cards/dog.jpg");
  assert.deepEqual(uploads.sort(), ["image", "mind"]);
  await p.waitForSelector("#viewport canvas");
  await upload("img", "cards/dog.jpg");
  assert.equal(uploads.length, 2);
  await upload("glb", "kit/heart.glb");
  await p.waitForSelector("#viewport canvas");
  assert.equal(uploads.length, 3);
  await p.click("#preview");
  await p.waitForSelector("#body a");
  const url = await p.getAttribute("#body a", "href");
  const { doc } = await (await fetch(url + "/manifest")).json();
  const glb = Buffer.from(
    await (await fetch(url + "/resource/" + doc.node.model)).arrayBuffer(),
  );
  assert(glb.equals(fs.readFileSync("kit/heart.glb")));
  console.log("PASS model bytes", glb.length);
  const q = await b.newPage();
  await q.goto(url);
  await q.click("#manual");
  await q.waitForSelector('#state:text("手动查看")');
  const digest = await q.getAttribute("#sync", "data-digest");
  await p.click("#close");
  await p.fill("#width", "112");
  await p.click("#save");
  await q.waitForFunction(
    (d) => document.querySelector("#sync").dataset.digest !== d,
    digest,
  );
  console.log("PASS upload and live update");
} finally {
  svc.kill();
  await b.close();
}
