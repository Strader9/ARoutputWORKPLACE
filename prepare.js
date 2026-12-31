// Local creator test fixtures. Never publish or overwrite existing drafts.
import fs from "node:fs";
import { createHash } from "node:crypto";
const origin = "http://127.0.0.1:" + (process.env.PORT || 8790);
const api = async (path, data) => {
  const r = await fetch(
    origin + "/api/" + path,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: {
            "x-studio": "1",
            "Content-Type": Buffer.isBuffer(data)
              ? "application/octet-stream"
              : "application/json",
          },
          body: Buffer.isBuffer(data) ? data : JSON.stringify(data),
        },
  );
  const result = await r.json();
  if (!r.ok) throw Error(result.error);
  return result;
};
const scenes = await api("scenes"),
  ids = {};
const hash = (b) => createHash("sha256").update(b).digest("hex");
for (const id of ["canyon", "dog", "long", "sky", "heart", "flow"]) {
  const base = id === "canyon";
  const config = base
    ? { title: "峡谷穿轨", rx: 0, ry: 0 }
    : JSON.parse(fs.readFileSync("cards/" + id + ".json"));
  const img = fs.readFileSync(
    base ? "seed/portrait.jpg" : "cards/" + id + ".jpg",
  );
  const model = fs.readFileSync(
    base ? "seed/canyon.glb" : "kit/" + id + ".glb",
  );
  const mind = fs.readFileSync(
    base ? "seed/portrait.mind" : "cards/" + id + ".mind",
  );
  for (const s of scenes.filter((s) => s.title === config.title)) {
    const d = (await api("scenes/" + s.id)).doc;
    if (
      d.node.model === hash(model) &&
      d.target.image === hash(img) &&
      d.target.mind === hash(mind)
    ) {
      ids[id] = s.id;
      break;
    }
  }
  if (!ids[id]) {
    const asset = async (k, b) => api("assets/" + k, b);
    const image = await asset("image", img),
      features = await asset("mind", mind),
      g = await asset("model", model);
    const d = {
      protocol: 1,
      title: config.title,
      policy: "optional",
      target: {
        image: image.id,
        mind: features.id,
        width: base ? 0.2 : 0.18,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      },
      node: {
        model: g.id,
        width: base ? 156 : Math.round(Math.min(134, 180 / config.ratio)),
        x: 0,
        y: 0,
        z: 0,
        rx: config.rx,
        ry: config.ry,
        rz: 0,
        clip: g.clips[0] || "",
        trigger: "found",
      },
    };
    ids[id] = (await api("scenes", d)).id;
  }
  console.log(id, config.title, ids[id]);
}
fs.writeFileSync("data/p6-ids.json", JSON.stringify(ids, null, 2));
