import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paper-deploy-"));
const root = process.argv[2];
const admin = "http://127.0.0.1:18880",
  pub = "http://127.0.0.1:18881/ar7";
let svc;
async function start() {
  svc = spawn(process.execPath, ["start.js"], {
    cwd: root,
    env: { ...process.env, DATA_DIR: dir, PORT: 18880, PUBLIC_ORIGIN: pub },
    windowsHide: true,
  });
  svc.stderr.pipe(process.stderr);
  await new Promise((ok, bad) => {
    svc.stdout.once("data", ok);
    svc.once("exit", () => bad(Error("start failed")));
  });
}
async function stop() {
  if (svc && svc.exitCode === null)
    await new Promise((ok) => {
      svc.once("exit", ok);
      svc.kill();
    });
}
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  await start();
  const link = pub + "/s/000000000000";
  const p = await b.newPage();
  p.on("pageerror", console.error);
  await p.goto(admin);
  await p.waitForSelector("#viewport canvas");
  assert.equal(await p.locator("#tracks section").count(), 9);
  await p.click("#published");
  assert.equal(await p.getAttribute("#body a", "href"), link);
  await p.click("#close");
  await p.fill("#title", "P7 restart test");
  await p.click("#release");
  await p.waitForSelector('#heading:text("已发布")');
  assert.equal(await p.getAttribute("#body a", "href"), link);
  const v = (await fetch(link)).url;
  await stop();
  await start();
  assert.equal((await fetch(link)).url, v);
  assert.equal(
    (await (await fetch(v + "/manifest")).json()).doc.title,
    "P7 restart test",
  );
  await p.goto(link);
  await p.click("#demo");
  await p.waitForFunction(() => window.sample?.index === 80, null, {
    timeout: 55000,
  });
  assert(await p.evaluate(() => sample.calls > 0 && sample.cloud >= 24));
  console.log(
    "PASS standalone deployment, persistent publish, stable URL, 3D playback",
  );
} finally {
  await b.close();
  await stop();
}
