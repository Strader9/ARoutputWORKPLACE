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

  await p.setViewportSize({width:1300,height:740})
  await p.waitForTimeout(800)
  await p.screenshot({path:'guide78/studio.png'})
  await p.click("#new");await p.fill("#decision input","小狗岛练习")
  await p.locator('#decision').screenshot({path:'guide78/new.png'})
  await p.keyboard.press('Escape')
  await p.locator("#tracks section").first().scrollIntoViewIfNeeded()
  await p.locator("#tracks section").first().screenshot({path:'guide78/track.png'})
  await p.click("#release");await p.waitForSelector('#heading:text("已发布")')
  const link=await p.getAttribute("#body a","href")
  const q=await b.newPage({hasTouch:true,isMobile:true,viewport:{width:390,height:781}})
  await q.goto(link);await q.waitForSelector('#go:enabled')
  await q.screenshot({path:'guide78/phone.png'})
  await q.click('#demo');await q.waitForFunction(()=>window.sample?.index===80,null,{timeout:55000});await q.click('#screen');await q.click('#zero')
  await q.screenshot({path:'guide78/orbit.png'})
}finally{svc.kill();await b.close()}
