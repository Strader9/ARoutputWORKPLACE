import { chromium } from "playwright-core";
import fs from "node:fs";
import express from "express";
const server = express()
  .use(express.static("public"))
  .use("/cards", express.static("cards"))
  .listen(18966, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
});
try {
  const ids = ["dog", "long", "sky", "heart", "flow"];
  for (const id of ids) {
    const p = await b.newPage();
    await p.goto("http://127.0.0.1:18966/lib/three.js");
    const bytes = await p.evaluate(async (id) => {
      const { Compiler } = await import("/lib/mindar-image.prod.js");
      const img = new Image();
      img.src = "/cards/" + id + ".jpg";
      await img.decode();
      const c = new Compiler();
      await c.compileImageTargets([img], () => {});
      return Array.from(c.exportData());
    }, id);
    fs.writeFileSync("cards/" + id + ".mind", Buffer.from(bytes));
    await p.close();
    console.log(id, bytes.length);
  }
  const p = await b.newPage();
  await p.goto("http://127.0.0.1:18966/lib/three.js");
  await p.setContent(
    "<style>@page{size:A4;margin:0}body{margin:0}section{break-after:page;width:210mm;height:290mm;display:grid;place-items:center}img{width:180mm}</style>" +
      ids
        .map((id) => '<section><img src="/cards/' + id + '.jpg"></section>')
        .join(""),
  );
  await p.pdf({ path: "dist/P6-Cards-A4.pdf", preferCSSPageSize: true });
} finally {
  await b.close();
  server.close();
}
