import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { createHash } from "node:crypto";
import QR from "qrcode";
const db = new DatabaseSync("data/studio.db", { readOnly: true });
const scene = db
  .prepare("SELECT * FROM scenes WHERE id=?")
  .get(process.argv[2] || "375823255db6");
if (!scene) throw Error("未找到作品");
const doc = JSON.parse(scene.doc);
const image = JSON.parse(
  db.prepare("SELECT meta FROM assets WHERE id=?").get(doc.target.image).meta,
);
const dest = "dist/portrait/ar-portrait-p5/";
if (fs.existsSync(dest + "resource")) {
  const expected = [doc.target.image, doc.target.mind, doc.node.model];
  if (
    fs
      .readdirSync(dest + "resource")
      .some((f) => !expected.includes(f.split(".")[0]))
  )
    throw Error("输出目录包含其他作品素材，请先另存旧目录");
}
fs.mkdirSync(dest + "resource", { recursive: true });
for (const [obj, key, ext] of [
  [doc.target, "image", image.type],
  [doc.target, "mind", "mind"],
  [doc.node, "model", "glb"],
]) {
  const id = obj[key],
    bytes = fs.readFileSync("data/" + id);
  if (createHash("sha256").update(bytes).digest("hex") !== id)
    throw Error("素材摘要不符");
  obj[key] = id + "." + ext;
  fs.writeFileSync(dest + "resource/" + obj[key], bytes);
}
for (const path of [
  "lib",
  "app.js",
  "placement.js",
  "view.js",
  "batch.js",
  "motion.js",
  "vio-client.js",
  "vio-worker.js",
  "occlusion.js",
  "replay.js",
  "table.js",
]) {
  fs.cpSync("public/" + path, dest + path, {
    recursive: true,
    filter: (src) => !src.endsWith("plane.wasm"),
  });
}
const page = fs
  .readFileSync("public/player.html", "utf8")
  .replace("WEB AR", "AR · P5")
  .replace("<html lang", "<html data-export lang")
  .replace('<base href="/" />', '<base href="./" />');
if (!page.includes("data-export") || !page.includes('base href="./"'))
  throw Error("播放器入口格式不正确");
fs.writeFileSync(
  dest + "manifest.json",
  JSON.stringify({ doc, image, rev: scene.rev }),
);
fs.writeFileSync(dest + "index.html", page);
await QR.toFile(
  "dist/AR-portrait-P5-QR.png",
  "https://ar.example.com/ar-portrait-p5/",
  { width: 720, margin: 4 },
);
console.log(doc.title, scene.rev, dest);
