import { chromium } from "playwright-core";
import express from "express";
import assert from "node:assert/strict";
const server = express()
  .use(express.static("dist/p6"))
  .listen(18968, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
});
try {
  for (const id of ["canyon", "dog", "long", "sky", "heart", "flow"]) {
    const p = await b.newPage({ viewport: { width: 390, height: 844 } });
    p.on("pageerror", console.error);
    p.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 160));
    });
    await p.goto("http://127.0.0.1:18968/ar-p6/?s=" + id);
    await p.click("#demo");
    await p.waitForFunction(
      () =>
        window.sample?.index === 80 ||
        document.querySelector("#state").innerText.includes("停止"),
      null,
      { timeout: 45000 },
    );
    const data = await p.evaluate(() => [
      window.sample?.calls,
      window.sample?.n,
      window.sample?.cloud,
      document.querySelector("#state").textContent,
      document.querySelector("footer img").src,
    ]);
    console.log(id, data);
    await p.screenshot({ path: "tests/" + id + "-p6.png" });
    if (!(data[0] > 0 && data[1] >= 16 && data[2] >= 24)) process.exitCode = 1;
    await p.close();
  }
} finally {
  await b.close();
  server.close();
}
