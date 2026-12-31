import { chromium } from "playwright-core";
import fs from "node:fs";
import express from "express";
import QR from "qrcode";
const scenes = [
  ["dog", "小狗岛", "ISLAND LIFE", "#c5ecdb", "#086c5a", "#fa9331", 13, -17],
  ["long", "峡谷长轨", "LONG RAIL", "#fee3b9", "#a94227", "#295769", 0, 8],
  ["sky", "云上峡谷", "SKY CANYON", "#cde5fb", "#284c80", "#f79143", -8, -19],
  [
    "heart",
    "心脏结构",
    "HEART STRUCTURE",
    "#ffded6",
    "#9b2737",
    "#16756e",
    0,
    0,
  ],
  ["flow", "冠脉血流", "CORONARY FLOW", "#e2defd", "#594187", "#e45349", 0, 23],
];
fs.mkdirSync("cards", { recursive: true });
const server = express()
  .use(express.static("public"))
  .use("/kit", express.static("kit"))
  .listen(18965, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader", "--no-sandbox"],
});
try {
  for (const [i, config] of scenes.slice(0,1).entries()) {
    const [id, title, en, bg, ink, accent, rx, ry] = config;
    const page = await b.newPage();
    page.on("pageerror", console.error);
    await page.goto("http://127.0.0.1:18965/player.html");
    const link = "https://ar.example.com/ar7/s/000000000000";
    await QR.toFile("dist/P7-Dog-QR.png",link,{width:720,margin:4});const qr = await QR.toDataURL(link, { width: 240, margin: 3 });
    const { card, clips, ratio } = await page.evaluate(
      async ({ id, title, en, bg, ink, accent, i, rx, ry, qr }) => {
        const T = await import("./lib/three.js"),
          { GLTFLoader } = await import("./lib/GLTFLoader.js");
        const g = await new GLTFLoader().loadAsync("/kit/" + id + ".glb");
        const box = new T.Box3().setFromObject(g.scene),
          size = box.getSize(new T.Vector3());
        const root = new T.Group();
        root.add(g.scene);
        g.scene.position.sub(box.getCenter(new T.Vector3()));
        root.rotation.set((rx * Math.PI) / 180, (ry * Math.PI) / 180, 0);
        const bounds = new T.Box3().setFromObject(root, true),
          center = bounds.getCenter(new T.Vector3()),
          ext = bounds.getSize(new T.Vector3());
        root.position.sub(center);
        const s = Math.max(ext.x, ext.y) * 0.54;
        const scene = new T.Scene(),
          camera = new T.OrthographicCamera(-s, s, s, -s, 0.01, 20 * s);
        camera.position.z = 6 * s;
        const light = new T.DirectionalLight(0xfff3ea, 2.5);
        light.position.set(2, 3, 4);
        scene.add(light, new T.HemisphereLight(0xffffff, 0xffebdf, 2), root);
        const renderer = new T.WebGLRenderer({
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
        });
        renderer.setSize(900, 900);
        renderer.render(scene, camera);
        const canvas = document.createElement("canvas");
        canvas.width = 900;
        canvas.height = 1200;
        const c = canvas.getContext("2d");
        function rect(x, y, w, h, color) {
          c.fillStyle = color;
          c.fillRect(x, y, w, h);
        }
        rect(0, 0, 900, 1200, bg);
        c.strokeStyle = ink;
        c.lineWidth = 3;
        c.strokeRect(18, 18, 864, 1164);
        let seed = 31 + i * 198;
        const rand = () =>
          (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
        for (let j = 0; j < 60; j++) {
          const x = 38 + rand() * 810,
            y = 170 + rand() * 745,
            l = rand() * 25 + 7;
          c.save();
          c.translate(x, y);
          c.rotate(rand() * 4);
          c.fillStyle = [ink, "white", accent][j % 3];
          c.globalAlpha = 0.8;
          c.beginPath();
          c.moveTo(-l, 0);
          c.lineTo(0, -l * 0.45);
          c.lineTo(l, l);
          c.lineTo(0, l * 0.4);
          c.fill();
          c.restore();
        }
        c.lineWidth = 2;
        c.strokeStyle = ink;
        c.globalAlpha = 0.48;
        for (let j = 0; j < 5; j++) {
          c.beginPath();
          c.ellipse(450, 552, 385 - j * 12, 270 - j * 7, i * 0.71, 0.25, 5.6);
          c.stroke();
        }
        c.globalAlpha = 1;
        function text(str, x, y, size, color = ink) {
          c.font = "bold " + size + 'px "Microsoft YaHei",sans-serif';
          c.fillStyle = color;
          c.fillText(str, x, y);
        }
        text("纸境 AR   /   " + en, 52, 79, 26);
        text(title, 48, 163, 69);
        text("0" + (i + 2), 715, 138, 98);
        c.drawImage(renderer.domElement, 63, 169, 774, 774);
        rect(42, 956, 816, 3, ink);
        text("扫码进入  ·  对准整张图卡", 55, 1031, 32);
        text("SCAN  /  EXPLORE IN AR", 55, 1087, 21);
        for (let j = 0; j < 54; j++)
          rect(
            55 + j * 9,
            1119,
            rand() * 6 + 1,
            rand() * 28 + 6,
            j % 6 ? ink : accent,
          );
        const code = new Image();
        code.src = qr;
        await code.decode();
        c.drawImage(code, 662, 974, 194, 194);
        return {
          card: canvas.toDataURL("image/jpeg", 0.95).split(",")[1],
          clips: g.animations.map((a) => a.name),
          ratio: size.height || size.y / size.x,
        };
      },
      { id, title, en, bg, ink, accent, i, rx, ry, qr },
    );
    fs.writeFileSync("dist/P7-" + id + ".jpg", Buffer.from(card, "base64"));
    fs.writeFileSync(
      "dist/P7-" + id + ".json",
      JSON.stringify({ id, title, clips, ratio, rx, ry }),
    );
    console.log(id, ratio, clips.length);
    await page.close();
  }
} finally {
  await b.close();
  server.close();
}

