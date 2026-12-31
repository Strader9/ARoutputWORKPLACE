import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const base = "http://127.0.0.1:18790";
const server = spawn(process.execPath, ["server.js"], {
  env: {
    ...process.env,
    PORT: 18790,
    DATA_DIR: mkdtempSync(tmpdir() + "/atlas-"),
  },
  windowsHide: true,
});
server.stderr.pipe(process.stderr);
await new Promise((resolve) => server.stdout.once("data", resolve));
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 850 },
  });
  function monitor(p) {
    p.on("pageerror", console.error);
    p.on("console", (m) => {
      if (m.type() === "error") console.error(m.text().slice(0, 200));
    });
  }
  monitor(page);
  page.setDefaultTimeout(16000);
  await page.goto(base);
  await page.waitForSelector("#viewport canvas");
  await page.waitForTimeout(500);
  await page.screenshot({ path: "tests/editor.png" });
  await page.setInputFiles("#imgFile", "seed/portrait.jpg");
  await page.waitForFunction(
    () => !document.querySelector("header").inert,
    null,
    { timeout: 45000 },
  );
  await page.fill("#x", "15");
  await page.click("#save");
  await page.waitForSelector("output:not([hidden])");
  const player = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  monitor(player);
  async function preview() {
    await page.click("#preview");
    await page.waitForSelector('#heading:text("预览草稿")');
    const link = await page.locator("#body a").first().getAttribute("href");
    await player.goto(link);
    await player.waitForSelector("#go:enabled", { timeout: 16000 });
    await player.click("#manual");
    await player.waitForSelector('#state:text("手动查看")');
    await player.click("#back");
    await player.waitForSelector("#go:enabled");
    await page.click("#close");
    return link.split("/").at(-1);
  }
  async function publish() {
    await page.click("#release");

    await page.waitForSelector('#heading:text("已发布")');
    const url = await page.locator("#body a").first().getAttribute("href");
    await page.click("#close");
    return url;
  }
  const token = await preview();
  await player.click("#demo");
  await player.waitForFunction(
    () =>
      window.sample?.index === 80 ||
      document.querySelector("#state").textContent.includes("停止"),
    null,
    { timeout: 30000 },
  );
  console.log(await player.locator("body").innerText());
  assert(await player.evaluate(() => sample.n >= 16 && sample.calls > 0));
  const url = await publish();
  const endpoint = base + "/api/scenes/" + url.split("/").at(-1);
  const original = (await fetch(url)).url;
  const stale = await preview();
  await page.fill("#title", "新版本");
  await page.click("#save");
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("v3"),
  );
  const post = async (path, body) =>
    fetch(endpoint + path, {
      method: "POST",
      headers: { "x-studio": "1", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal((await post("/publish", { token: stale })).status, 409);
  await preview();
  assert.equal(await publish(), url);
  assert.notEqual((await fetch(url)).url, original);
  page.on("dialog", (d) => d.accept());
  await page.click("#history button:enabled");
  await page.click("#decision .accent");
  await page.waitForFunction(
    () => document.querySelector("#history button").disabled === false,
  );
  assert.equal((await fetch(url)).url, original);
  await page.setInputFiles("#glbFile", "seed/canyon.glb");
  await page.waitForFunction(
    () => !document.querySelector("header").inert,
  );
  await page.selectOption("#policy", "paper");
  await page.click("#save");
  await preview();
  assert(await player.locator("#demo").isHidden());
  console.log(
    "PASS preview, simulation, conflict, release, fixed link, rollback",
  );
} finally {
  await browser.close();
  server.kill();
}

