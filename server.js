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
CREATE TABLE IF NOT EXISTS scene_trash(id TEXT PRIMARY KEY,rev INTEGER,doc TEXT,live TEXT,members TEXT,deleted INTEGER);
CREATE TABLE IF NOT EXISTS scan_groups(id TEXT PRIMARY KEY,name TEXT NOT NULL,rev INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS scan_members(gid TEXT,scene TEXT,PRIMARY KEY(gid,scene));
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
    if (
      kind === "model" &&
      /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(b.toString("utf8", 0, 4096))
    ) {
      const source = b.toString("utf8");
      check(
        !source.includes("\0") && Buffer.from(source).equals(b),
        "请使用 UTF-8 HTML 文件",
      );
      const solar = [
        "window.__solar=",
        "model.bookPreview={",
        "ue.tick(Gi,i)",
        "function setupBookPreview(model)",
        "book-placement-config",
      ].every((s) => source.includes(s));
      m = { format: "html", solar, nodes: 1, clips: solar ? ["行星运动"] : [] };
      if (solar) {
        try {
          const { targetImage: t, placement: p } = JSON.parse(
            source.match(/id="book-placement-config"[^>]*>([^<]+)/)[1],
          );
          const layout = [
            p.orbitSpanByWidth,
            p.offsetXByWidth,
            (-p.offsetDownByHeight * t.pixelHeight) / t.pixelWidth,
            p.heightByWidth,
          ];
          if (
            layout[0] > 0.1 &&
            layout.every((x) => Number.isFinite(x) && Math.abs(x) <= 1)
          )
            m.layout = layout;
        } catch {
          /* Keep the editor's own dimensions if layout metadata is absent. */
        }
      }
    } else if (kind === "model") {
      check(
        b.toString("ascii", 0, 4) === "glTF" &&
          b.readUInt32LE(4) === 2 &&
          b.readUInt32LE(8) === b.length &&
          b.readUInt32LE(16) === 0x4e4f534a,
        "需要完整 GLB 2.0 或单文件 HTML",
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
  if (n.effects !== undefined) {
    check(
      Array.isArray(n.effects) &&
        n.effects.length <= 32 &&
        (!n.effects.length || g),
      "最多支持 32 条内置动效",
    );
    const seen = new Set();
    for (const e of n.effects) {
      check(
        e &&
          typeof e.id === "string" &&
          /^fx_[a-z0-9_-]{1,48}$/.test(e.id) &&
          !seen.has(e.id),
        "动效编号无效",
      );
      seen.add(e.id);
      check(
        [
          "spin",
          "swing",
          "float",
          "move",
          "pulse",
          "pop",
          "fade",
          "orbit",
          "path",
          "explode",
        ].includes(e.kind) &&
          ["x", "y", "z"].includes(e.axis) &&
          Number.isInteger(e.target) &&
          range(e.target, 0, 100000) &&
          (e.kind !== "explode" || !e.target) &&
          range(e.duration, 0.2, 120) &&
          range(e.delay, 0, 120) &&
          Number.isInteger(e.loops) &&
          range(e.loops, 0, 99) &&
          ["found", "locked", "tap"].includes(e.trigger) &&
          !(d.policy === "paper" && e.trigger === "locked") &&
          (["spin", "swing"].includes(e.kind)
            ? range(e.amount, -1440, 1440)
            : ["pulse", "pop", "explode", "orbit", "path", "fade"].includes(
                  e.kind,
                )
              ? range(e.amount, 0, 200)
              : range(e.amount, -200, 200)),
        "动效参数无效",
      );
      if (e.kind === "path")
        check(
          Array.isArray(e.points) &&
            e.points.length >= 2 &&
            e.points.length <= 48 &&
            e.points.every(
              (p) =>
                Array.isArray(p) &&
                p.length === 2 &&
                p.every((x) => range(x, -1, 1)),
            ) &&
            e.points[0].every((x) => x === 0),
          "路径点无效",
        );
    }
  }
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
function matchesLive(scene) {
  return (
    !!scene.live &&
    scene.doc ===
      get(
        "SELECT doc FROM releases WHERE id=? AND scene=?",
        scene.live,
        scene.id,
      )?.doc
  );
}
function info(id) {
  const r = scene(id),
    d = JSON.parse(r.doc);
  const named = (id) =>
    id
      ? {
          ...asset(id),
          name: get("SELECT name FROM library WHERE id=?", id)?.name,
        }
      : null;
  return {
    ...r,
    matchesLive: matchesLive(r),
    doc: d,
    image: named(d.target.image),
    model: named(d.node.model),
    mind: d.target.mind ? asset(d.target.mind) : null,
    releases: all(
      "SELECT id,num,digest,created FROM releases WHERE scene=? ORDER BY num DESC",
      id,
    ),
  };
}
// Private files always revalidate against the authenticated route.
function sendAsset(res, id, published = false) {
  const a = asset(id),
    req = res.req;
  if (a.format === "html")
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "attachment; filename=lesson.html",
      "Content-Security-Policy": "sandbox; default-src 'none'",
    });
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
function sceneList() {
  return all(
    "SELECT id,json_extract(doc,'$.title') title FROM scenes ORDER BY rowid DESC",
  );
}
app.get("/", (q, r) => {
  const list = sceneList();
  const selected = list.find((a) => a.id === q.query.work) || list[0];
  const initial = JSON.stringify({ list, scene: info(selected.id) }).replaceAll(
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
function groupInfo(id) {
  const group = get("SELECT * FROM scan_groups WHERE id=?", id);
  check(group, "分组不存在", 404);
  return { ...group, url: publicBase + "/g/" + id };
}
function studioGroups() {
  const groups = all("SELECT * FROM scan_groups ORDER BY rowid DESC");
  const byId = new Map(
    groups.map((g) => {
      g.url = publicBase + "/g/" + g.id;
      g.members = [];
      return [g.id, g];
    }),
  );
  for (const { gid, scene } of all("SELECT gid,scene FROM scan_members"))
    byId.get(gid)?.members.push(scene);
  return groups;
}
// One authenticated index for the work picker and the publication review.
app.get("/api/works", (_, r) => {
  const works = all(`
    SELECT s.id,s.rev,s.live,r.num,s.doc=r.doc AS matchesLive,
      json_extract(s.doc,'$.title') AS title,
      json_extract(s.doc,'$.target.image') AS image,
      json_extract(a.meta,'$.format') AS format,
      json_extract(s.doc,'$.node.model') AS model,
      json_extract(r.doc,'$.title') AS liveTitle,
      json_extract(r.doc,'$.target.image') AS liveImage,
      json_extract(r.doc,'$.target.mind') AS liveMind
    FROM scenes s LEFT JOIN releases r ON r.id=s.live AND r.scene=s.id
    LEFT JOIN assets a ON a.id=json_extract(s.doc,'$.node.model')
    ORDER BY s.rowid DESC`);
  r.set("Cache-Control", "no-store").json({ groups: studioGroups(), works });
});
app.get("/api/groups", (_, r) => {
  const groups = studioGroups();
  const works = all(
    "SELECT s.id,json_extract(s.doc,'$.title') title,json_extract(r.doc,'$.title') published FROM scenes s LEFT JOIN releases r ON s.live=r.id AND s.id=r.scene ORDER BY s.rowid DESC",
  );
  r.set("Cache-Control", "no-store").json({ groups, works });
});
app.post(["/api/groups", "/api/groups/:gid"], (q, r) => {
  const { name, members, rev } = q.body || {};
  check(
    typeof name === "string" && name.trim() && name.trim().length <= 40,
    "请输入 1 至 40 字的分组名称",
  );
  check(
    Array.isArray(members) && members.every((id) => typeof id === "string"),
    "请选择有效作品",
  );
  const id = q.params.gid || uid(),
    unique = [...new Set(members)];
  transaction(() => {
    if (q.params.gid)
      check(
        groupInfo(id).rev === rev,
        "分组已在其他窗口更新，请关闭后重新打开",
        409,
      );
    check(
      !get("SELECT 1 FROM scan_groups WHERE name=? AND id<>?", name.trim(), id),
      "该分组名称已存在",
      409,
    );
    if (q.params.gid)
      run(
        "UPDATE scan_groups SET name=?,rev=rev+1 WHERE id=?",
        name.trim(),
        id,
      );
    else run("INSERT INTO scan_groups VALUES(?,?,1)", id, name.trim());
    run("DELETE FROM scan_members WHERE gid=?", id);
    for (const key of unique) {
      check(
        get("SELECT 1 FROM scenes WHERE id=?", key),
        "作品不存在，请刷新列表",
        409,
      );
      run("INSERT INTO scan_members VALUES(?,?)", id, key);
    }
  });
  r.json({ ...groupInfo(id), members: unique });
});
app.get("/api/scenes", (_, r) => r.json(sceneList()));

// Releases and assets are immutable. Removing the active scene also removes
// the join used for every public manifest, catalog and resource request.
app.get("/api/trash", (_, r) => {
  const items = all(
    "SELECT id,rev,json_extract(doc,'$.title') title,live,members,deleted FROM scene_trash ORDER BY deleted DESC",
  );
  for (const item of items) {
    item.groups = JSON.parse(item.members)
      .map((id) => get("SELECT name FROM scan_groups WHERE id=?", id)?.name)
      .filter(Boolean);
    delete item.members;
  }
  r.set("Cache-Control", "no-store").json(items);
});
app.post("/api/scenes/:id/trash", (q, r) => {
  const result = transaction(() => {
    const id = q.params.id;
    const original = scene(id);
    check(
      original.rev === q.body.rev && original.live === q.body.live,
      "作品已被其他人修改或发布，请刷新后再删除",
      409,
    );
    if (q.body.doc) updateDraft(q);
    const s = scene(id);
    const groups = all("SELECT gid FROM scan_members WHERE scene=?", id).map(
      (row) => row.gid,
    );
    run(
      "INSERT INTO scene_trash(id,rev,doc,live,members,deleted) VALUES(?,?,?,?,?,?)",
      id,
      s.rev,
      s.doc,
      s.live,
      JSON.stringify(groups),
      Date.now(),
    );
    run(
      "UPDATE scan_groups SET rev=rev+1 WHERE id IN (SELECT gid FROM scan_members WHERE scene=?)",
      id,
    );
    run("DELETE FROM scan_members WHERE scene=?", id);
    run("UPDATE snapshots SET expires=0 WHERE scene=?", id);
    run("DELETE FROM scenes WHERE id=?", id);
    if (!get("SELECT 1 FROM scenes LIMIT 1")) create(blank("空白作品"));
    const list = sceneList();
    return { list, scene: info(list[0].id) };
  });
  r.json(result);
});
app.post("/api/trash/:id/restore", (q, r) => {
  const result = transaction(() => {
    const s = get("SELECT * FROM scene_trash WHERE id=?", q.params.id);
    check(s && s.rev === q.body.rev, "回收站已更新，请重新打开", 409);
    // Increment the revision so an old open tab cannot overwrite a restore.
    run(
      "INSERT INTO scenes(id,rev,doc,live) VALUES(?,?,?,?)",
      s.id,
      s.rev + 1,
      s.doc,
      s.live,
    );
    for (const gid of JSON.parse(s.members)) {
      if (run("UPDATE scan_groups SET rev=rev+1 WHERE id=?", gid).changes)
        run("INSERT INTO scan_members(gid,scene) VALUES(?,?)", gid, s.id);
    }
    run("DELETE FROM scene_trash WHERE id=?", s.id);
    return { list: sceneList(), scene: info(s.id) };
  });
  r.json(result);
});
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
app.get("/api/library", (_, r) => {
  const usage = new Map();
  for (const { doc, live, published } of all(
    "SELECT s.doc,s.live,r.doc AS published FROM scenes s LEFT JOIN releases r ON r.id=s.live",
  )) {
    for (const [source, label] of [
      [doc, "草稿"],
      [published, "已发布"],
    ]) {
      if (!source) continue;
      const d = JSON.parse(source);
      for (const id of [d.target.image, d.node.model])
        if (id) {
          if (!usage.has(id)) usage.set(id, []);
          usage.get(id).push({
            title: d.title,
            state: label,
            width: d.target.width * 1000,
          });
        }
    }
  }
  r.json(
    all("SELECT * FROM library WHERE hidden=0 ORDER BY rowid DESC").map(
      (a) => ({
        ...asset(a.id),
        name: a.name,
        usage: usage.get(a.id) || [],
        bytes: existsSync(file(a.id)) ? statSync(file(a.id)).size : 0,
        mind: a.mind ? asset(a.mind) : null,
      }),
    ),
  );
});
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
    "其他窗口已修改草稿。请先另存为副本，避免丢失当前编辑。",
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

app.post("/api/scenes/:id/preview", async (q, r) => {
  const result = transaction(() => {
    if (q.body.doc) updateDraft(q);
    const s = scene(q.params.id);
    check(s.rev === q.body.rev, "草稿已变化", 409);
    validate(JSON.parse(s.doc), true);
    const token = "draft-" + uid(),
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
    return {
      token,
      url: publicBase + (r.locals.admin ? "/studio" : "") + "/p/" + token,
      expires,
      rev: s.rev,
      matchesLive: matchesLive(s),
    };
  });

  r.json(result);
});
function preview(token) {
  check(
    typeof token === "string" && token.startsWith("draft-"),
    "旧预览已失效",
    410,
  );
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
    const s = scene(q.params.id);
    if (q.body.direct)
      check(q.body.rev === s.rev, "草稿已变化，请重新预览", 409);
    const p = q.body.direct
      ? { ...s, scene: s.id, digest: hash(s.doc), seen: true, token: "" }
      : preview(q.body.token);
    check(
      p.scene === s.id && p.rev === s.rev && p.digest === hash(s.doc),
      "草稿已变化，请重新预览",
      409,
    );
    if (q.body.direct && Object.hasOwn(q.body, "expectedLive"))
      check(
        s.live === q.body.expectedLive,
        "发布版本已变化，请重新核对后发布",
        409,
      );
    if (q.body.direct && Object.hasOwn(q.body, "expectedGroups")) {
      const groups = all(
        "SELECT g.id,g.name FROM scan_groups g JOIN scan_members m ON g.id=m.gid WHERE m.scene=? ORDER BY g.id",
        s.id,
      ).map((g) => [g.id, g.name]);
      check(
        JSON.stringify(groups) === JSON.stringify(q.body.expectedGroups),
        "所属分组已变化，请重新核对扫码范围",
        409,
      );
    }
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
    typeof q.query.url === "string" &&
      (q.query.url === publicBase + "/scan" ||
        (q.query.url.startsWith(publicBase + "/g/") &&
          !!get(
            "SELECT id FROM scan_groups WHERE id=?",
            q.query.url.slice((publicBase + "/g/").length),
          ))),
    "无效链接",
  );
  r.type("png").send(
    await QR.toBuffer(
      q.query.url,
      q.query.url.startsWith(publicBase + "/g/")
        ? { scale: 32, margin: 4, errorCorrectionLevel: "H" }
        : { width: 360, margin: 2 },
    ),
  );
});
reader.use((q, r, next) => {
  r.set("Referrer-Policy", "no-referrer");
  r.set("Cache-Control", "no-store");
  next();
});

// Scan entry grants are separate per browser and group. Opening another
// tab (including the system code) cannot broaden an existing catalog.
const entries = new Map();
const secureScan = publicBase.startsWith("https:");
const scanCookie = secureScan ? "__Host-PaperScan" : "LocalPaperScan";
function scanEntry(q, r, enter = false) {
  const key = q.headers.cookie
    ?.split(/;\s*/)
    .find((c) => c.startsWith(scanCookie + "="))
    ?.slice(scanCookie.length + 1);
  const now = Date.now();
  let session = entries.get(key);
  if (session?.until <= now) session = null;
  const scope = q.params.gid || "scan";
  if (enter) {
    if (!session) {
      const token = uid();
      session = { until: now + 12 * 3600000, scopes: new Map() };
      while (
        entries.size >= 20000 ||
        (entries.size && entries.values().next().value.until <= now)
      )
        entries.delete(entries.keys().next().value);
      entries.set(token, session);
      r.cookie(scanCookie, token, {
        path: "/",
        httpOnly: true,
        secure: secureScan,
        sameSite: "lax",
      });
    }
    if (!session.scopes.has(scope)) session.scopes.set(scope, uid());
  }
  if (q.params.ticket) {
    for (const [gid, ticket] of session?.scopes || [])
      if (ticket === q.params.ticket) return gid;
    check(false, "请重新打开扫码入口", 403);
  }
  check(session?.scopes.has(scope), "请先通过组别码或系统总码进入", 403);
  return session.scopes.get(scope);
}
reader.get(["/s/:scene", "/v/:id"], (q, r) => {
  return r
    .status(410)
    .type("html")
    .send(
      '<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><main style="font:16px/1.8 system-ui;padding:12vh 8vw;color:#16453d"><h2>请重新扫码</h2>单作品入口已停用。请扫描所属组别码或系统总码，再对准识别图。</main>',
    );
});
reader.get(["/scan/catalog", "/g/:gid/catalog"], (q, r) => {
  const ticket = scanEntry(q, r);
  const group = q.params.gid ? groupInfo(q.params.gid) : null;
  // Only live release documents are public. Never join on the editable draft.
  const cards = new Map(),
    indexes = new Map();
  for (const row of all(
    "SELECT r.id,r.doc FROM scenes s JOIN releases r ON s.live=r.id AND s.id=r.scene " +
      (group ? "JOIN scan_members m ON m.scene=s.id AND m.gid=? " : "") +
      "ORDER BY r.created DESC,r.id",
    ...(group ? [group.id] : []),
  )) {
    const { target, title } = JSON.parse(row.doc);
    const card = cards.get(target.image) ||
      indexes.get(target.mind) || { mind: target.mind, works: [] };
    card.works.push({ id: ticket + "/" + row.id, title });
    cards.set(target.image, card);
    indexes.set(target.mind, card);
  }
  r.json({ group: group?.name, cards: [...new Set(cards.values())] });
});
reader.get("/g/:gid", (q, r, next) => {
  groupInfo(q.params.gid);
  next();
});

function editorPreview(q, r) {
  check(
    !process.env.PUBLIC_ORIGIN || r.locals.admin,
    "请登录创作台后预览",
    403,
  );
  check(q.params.id.startsWith("draft-"), "旧预览已停用", 410);
  return preview(q.params.id);
}
reader.get(
  ["/scan", "/g/:gid", "/p/:id"],
  (q, r, next) => {
    if (q.params.id) editorPreview(q, r);
    else scanEntry(q, r, true);
    next();
  },
  (q, r) =>
    r
      .type("html")
      .send(
        pageTemplate("player").replace(
          '<base href="/"',
          '<base href="' +
            new URL(publicBase).pathname.replace(/\/$/, "") +
            '/"',
        ),
      ),
);
reader.get(
  [
    "/p/:id/manifest",
    "/p/:id/resource/:id2",
    "/p/:id/viewed",
    "/v/:ticket/:id/manifest",
    "/v/:ticket/:id/resource/:id2",
  ],
  (q, r) => {
    const { ticket, id, id2 } = q.params;
    let s;
    if (ticket) {
      const scope = scanEntry(q, r);
      const byGroup = scope !== "scan";
      s = get(
        "SELECT r.* FROM scenes s JOIN releases r ON s.live=r.id AND s.id=r.scene " +
          (byGroup ? "JOIN scan_members m ON m.scene=s.id AND m.gid=? " : "") +
          "WHERE r.id=?",
        ...(byGroup ? [scope] : []),
        id,
      );
    } else s = editorPreview(q, r);
    check(s, "版本不存在", 404);
    const d = JSON.parse(s.doc);
    if (id2) {
      check(
        [d.target.image, d.target.mind, d.node.model].includes(id2),
        "非法素材",
        403,
      );
      return sendAsset(r, id2, false);
    }
    if (q.path.endsWith("/manifest") && q.query.since === s.digest)
      return r.status(204).end();
    if (q.path.endsWith("/viewed")) {
      if (!ticket) run("UPDATE snapshots SET seen=1 WHERE token=?", id);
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
