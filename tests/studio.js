import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
const ids = JSON.parse(fs.readFileSync("data/p6-ids.json"));
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage(),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (e) => {
    if (e.type() === "error" && !e.text().includes("404"))
      errors.push(e.text().slice(0, 120));
  });
  await p.goto("http://127.0.0.1:8790/");
  await p.waitForSelector("#viewport canvas");
  for (const [key, id] of Object.entries(ids)) {
    const { doc } = JSON.parse(
      fs.readFileSync(
        "dist/p6/ar-p6/" +
          (key === "canyon" ? "" : key + "/") +
          "manifest.json",
      ),
    );
    await p.waitForFunction(() => !document.querySelector("main").inert);
    await p.selectOption("#scenes", id);
    await p.waitForFunction(
      (title) =>
        document.querySelector("#title").value === title &&
        !document.querySelector("main").inert &&
        document.querySelector("#target").naturalWidth > 0 &&
        document.querySelector("#viewport canvas"),
      doc.title,
    );
    assert(
      (await p.locator("#target").getAttribute("src")).includes(
        doc.target.image.split(".")[0],
      ),
    );
    console.log(key, await p.locator("#mesh").textContent());
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
