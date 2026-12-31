import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { chromium } from "playwright-core";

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
  const context = await b.newContext({
      viewport: { width: 1366, height: 768 },
    }),
    p = await context.newPage(),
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
  const click = (id) => p.click("#" + id);

  const id = await p.inputValue("#scenes");
  const first = await api("scenes/" + id);
  const confirm = () => p.click("#decision .accent");
  const waitTitle = async (name) =>
    p.waitForFunction(
      (name) =>
        document.querySelector("#title").value === name &&
        !document.querySelector("header").inert,
      name,
    );
  const visible = () => p.locator(".workCard:visible").count();
  assert.equal((await fetch(studio + "api/works")).status, 401);
  assert.equal((await fetch(base + "/api/works")).status, 404);
  const other = await api("scenes", { ...first.doc, title: "同图 <测验>" });
  const published = await api("scenes/" + other.id + "/publish", {
    direct: true,
    rev: other.rev,
  });
  const group = await api("groups", {
    name: "地理组",
    members: [id, other.id],
  });
  await p.keyboard.press("Control+k");
  await p.waitForSelector("#workPanel[open]");
  await p.fill("#workQuery", "地理组");
  assert.equal(await visible(), 2);
  await p.click('[data-state="live"]');
  assert.equal(await visible(), 1);
  await p.selectOption("#workGroup", "none");
  assert.equal(await visible(), 0);
  await click("clearFilters");
  assert.equal(await visible(), 2);
  await p.selectOption("#workGroup", group.id);
  await p.fill("#workQuery", "<测验>");
  assert.equal(await visible(), 1);
  await p.click(".copyWork:visible");
  await p.fill("#decision input", "实验副本");
  await confirm();
  await waitTitle("实验副本");
  const copyId = await p.inputValue("#scenes"),
    copy = await api("scenes/" + copyId);
  assert.deepEqual(copy.doc, { ...published.doc, title: "实验副本" });
  assert.equal(copy.live, null);
  assert.equal(copy.releases.length, 0);
  assert(!(await api("groups")).groups[0].members.includes(copyId));
  assert.equal((await api("scenes/" + other.id)).live, published.live);
  console.log("PASS private catalog, search, filters, independent copy");
  await p.fill("#title", "副本修改");
  await click("worksOpen");
  await p
    .getByRole("button", { name: "打开 " + first.doc.title, exact: true })
    .click();
  await waitTitle(first.doc.title);
  assert.equal((await api("scenes/" + copyId)).doc.title, "副本修改");
  await p.reload();
  await waitTitle(first.doc.title);
  await click("release");
  await p.waitForSelector(".publishReview");
  assert.match(await p.innerText(".publishReview"), /地理组/);
  assert.match(await p.innerText(".reviewWarning"), /同图 <测验>/);
  const release = await api("scenes/" + id + "/publish", {
    direct: true,
    rev: first.rev,
  });
  await confirm();
  await p.waitForSelector('output:text("发布版本已变化")');
  await click("release");
  await p.waitForSelector(".publishReview");
  await api("groups", { name: "新增组", members: [id] });
  await confirm();
  await p.waitForSelector('output:text("所属分组已变化")');
  assert.equal((await api("scenes/" + id)).releases.length, 1);
  await p.reload();
  await waitTitle(first.doc.title);
  assert.match(await p.innerText("#liveStatus"), /与草稿一致/);
  await p.fill("#title", "下一课");
  await click("save");
  await p.waitForSelector('#liveStatus:text("草稿有修改")');
  await click("worksOpen");
  await p.click('[data-state="changed"]');
  assert.equal(await visible(), 1);
  await click("worksClose");
  assert.equal((await api("scenes/" + id)).live, release.live);
  console.log(
    "PASS switch saves, reload reopens, publication review and stale publish protection",
  );
  const second = await p.context().newPage();
  await second.goto(p.url());
  await second.waitForSelector("#title");
  await p.fill("#title", "窗口一");
  await click("save");
  await p.waitForSelector('#status:text("已保存")');
  await second.fill("#title", "窗口二");
  await second.click("#save");
  await second.waitForSelector('#save:text("重试保存")');
  await second.click("#rescue");
  await second.click("#decision .accent");
  await second.waitForFunction(
    (id) => document.querySelector("#scenes").value !== id,
    id,
  );
  assert.equal((await api("scenes/" + id)).doc.title, "窗口一");
  const recovery = await api("scenes/" + (await second.inputValue("#scenes")));
  assert.match(recovery.doc.title, /窗口二/);
  assert.equal(recovery.live, null);
  await second.close();
  console.log("PASS two-window conflict preserved both drafts");
  await p.setViewportSize({ width: 390, height: 844 });
  await click("moreStudio");
  await p.waitForSelector("#groups");
  await click("worksOpen");
  await click("worksNew");
  await p.fill("#decision input", "空白项目");
  await confirm();
  await waitTitle("空白项目");
  await click("preview");
  await p.waitForSelector(".missingAction");
  assert.equal(await p.locator(".missingAction").count(), 2);
  await click("close");
  await click("worksOpen");
  for (const width of [320, 390, 720, 768, 951, 1024, 1366]) {
    await p.setViewportSize({ width, height: 800 });
    assert(
      await p.evaluate(() =>
        ["header", "#workPanel", "#workGrid"].every((selector) => {
          const el = document.querySelector(selector);
          return el.scrollWidth <= el.clientWidth + 1;
        }),
      ),
      "overflow at " + width,
    );
  }
  await click("worksClose");
  await p.click('[data-start="cardLibrary"]');
  await p
    .locator(".asset[data-type=image]:visible button")
    .filter({ hasText: "使用" })
    .first()
    .click();
  await p.waitForSelector("#nextAsset:visible");
  assert.match(await p.innerText("#nextAsset"), /导入模型/);
  await p.waitForSelector("#viewport canvas");
  await click("undo");
  await p.waitForSelector(".startOptions");
  assert.deepEqual(errors, []);
  console.log(
    "PASS mobile actions, incomplete draft shortcuts, responsive work picker",
  );
} finally {
  await b?.close();
  svc.kill();
}
