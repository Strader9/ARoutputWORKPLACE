#!/bin/sh
set -eu
cd /opt/paper-ar-p7
test -f runtime/server.js && test -f data/studio.db && test -f runtime/auth.js && grep -q 'api/known' runtime/server.js || { echo 'P7.2 installation not found'; exit 1; }
bak="server-before-721-$(date +%Y%m%d-%H%M%S).js"
cp -p runtime/server.js "$bak"
echo "Backup: $bak"
cat > runtime/server.js.new <<'END_SERVER_721'
import { createReadStream, statSync } from "node:fs";
import { createGzip, gzip } from "node:zlib";
import { pipeline } from "node:stream";
import { promisify } from "node:util";
import { studioAuth } from "./auth.js";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { imageSize } from "image-size";
import { decode } from "@msgpack/msgpack";
import QR from "qrcode";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const dir = resolve(process.env.DATA_DIR || "data"),
  port = Number(process.env.PORT || 8790);
mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(dir + "/studio.db");
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,name TEXT NOT NULL,mind TEXT,hidden INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS following(token TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,kind TEXT,meta TEXT);
CREATE TABLE IF NOT EXISTS scenes(id TEXT PRIMARY KEY,rev INTEGER,doc TEXT,live TEXT);
CREATE TABLE IF NOT EXISTS snapshots(token TEXT PRIMARY KEY,scene TEXT,rev INTEGER,doc TEXT,digest TEXT,expires INTEGER,seen INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS releases(id TEXT PRIMARY KEY,scene TEXT,num INTEGER,doc TEXT,digest TEXT,created INTEGER,UNIQUE(scene,num));`);
const get = (s, ...p) => db.prepare(s).get(...p),
  run = (s, ...p) => db.prepare(s).run(...p),
  all = (s, ...p) => db.prepare(s).all(...p);
const hash = (b) => createHash("sha256").update(b).digest("hex"),
  uid = () => randomBytes(16).toString("hex");
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(Error(message), { status });
}
function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const v = fn();
    db.exec("COMMIT");
    return v;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
const file = (id) => dir + "/" + id;
function asset(id, kind) {
  const r = get("SELECT * FROM assets WHERE id=?", id);
  check(
    r && (!kind || r.kind === kind) && existsSync(file(r.id)),
    "素材不存在或类型错误",
    404,
  );
  return { id: r.id, kind: r.kind, ...JSON.parse(r.meta) };
}
function ingest(kind, b) {
  check(Buffer.isBuffer(b) && b.length > 0, "文件为空");
  const id = hash(b);
  let m = {};
  try {
    if (kind === "model") {
      check(
        b.toString("ascii", 0, 4) === "glTF" &&
          b.readUInt32LE(4) === 2 &&
          b.readUInt32LE(8) === b.length &&
          b.readUInt32LE(16) === 0x4e4f534a,
        "需要完整 GLB 2.0",
      );
      const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
      check(
        j.scenes?.length && j.nodes?.length && j.meshes?.length,
        "缺少模型节点",
      );
      check(
        ![...(j.buffers || []), ...(j.images || [])].some(
          (x) => x.uri && !x.uri.startsWith("data:"),
        ),
        "请嵌入所有外部资源",
      );
      m = {
        nodes: j.nodes.length,
        clips: (j.animations || []).map((a, i) => a.name || "animation_" + i),
      };
    } else if (kind === "image") {
      const { width, height, type, orientation } = imageSize(b);
      check(
        ["png", "jpg"].includes(type) &&
          (!orientation || orientation === 1) &&
          width * height <= 16000000 &&
          Math.min(width, height) >= 160,
        "请用方向正确的 JPG 或 PNG，短边至少 160 像素，最多 1600 万像素",
      );
      m = { width, height, type };
    } else if (kind === "mind") {
      const d = decode(b),
        t = d.dataList[0];
      check(
        d.v === 2 &&
          d.dataList.length === 1 &&
          t.trackingData.length &&
          t.matchingData.length,
        "识别数据无效",
      );
      const points = t.matchingData.reduce(
        (s, a) => s + a.maximaPoints.length + a.minimaPoints.length,
        0,
      );
      check(points >= 16, "识别图特征过少，请换图");
      m = { width: t.targetImage.width, height: t.targetImage.height, points };
    } else check(false, "未知素材");
  } catch (e) {
    if (e.status) throw e;
    check(false, "素材解析失败");
  }
  if (!existsSync(file(id))) writeFileSync(file(id), b);
  run(
    "INSERT OR IGNORE INTO assets VALUES(?,?,?)",
    id,
    kind,
    JSON.stringify(m),
  );
  return asset(id, kind);
}
function blank(title) {
  return {
    protocol: 1,
    title,
    policy: "optional",
    target: {
      image: "",
      mind: "",
      width: 0.18,
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
    },
    node: {
      model: "",
      width: 120,
      x: 0,
      y: 0,
      z: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      clip: "",
      trigger: "found",
      tracks: [],
    },
  };
}
const verified = new Map();
function verifyAsset(id) {
  const p = file(id),
    st = statSync(p, { bigint: true });
  const stamp = [st.ino, st.size, st.mtimeNs, st.ctimeNs].join("/");
  if (verified.get(id) === stamp) return;
  check(hash(readFileSync(p)) === id, "素材摘要不匹配", 409);
  if (verified.size >= 500) verified.clear();
  verified.set(id, stamp);
}
function validate(d, verify = false) {
  check(
    d?.protocol === 1 &&
      typeof d.title === "string" &&
      d.title.trim() &&
      d.title.length <= 48,
    "标题或协议无效",
  );
  const t = d.target,
    n = d.node,
    i = t.image ? asset(t.image, "image") : null,
    m = t.mind ? asset(t.mind, "mind") : null,
    g = n.model ? asset(n.model, "model") : null;
  check(!!i === !!m, "识别图缺少特征");
  if (verify) check(i && m && g, "请先添加识别图和模型");
  check(
    !i || Math.abs(i.width / i.height / (m.width / m.height) - 1) < 0.01,
    "识别数据与原图尺寸不符",
  );
  check(
    ["paper", "optional", "required"].includes(d.policy) &&
      ["found", "locked", "tap"].includes(n.trigger) &&
      !(d.policy === "paper" && n.trigger === "locked"),
    "锚定和触发条件冲突",
  );
  check(n.clip === "" || g?.clips.includes(n.clip), "所选动画不存在");
  if (n.tracks !== undefined) {
    check(
      Array.isArray(n.tracks) &&
        n.tracks.length <= 128 &&
        new Set(n.tracks.map((a) => a.clip)).size === n.tracks.length,
      "动画重复或数量超限",
    );
    for (const a of n.tracks)
      check(
        g?.clips.includes(a.clip) &&
          Number.isFinite(a.speed) &&
          a.speed >= 0.1 &&
          a.speed <= 4 &&
          Number.isInteger(a.loops) &&
          a.loops >= 0 &&
          a.loops <= 99 &&
          ["found", "tap", "locked"].includes(a.trigger) &&
          !(d.policy === "paper" && a.trigger === "locked"),
        "动画参数无效",
      );
  }
  const range = (v, l, h) => Number.isFinite(v) && v >= l && v <= h;
  check(
    range(t.width, 0.01, 3) &&
      ["left", "right", "top", "bottom"].every((k) => range(t[k], 0, 2000)),
    "印刷尺寸无效",
  );
  check(
    range(n.width, 1, 5000) &&
      [n.x, n.y, n.z].every((v) => range(v, -3000, 3000)) &&
      [n.rx, n.ry, n.rz].every((v) => range(v, -360, 360)),
    "模型变换超出范围",
  );
  if (verify) for (const a of [i, m, g]) verifyAsset(a.id);
}
function scene(id) {
  const r = get("SELECT * FROM scenes WHERE id=?", id);
  check(r, "作品不存在", 404);
  return r;
}
function create(d) {
  validate(d);
  const id = uid().slice(0, 12);
  run("INSERT INTO scenes VALUES(?,1,?,NULL)", id, JSON.stringify(d));
  return id;
}
if (!get("SELECT id FROM scenes LIMIT 1")) {
  if (process.env.EMPTY_STUDIO === "1") create(blank("空白作品"));
  else {
    const seed = (kind, ext) =>
      ingest(
        kind,
        readFileSync(
          (kind === "model" ? "seed/canyon." : "seed/portrait.") + ext,
        ),
      ).id;
    create({
      protocol: 1,
      title: "峡谷穿轨",
      policy: "optional",
      target: {
        image: seed("image", "jpg"),
        mind: seed("mind", "mind"),
        width: 0.2,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      },
      node: {
        model: seed("model", "glb"),
        width: 156,
        x: 0,
        y: 0,
        z: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        clip: "CanyonRide",
        trigger: "found",
      },
    });
  }
}
const origin = "http://127.0.0.1:" + port,
  publicBase = process.env.PUBLIC_ORIGIN || origin;
function info(id) {
  const r = scene(id),
    d = JSON.parse(r.doc);
  return {
    ...r,
    doc: d,
    image: d.target.image ? asset(d.target.image) : null,
    model: d.node.model ? asset(d.node.model) : null,
    mind: d.target.mind ? asset(d.target.mind) : null,
    releases: all(
      "SELECT id,num,digest,created FROM releases WHERE scene=? ORDER BY num DESC",
      id,
    ),
    url: publicBase + "/s/" + id,
  };
}
// Private files always revalidate against the authenticated route.
function sendAsset(res, id, published = false) {
  const a = asset(id),
    req = res.req;
  res.set(
    "Cache-Control",
    published ? "private,max-age=86400,immutable" : "private,no-cache",
  );
  res.set("ETag", 'W/"' + id + '"').vary("Accept-Encoding");
  if (req.fresh) return res.status(304).end();
  if (
    a.kind !== "image" &&
    !req.headers.range &&
    req.acceptsEncodings("gzip", "identity") === "gzip"
  ) {
    res.type("application/octet-stream").set("Content-Encoding", "gzip");
    if (req.method === "HEAD") return res.end();
    pipeline(
      createReadStream(file(id)),
      createGzip({ level: 3 }),
      res,
      (err) => {
        if (err && !res.destroyed) res.destroy(err);
      },
    );
    return;
  }
  res
    .type(
      a.kind === "image"
        ? "image/" + (a.type === "jpg" ? "jpeg" : "png")
        : "application/octet-stream",
    )
    .sendFile(file(id));
}
const app = express(),
  reader = express.Router();
app.use((req, res, next) => {
  check(
    res.locals.admin || ["127.0.0.1", "localhost"].includes(req.hostname),
    "请用本机地址访问",
    403,
  );
  if (req.method !== "GET")
    check(
      req.headers["x-studio"] === "1" &&
        (!req.headers.origin ||
          req.headers.origin ===
            (res.locals.admin
              ? new URL(publicBase).origin
              : "http://" + req.headers.host)),
      "来源不允许",
      403,
    );
  next();
});
app.use(express.json({ limit: "64kb" }));
const staticData = new Map();
async function delivery(req, res, next) {
  if (
    req.method !== "GET" ||
    !/^\/(?:lib\/)?[\w.-]+\.(js|css|wasm)$/.test(req.path)
  )
    return next();
  const lib = req.path.startsWith("/lib/");

  const p = resolve("public" + req.path);
  if (!existsSync(p)) return next();
  const st = statSync(p);
  res
    .set("Cache-Control", lib ? "private,max-age=86400" : "private,no-cache")
    .vary("Accept-Encoding");
  res.set("ETag", 'W/"' + st.size + "-" + st.mtimeMs + '"');
  if (req.fresh) return res.status(304).end();
  if (st.size < 4096 || req.acceptsEncodings("gzip", "identity") !== "gzip")
    return next();
  let entry = staticData.get(p);
  if (!entry || entry.time !== st.mtimeMs) {
    entry = {
      time: st.mtimeMs,
      bytes: promisify(gzip)(readFileSync(p), { level: 4 }),
    };
    staticData.set(p, entry);
  }
  res
    .type(
      req.path.endsWith(".js")
        ? "text/javascript"
        : req.path.endsWith(".css")
          ? "text/css"
          : "application/wasm",
    )
    .set("Content-Encoding", "gzip")
    .send(await entry.bytes);
}
// A fresh module directory also invalidates nested imports and Worker scripts.
function pageTemplate(name) {
  return readFileSync("public/" + name + ".html", "utf8").replace(
    /((?:src|href)=")(?:\.\/)?((?:lib\/)?[\w.-]+\.(?:js|css))"/g,
    '$1./r721/$2"',
  );
}
app.get("/", (_, r) => {
  const list = all(
    "SELECT id,json_extract(doc,'$.title') title FROM scenes ORDER BY rowid DESC",
  );
  const initial = JSON.stringify({ list, scene: info(list[0].id) }).replaceAll(
    "<",
    "\\u003c",
  );
  r.set("Cache-Control", "no-store")
    .type("html")
    .send(
      pageTemplate("editor").replace(
        "<!--initial-->",
        () =>
          '<script type="application/json" id="initial">' +
          initial +
          "</script>",
      ),
    );
});
app.get("/api/scenes", (_, r) =>
  r.json(
    all(
      "SELECT id,json_extract(doc,'$.title') title FROM scenes ORDER BY rowid DESC",
    ),
  ),
);
app.post("/api/scenes", (q, r) =>
  r.json(info(create(q.body.blank ? blank(q.body.title) : q.body))),
);
for (const { doc } of all("SELECT doc FROM scenes")) {
  const d = JSON.parse(doc);
  for (const [id, mind] of [
    [d.target.image, d.target.mind],
    [d.node.model, null],
  ])
    if (id)
      run(
        "INSERT OR IGNORE INTO library(id,name,mind) VALUES(?,?,?)",
        id,
        d.title,
        mind,
      );
}
app.get("/api/known/:kind/:id", (req, res) => {
  const { kind, id } = req.params;
  const item = get("SELECT mind FROM library WHERE id=? AND hidden=0", id);
  if (!item || !["image", "model"].includes(kind)) return res.json({});
  const a = asset(id);
  if (a.kind !== kind) return res.json({});
  verifyAsset(id);
  if (item.mind) verifyAsset(item.mind);
  res.json({ asset: a, mind: item.mind ? asset(item.mind, "mind") : null });
});
app.get("/api/library", (_, r) =>
  r.json(
    all("SELECT * FROM library WHERE hidden=0 ORDER BY rowid DESC").map(
      (a) => ({
        ...asset(a.id),
        name: a.name,
        mind: a.mind ? asset(a.mind) : null,
      }),
    ),
  ),
);
app.post("/api/library/:id", (q, r) => {
  const a = asset(q.params.id),
    name = q.body.name?.trim();
  check(a.kind !== "mind" && name && name.length <= 180, "素材名称无效");
  let mind = null;
  if (a.kind === "image") {
    mind = asset(q.body.mind, "mind");
    check(
      Math.abs(a.width / a.height / (mind.width / mind.height) - 1) < 0.01,
      "识别特征与图片不匹配",
    );
  }
  run(
    "INSERT OR REPLACE INTO library VALUES(?,?,?,?)",
    a.id,
    name,
    mind?.id || null,
    q.body.hide ? 1 : 0,
  );
  r.json({ ok: true });
});
app.get("/api/scenes/:id", (q, r) => r.json(info(q.params.id)));
app.post(
  "/api/assets/:kind",
  express.raw({ type: "application/octet-stream", limit: "60mb" }),
  (q, r) => r.json(ingest(q.params.kind, q.body)),
);
app.get("/api/assets/:id", (q, r) => sendAsset(r, q.params.id));
function updateDraft(q) {
  const { doc, rev } = q.body;
  validate(doc);
  check(
    run(
      "UPDATE scenes SET doc=?,rev=rev+1 WHERE id=? AND rev=?",
      JSON.stringify(doc),
      q.params.id,
      rev,
    ).changes,
    "草稿已更新，请刷新后再编辑",
    409,
  );
  q.body.rev++;
}
app.put("/api/scenes/:id", (q, r) => {
  updateDraft(q);
  r.json(info(q.params.id));
});
app.post("/api/scenes/:id/switch", (q, r) => {
  const next = transaction(() => {
    if (q.body.doc) updateDraft(q);
    const id = q.body.create ? create(blank(q.body.title)) : q.body.next;
    check(typeof id === "string", "请选择作品");
    return info(id);
  });
  r.json(next);
});
const qrData = (url) => QR.toDataURL(url, { width: 360, margin: 2 });
app.post("/api/scenes/:id/preview", async (q, r) => {
  const result = transaction(() => {
    if (q.body.doc) updateDraft(q);
    const s = scene(q.params.id);
    check(s.rev === q.body.rev, "草稿已变化", 409);
    validate(JSON.parse(s.doc), true);
    const token = uid(),
      expires = Date.now() + 1800000;
    run(
      "INSERT INTO snapshots(token,scene,rev,doc,digest,expires) VALUES(?,?,?,?,?,?)",
      token,
      s.id,
      s.rev,
      s.doc,
      hash(s.doc),
      expires,
    );
    if (q.body.follow) run("INSERT INTO following VALUES(?)", token);
    run(
      "DELETE FROM following WHERE token IN (SELECT token FROM snapshots WHERE expires<=?)",
      Date.now(),
    );
    run("DELETE FROM snapshots WHERE expires<=?", Date.now());
    return { token, url: publicBase + "/p/" + token, expires, rev: s.rev };
  });
  if (q.body.inline) result.qr = await qrData(result.url);
  r.json(result);
});
function preview(token) {
  const p = get("SELECT * FROM snapshots WHERE token=?", token);
  check(p && p.expires > Date.now(), "预览已失效，请重新生成", 410);
  if (get("SELECT token FROM following WHERE token=?", token)) {
    const s = scene(p.scene);
    if (s.rev !== p.rev) {
      const d = JSON.parse(s.doc);
      if (d.node.model && d.target.image) {
        p.doc = s.doc;
        p.digest = hash(s.doc);
        p.rev = s.rev;
        p.seen = 0;
        run(
          "UPDATE snapshots SET doc=?,digest=?,rev=?,seen=0 WHERE token=?",
          p.doc,
          p.digest,
          p.rev,
          token,
        );
      }
    }
  }
  return p;
}
app.post("/api/scenes/:id/publish", async (q, r) => {
  transaction(() => {
    if (q.body.direct && q.body.doc) updateDraft(q);
    const s = scene(q.params.id),
      p =
        q.body.direct && q.body.rev === s.rev
          ? { ...s, scene: s.id, digest: hash(s.doc), seen: true, token: "" }
          : preview(q.body.token);
    check(
      p.scene === s.id && p.rev === s.rev && p.digest === hash(s.doc),
      "草稿已变化，请重新预览",
      409,
    );
    check(p.seen, "请先打开预览并加载模型", 409);
    validate(JSON.parse(p.doc), true);
    const id = uid();
    run(
      "INSERT INTO releases SELECT ?,?,count(*)+1,?,?,? FROM releases WHERE scene=?",
      id,
      s.id,
      p.doc,
      p.digest,
      Date.now(),
      s.id,
    );
    run("UPDATE scenes SET live=? WHERE id=?", id, s.id);
    run("UPDATE snapshots SET expires=0 WHERE scene=?", s.id);
  });
  const response = info(q.params.id);
  if (q.body.inline) response.qr = await qrData(response.url);
  r.json(response);
});
app.post("/api/scenes/:id/rollback", (q, r) => {
  transaction(() => {
    const v = get(
      "SELECT * FROM releases WHERE id=? AND scene=?",
      q.body.id,
      q.params.id,
    );
    check(v, "版本不存在", 404);
    validate(JSON.parse(v.doc), true);
    check(
      run(
        "UPDATE scenes SET live=? WHERE id=? AND live=?",
        v.id,
        v.scene,
        q.body.live,
      ).changes,
      "线上版本已变化",
      409,
    );
  });
  r.json(info(q.params.id));
});
app.get("/api/qr", async (q, r) => {
  check(
    typeof q.query.url === "string" && q.query.url.startsWith(publicBase + "/"),
    "无效链接",
  );
  r.type("png").send(await QR.toBuffer(q.query.url, { width: 360, margin: 2 }));
});
reader.use((q, r, next) => {
  r.set("Referrer-Policy", "no-referrer");
  r.set("Cache-Control", "no-store");
  next();
});
reader.get("/s/:scene", (q, r) => {
  const s = scene(q.params.scene);
  check(s.live, "尚未发布", 404);
  r.redirect(publicBase + "/v/" + s.live);
});
reader.get(["/v/:id", "/p/:id"], (q, r) =>
  r
    .type("html")
    .send(
      pageTemplate("player").replace(
        '<base href="/"',
        '<base href="' + new URL(publicBase).pathname.replace(/\/$/, "") + '/"',
      ),
    ),
);
reader.get(
  ["/:mode/:id/manifest", "/:mode/:id/resource/:id2", "/:mode/:id/viewed"],
  (q, r, next) => {
    const { mode, id, id2 } = q.params;
    if (!["p", "v"].includes(mode)) return next();
    const s =
      mode === "p" ? preview(id) : get("SELECT * FROM releases WHERE id=?", id);
    check(s, "版本不存在", 404);
    const d = JSON.parse(s.doc);
    if (id2) {
      check(
        [d.target.image, d.target.mind, d.node.model].includes(id2),
        "非法素材",
        403,
      );
      return sendAsset(r, id2, mode === "v");
    }
    if (q.path.endsWith("/manifest") && q.query.since === s.digest)
      return r.status(204).end();
    if (q.path.endsWith("/viewed")) {
      if (mode === "p") run("UPDATE snapshots SET seen=1 WHERE token=?", id);
      return r.sendStatus(204);
    }
    r.json({ doc: d, image: asset(d.target.image), digest: s.digest });
  },
);
app.use(["/r721", "/"], delivery, express.static("public", { index: false }));
reader.use(["/r721", "/"], (q, r, next) =>
  /^\/(lib\/[^/]+|[a-z-]+\.js|player\.css)$/.test(q.path) &&
  q.path !== "/editor.js"
    ? next()
    : r.sendStatus(404),
);
reader.use(
  ["/r721", "/"],
  delivery,
  express.static("public", { index: false }),
);
const error = (e, q, r, next) => {
  if (!e.status) console.error(e);
  r.status(e.status || 500).json({ error: e.status ? e.message : "服务异常" });
};
app.use(reader, error);
if (process.env.NODE_ENV !== "production" || !process.env.PUBLIC_ORIGIN)
  app.listen(port, "127.0.0.1", () => console.log("Studio", origin));
if (process.env.PUBLIC_ORIGIN)
  express()
    .use(
      new URL(publicBase).pathname.replace(/\/$/, "") + "/studio",
      studioAuth(publicBase, dir),
      app,
      error,
    )
    .use(new URL(publicBase).pathname, reader, error)
    .listen(port + 1, "127.0.0.1");
END_SERVER_721
chmod 644 runtime/server.js.new
mv runtime/server.js.new runtime/server.js
docker compose restart paper-ar
for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
  sleep 1
  if curl -fs --max-time 4 -H 'Accept-Encoding: gzip' -D - -o /dev/null http://127.0.0.1:8871/ar7/r721/app.js | grep -qi '^content-type:.*javascript' && curl -fs --max-time 4 -H 'Accept-Encoding: gzip' -D - -o /dev/null http://127.0.0.1:8871/ar7/r721/player.css | grep -qi '^content-type:.*text/css'; then
    echo 'P7.2.1 OK - JavaScript + CSS'
    exit 0
  fi
done
echo 'Check docker compose logs --tail 40 paper-ar'
echo "Rollback: cp -p $bak runtime/server.js && docker compose restart paper-ar"
exit 1
