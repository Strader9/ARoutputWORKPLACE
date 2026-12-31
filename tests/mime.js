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
  await login();
  assert.equal(await p.locator("#tracks section").count(), 9);
  assert.equal(await p.locator('main').evaluate(el=>getComputedStyle(el).display),'grid')
  for(const [file,mime] of [['editor.js','javascript'],['studio.css','text/css'],['lib/three.js','javascript'],['lib/vio.wasm','application/wasm']]){
   for(const enc of ['gzip','identity']){
    const response=await p.request.get(studio+'r721/'+file,{headers:{'Accept-Encoding':enc}})
    assert.equal(response.status(),200)
    assert(response.headers()['content-type'].includes(mime),response.headers()['content-type'])
    if(enc==='gzip'&&!file.endsWith('.wasm'))assert.equal(response.headers()['content-encoding'],'gzip')
   }
  }
  assert.equal((await fetch(base+'/r721/editor.js')).status,404)
  console.log('PASS CSS, module, WASM headers and grid')
  await p.fill("#title", "登录测试");
  await p.click("#save");
  await p.waitForSelector('output:text("草稿已保存")');
  await p.click("#release");
  await p.waitForSelector('#heading:text("已发布")');
  await p.waitForFunction(
    () => document.querySelector("#body img")?.naturalWidth > 0,
  );
  const link = await p.getAttribute("#body a", "href");
  assert.equal(link, base + "/s/000000000000");
  await p.click("#close");
  await p.click("#library");
  await p.locator(".asset").first().getByText("重命名").click();
  await p.fill("#decision input", "测试素材");
  await p.click("#decision .accent");
  await p.waitForSelector('.asset b:text("测试素材")');
  await p.locator(".asset").first().getByText("移出").click();
  await p.click("#decision button[type=button]");
  await p.click("#close");
  await p.fill("#title", "未保存测试");
  await p.click("#signout button");
  await p.click("#decision button[type=button]");
  await p.click("#save");
  await p.click("#signout button");
  await p.waitForURL(studio + "login");
  assert.equal((await p.request.get(studio + "api/scenes")).status(), 401);
  await login();
  await p.click("#new");
  await p.fill("#decision input", "   ");
  assert(await p.isDisabled("#decision .accent"));
  await p.keyboard.press("Escape");
  await p.click("#new");
  await p.fill("#decision input", "新建测试");
  await p.keyboard.press("Enter");
  await p.waitForSelector("#empty");
  assert.equal(await p.inputValue("#title"), "新建测试");
  assert.equal(await p.locator("#tracks section").count(), 0);
  await p.reload();
  await p.waitForFunction(
    () => document.querySelector("#title").value === "新建测试",
  );
  await p.fill("#title","草稿切换测试");await p.selectOption("#scenes", "000000000000");
  await p.waitForSelector("#viewport canvas");
  assert.equal(await p.locator("#tracks section").count(), 9);
  assert.equal(await p.locator('main').evaluate(el=>getComputedStyle(el).display),'grid')
  for(const [file,mime] of [['editor.js','javascript'],['studio.css','text/css'],['lib/three.js','javascript'],['lib/vio.wasm','application/wasm']]){
   for(const enc of ['gzip','identity']){
    const response=await p.request.get(studio+'r721/'+file,{headers:{'Accept-Encoding':enc}})
    assert.equal(response.status(),200)
    assert(response.headers()['content-type'].includes(mime),response.headers()['content-type'])
    if(enc==='gzip'&&!file.endsWith('.wasm'))assert.equal(response.headers()['content-encoding'],'gzip')
   }
  }
  assert.equal((await fetch(base+'/r721/editor.js')).status,404)
  console.log('PASS CSS, module, WASM headers and grid')
  console.log(
    "PASS new project, cancel, rename, persistence, original scene retained",
  );
  reset();
  assert.equal((await p.request.get(studio + "api/scenes")).status(), 401);
  const reader = await b.newPage();
  await reader.goto(link);
  await reader.click("#demo");await reader.waitForFunction(()=>window.sample?.index===80,null,{timeout:55000});assert(await reader.evaluate(()=>sample.cloud>=24&&sample.calls>0));await reader.reload();await reader.click("#manual");
  await reader.waitForSelector('#state:text("手动查看")');
  console.log(
    "PASS setup, login, account reset, access control, save, release, logout and public reader",
  );
} finally {
  svc.kill();
  await b.close();
}


