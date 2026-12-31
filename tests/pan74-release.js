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
  for(let i=0;i<50;i++){try{await fetch(studio);break}catch{await p.waitForTimeout(100)}};assert.equal((await fetch(studio)).status,503);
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
  console.log(
    "PASS new project, cancel, rename, persistence, original scene retained",
  );
  reset();
  assert.equal((await p.request.get(studio + "api/scenes")).status(), 401);
  const reader = await b.newPage({hasTouch:true,isMobile:true,viewport:{width:390,height:781}});await reader.route("**/r721/app.js",async r=>{const resp=await r.fetch();const body=(await resp.text()).replace("boot().catch","window.panTest=()=>[framing?.x,framing?.y,size];boot().catch");await r.fulfill({response:resp,body})});
  await reader.goto(link);
  await reader.click("#demo");await reader.waitForFunction(()=>window.sample?.index===80,null,{timeout:55000});assert(await reader.evaluate(()=>sample.cloud>=24&&sample.calls>0));await reader.click('#screen')
const c=await reader.context().newCDPSession(reader)
const pan=async dy=>{
for(const i of [0,1,2,3,4,5])await c.send("Input.dispatchTouchEvent",{type:i?"touchMove":"touchStart",touchPoints:[-1,1].map((s,j)=>({x:195+s*55,y:280+i*dy/5,id:j+1}))})
await c.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]})
await reader.waitForTimeout(200)
}
await reader.click("#zero");await pan(125)
const m=await reader.evaluate(()=>panTest())
console.log("P7 projected displacement",m[1]*781,m[2])
assert(Math.abs(m[1]*781-125)<1&&Math.abs(m[2]-1)<.01)
await reader.reload();await reader.click("#manual");
  await reader.waitForSelector('#state:text("手动查看")');
  console.log(
    "PASS setup, login, account reset, access control, save, release, logout and public reader",
  );
} finally {
  svc.kill();
  await b.close();
}


