import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { createHash } from "node:crypto";
import QR from "qrcode";
const db = new DatabaseSync("data/studio.db", { readOnly: true });

const ids = JSON.parse(fs.readFileSync("data/p6-ids.json"));
const dogId = process.env.DOG_SCENE;
if (dogId) ids.dog = dogId;
const root = dogId ? "dist/p61/ar-p6/" : "dist/p6/ar-p6/";
for (const [key, sceneId] of Object.entries(ids)) {
  if (!["canyon", "dog", "long", "sky", "heart", "flow"].includes(key))
    throw Error("未知作品");
  const scene = db.prepare("SELECT * FROM scenes WHERE id=?").get(sceneId);
  if (!scene) throw Error("未找到作品");
  if (dogId && key === "dog") {
    const released = db
      .prepare("SELECT doc,num FROM releases WHERE id=? AND scene=?")
      .get(scene.live, sceneId);
    if (!released) throw Error("小狗岛尚未发布");
    scene.doc = released.doc;
    scene.rev = released.num;
    await QR.toFile(
      "dist/Dog-P61.png",
      "https://ar.example.com/ar-p6/?s=dog",
      { width: 720, margin: 4 },
    );
  }
  const doc = JSON.parse(scene.doc);
  const image = JSON.parse(
    db.prepare("SELECT meta FROM assets WHERE id=?").get(doc.target.image).meta,
  );
  const dest = root + (key === "canyon" ? "" : key + "/");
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

  fs.writeFileSync(
    dest + "manifest.json",
    JSON.stringify({ doc, image, rev: scene.rev }),
  );
  console.log(key, doc.title, scene.rev);
}
for (const path of [
  "lib",
  "app.js","player.css",
  "placement.js",
  "view.js",
  "gestures.js",
  "batch.js",
  "motion.js",
  "vio-client.js",
  "vio-worker.js",
  "occlusion.js",
  "replay.js",
  "table.js",
  "space.js",
]) {
  fs.cpSync("public/" + path, root + path, {
    recursive: true,
    filter: (src) => !src.endsWith("plane.wasm"),
  });
}
const page = fs
  .readFileSync("public/player.html", "utf8")

  .replace("<html lang", "<html data-export lang")
  .replace('<base href="/" />', '<base href="./" />');
if (!page.includes("data-export") || !page.includes('base href="./"'))
  throw Error("播放器入口格式不正确");

fs.writeFileSync(root + "index.html", page);
await QR.toFile("dist/P6-QR.png", "https://ar.example.com/ar-p6/", {
  width: 720,
  margin: 4,
});

