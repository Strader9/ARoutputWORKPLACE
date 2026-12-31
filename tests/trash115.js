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
  const id = await p.inputValue("#scenes");
  const act = () => p.click("#decision .accent");
  const go = async (id) => {
    await p.click("#" + id);
  };
  await go("deleteScene");
  await p.click("#decision button:first-of-type");
  await p.waitForFunction(() => !document.querySelector("header").inert);
  assert.equal((await api("scenes")).length, 1);
  await go("release");
  await act();
  await p.waitForSelector('#heading:text("已发布")');
  await go("close");
  const work = await api("scenes/" + id);
  const other = await api("scenes", { ...work.doc, title: "同素材" });
  const second = await api("scenes/" + other.id + "/publish", {
    direct: true,
    rev: other.rev,
  });
  const group = await api("groups", { name: "演示", members: [id, other.id] });
  const preview = await api("scenes/" + id + "/preview", { rev: work.rev });
  const viewer = await b.newPage();
  const catalog = async (url) =>
    (await (await viewer.request.get(url + "/catalog")).json()).cards.flatMap(
      (c) => c.works,
    );
  await viewer.request.get(group.url);
  await viewer.request.get(base + "/scan");
  const entry = (await catalog(group.url)).find((w) =>
    w.id.endsWith(work.live),
  );
  const old = base + "/v/" + entry.id;
  assert.equal((await viewer.request.get(old + "/manifest")).status(), 200);
  assert(
    !(await viewer.request.get(studio + "api/trash", { maxRedirects: 0 })).ok(),
  );
  await assert.rejects(
    api("scenes/" + id + "/trash", { rev: work.rev, live: null }),
    /修改或发布/,
  );
  await p.fill("#title", "编辑未保存");
  await go("deleteScene");
  assert((await p.innerText("#decision")).includes("下架"));
  await act();
  await p.waitForFunction(
    (id) => document.querySelector("#scenes").value !== id,
    id,
  );
  assert.equal(await p.inputValue("#scenes"), other.id);
  assert.equal((await catalog(group.url)).length, 1);
  assert.equal((await catalog(base + "/scan")).length, 1);
  assert.equal((await viewer.request.get(old + "/manifest")).status(), 404);
  assert.equal(
    (
      await viewer.request.get(old + "/resource/" + work.doc.node.model)
    ).status(),
    404,
  );
  assert.equal((await p.request.get(preview.url + "/manifest")).status(), 410);
  assert.equal((await api("scenes/" + other.id)).live, second.live);
  assert.deepEqual((await api("groups")).groups[0].members, [other.id]);
  await assert.rejects(
    api("groups/" + group.id, { ...group, members: [] }),
    /其他窗口/,
  );
  await go("trash");
  await p.click(".trashRow button");
  await act();
  await p.waitForFunction(
    (id) => document.querySelector("#scenes").value === id,
    id,
  );
  const restored = await api("scenes/" + id);
  assert.equal(restored.doc.title, "编辑未保存");
  assert.equal(restored.live, work.live);
  assert.deepEqual(restored.releases, work.releases);
  assert.equal((await catalog(group.url)).length, 2);
  assert.equal((await catalog(base + "/scan")).length, 2);
  assert.deepEqual(await api("trash"), []);
  assert.equal((await p.request.get(preview.url + "/manifest")).status(), 410);
  await assert.rejects(
    api("scenes/" + id + "/trash", { rev: work.rev, live: work.live }),
    /修改或发布/,
  );
  await api("scenes/" + other.id + "/trash", {
    rev: second.rev,
    live: second.live,
  });
  await go("deleteScene");
  await act();
  await p.waitForFunction(
    () => document.querySelector("#title").value === "空白作品",
  );
  assert.equal((await api("scenes")).length, 1);
  assert.equal((await api("trash")).length, 2);
  assert.equal((await catalog(group.url)).length, 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS cancel, live delete, shared assets, preview invalidation, group conflict, restore and last-scene fallback",
  );
} finally {
  await b?.close();
  svc.kill();
}
