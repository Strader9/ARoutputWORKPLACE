import { gestures } from "./gestures.js?v=90";
let size = 1,
  resizeModel;
// Screen-space framing is separate from physical tracking and model transforms.
let framing = null;
function panScreen(dx = 0, dy = 0, center = false) {
  if (!camera || !placement) return;
  // Optical-flow coordinates index pixel centres from zero; the WebGL
  // viewport starts at the top-left pixel edge. Convert only at projection.
  if (mode === "fixed") {
    camera.setViewOffset(w, h, -0.5, -0.5, w, h);
    return;
  }
  camera.clearViewOffset();
  if (mode !== "screen" || !placement.origin) return;
  const el = renderer.domElement,
    W = el.clientWidth,
    H = el.clientHeight;
  if (!W || !H) return;
  const cover = Math.max(W / w, H / h);
  const pivot = placement.pivot.clone().project(camera);
  const x = (pivot.x * w * cover) / 2,
    y = (-pivot.y * h * cover) / 2;
  if (center) framing = { x: 0, y: 0 };
  if (!framing && !dx && !dy) return;
  framing = {
    x: T.MathUtils.clamp((framing?.x ?? x / W) + dx / W, -0.45, 0.45),
    y: T.MathUtils.clamp((framing?.y ?? y / H) + dy / H, -0.45, 0.45),
  };
  camera.setViewOffset(
    w,
    h,
    (x - framing.x * W) / cover,
    (y - framing.y * H) / cover,
    w,
    h,
  );
}
function showSize(value) {
  const b = document.getElementById("sizeReset");
  b.hidden = Math.abs(value - 1) < 0.005;
  b.textContent = Math.round(value * 100) + "% · 还原";
}
import { CameraCadence, Placement, PreviewMotion } from "./placement.js?v=118";
import { viewer, content } from "./view.js?v=105";
import * as T from "./lib/three.js";

import { Tracker } from "./vio-client.js?v=118";
import { CameraFit, calibratedRect } from "./camera-fit.js?v=95";
import { makeWarp } from "./lens.js?v=95";
import { Sensors, frameTime } from "./motion.js?v=95";
const appleMobile =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const sensors = new Sensors();
const previewMotion = new PreviewMotion();
const cadence = new CameraCadence();
import { replay } from "./replay.js";
const $ = (id) => document.getElementById(id),
  output = $("frame").getContext("2d"),
  canvas = Object.assign(document.createElement("canvas"), {
    width: 480,
    height: 640,
  }),
  ctx = canvas.getContext("2d", { willReadFrequently: true }),
  video = document.querySelector("video");
const w = 480,
  h = 640,
  f = h / 2 / Math.tan(Math.PI / 8);
let demoStart,
  doc,
  ratio,
  manual,
  item,
  found = false,
  lastProjection = -Infinity,
  confirmFrames = 0,
  table,
  detector,
  stream,
  simulation,
  draw,
  renderer,
  scene,
  camera,
  root,
  mixer,
  transform,
  stable = 0,
  locked = false,
  mode = "fixed",
  placement,
  cancelled = false,
  generation = 0,
  index = 0,
  framesSeen = 0,
  inputHz = 0,
  last = 0,
  prevCenter,
  retryAt = 0;
let spatial = false,
  cloud = 0;
const id = new URLSearchParams(location.search).get("s") || "canyon";
const standalone = document.documentElement.hasAttribute("data-export");
const grouped = !standalone && /\/g\/[a-f0-9]{32}\/?$/.test(location.pathname);
const universal =
  grouped || (!standalone && /\/scan\/?$/.test(location.pathname));
let prefixPath = location.pathname.replace(/\/$/, "");
const prefix = standalone
    ? ["dog", "sky", "long", "heart", "flow"].includes(id)
      ? "./" + id
      : "."
    : prefixPath,
  url = (id) => (universal ? prefixPath : prefix) + "/resource/" + id;
let refreshTransform;
async function follow(digest) {
  const note = $("sync");
  note.hidden = false;
  note.textContent = "实时预览";
  try {
    if (document.hidden) {
      setTimeout(() => follow(digest), 1800);
      return;
    }
    const r = await fetch(
      prefix + "/manifest?since=" + encodeURIComponent(digest),
      { cache: "no-store" },
    );
    if (r.status === 204) {
      note.dataset.digest = digest;
      setTimeout(() => follow(digest), 1800);
      return;
    }
    if (r.status === 410) {
      note.textContent = "预览已结束";
      return;
    }
    if (!r.ok) throw Error();
    const data = await r.json();
    if (data.digest !== digest) {
      const next = data.doc;
      if (
        next.policy !== doc.policy ||
        next.node.model !== doc.node.model ||
        JSON.stringify(next.target) !== JSON.stringify(doc.target)
      ) {
        location.reload();
        return;
      }
      if (document.body.classList.contains("active") && !item && !manual)
        throw Error();
      const clipsChanged =
        JSON.stringify(doc.node.effects) !==
          JSON.stringify(next.node.effects) ||
        JSON.stringify(doc.node.tracks) !== JSON.stringify(next.node.tracks) ||
        doc.node.clip !== next.node.clip ||
        doc.node.trigger !== next.node.trigger;
      Object.assign(doc, next);
      $("play").disabled = !(
        doc.node.effects?.length ||
        (doc.node.tracks?.length ?? doc.node.clip)
      );
      if (manual) {
        manual.update();
        if (clipsChanged) manual.play();
      }
      if (item) {
        if (clipsChanged) mixer.stopAllAction();
        refreshTransform();
        if (clipsChanged) {
          if (found) item.play("found");
          if (locked) item.play("locked");
        }
      }
      digest = data.digest;
      note.textContent = "草稿已同步";
    }
    note.dataset.digest = digest;
  } catch {
    note.textContent = "正在重连";
  }
  setTimeout(() => follow(digest), 1800);
}
async function boot() {
  const helpTitle = $("instructions").querySelector("h2");
  if (helpTitle) helpTitle.append(" · P10.4");
  if (universal) return universalHome();
  const r =
    (await window.initialManifest) ||
    (await fetch(prefix + (standalone ? "/manifest.json" : "/manifest")));
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  doc = data.doc;
  if (!standalone && location.pathname.includes("/p/")) {
    $("sync").hidden = false;
    $("sync").textContent = "实时预览";
    $("sync").dataset.digest = data.digest;
    setTimeout(() => follow(data.digest), 1800);
  }
  ratio = data.image.height / data.image.width;
  $("demo").hidden = doc.policy === "paper";
  $("options").hidden = doc.policy !== "optional";
  $("play").disabled = !(
    doc.node.effects?.length ||
    (doc.node.tracks?.length ?? doc.node.clip)
  );
  $("go").disabled = $("demo").disabled = $("manual").disabled = false;
}
function enter() {
  document.body.classList.add("active");
  $("home").hidden = $("help").hidden = true;
  $("back").hidden =
    $("stage").hidden =
    $("stats").hidden =
    document.querySelector("footer").hidden =
      false;
  document.querySelector("footer a").hidden = !doc;
  if (!doc) return;
  document.querySelector("footer a").href = document.querySelector(
    "footer img",
  ).src = url(doc.target.image);
}
async function viewed() {
  if (!standalone && location.pathname.includes("/p/"))
    await fetch(prefix + "/viewed");
}
$("help").onclick = () => $("instructions").showModal();
$("done").onclick = () => $("instructions").close();
$("back").onclick = () => location.reload();
$("homeOrbit").onclick = () => choose("screen");
$("homeFixed").onclick = () => choose("fixed");
function tell(state, hint) {
  const label = (simulation ? "模拟 · " : "") + state;
  if ($("state").textContent !== label) $("state").textContent = label;
  if ($("hint").textContent !== hint) $("hint").textContent = hint;
}
async function setupTracker() {
  if (doc.policy !== "paper") {
    try {
      table = new Tracker(sensors);
      await table.call({
        init: {
          w,
          h,
          f,
          target: doc.target,
          ratio,
          atlasId: remembered() ? mapKey() : null,
        },
      });
    } catch (err) {
      console.warn(err);
      table?.clear();
      table = null;
      if (doc.policy === "required" || simulation)
        throw Error("无法加载桌面定位，请返回首页选择手动 3D 查看");
    }
  }
}
async function init() {
  const [model] = await Promise.all([
    content(url(doc.node.model), doc),
    setupTracker(),
    import("./lib/mindar-image.prod.js").then(async ({ Controller }) => {
      if (detector) return;
      detector = new Controller({ inputWidth: w, inputHeight: h });
      await detector.addImageTargets(url(doc.target.mind));
    }),
  ]);
  scene = new T.Scene();
  camera = new T.PerspectiveCamera(45, w / h, 0.01, 100);
  renderer = new T.WebGLRenderer({ alpha: true, antialias: !appleMobile });
  renderer.setSize(w, h, false);
  $("stage").insertBefore(renderer.domElement, $("state"));
  const light = new T.DirectionalLight(0xffecd2, 2);
  light.position.set(2, 3, 4);
  scene.add(light, new T.HemisphereLight(0xffffff, 0xb7c0ca, 1.8));
  root = new T.Group();
  root.visible = false;
  root.matrixAutoUpdate = false;
  scene.add(root);
  item = model;
  root.add(item.object);
  placement = new Placement(item.object, camera);
  panScreen();
  mixer = item.mixer;
  const el = renderer.domElement;
  item.prepareHTML?.(renderer);
  // CSS cover crops the projection. Skip shading pixels outside the viewport.
  const clip = () => {
    if (inXR) return;
    const W = el.clientWidth,
      H = el.clientHeight;
    if (!W || !H) return;
    const scale = Math.max(W / el.width, H / el.height);
    const x = Math.max(0, Math.floor((el.width - W / scale) / 2) - 2);
    const y = Math.max(0, Math.floor((el.height - H / scale) / 2) - 2);
    renderer.setScissor(x, y, el.width - 2 * x, el.height - 2 * y);
    renderer.setScissorTest(true);
    dirty = true;
  };
  clip();
  new ResizeObserver(clip).observe(el);
  updateClip = clip;
  refreshTransform = () => {
    item.update();
    baseScale.copy(item.object.scale);
    anchor.copy(item.object.position);
    // Preserve the authored offset independently of the previous camera pose.
    resizeModel(size);
  };
  const baseScale = item.object.scale.clone(),
    anchor = item.object.position.clone();
  resizeModel = (value) => {
    size = T.MathUtils.clamp(value, 0.25, 4);
    const factor =
      size *
      (mode === "screen"
        ? Math.min(1, (1.18 * el.clientHeight) / el.clientWidth)
        : 1);
    placement.fit(
      item.object,
      item.restCenter,
      anchor,
      baseScale,
      factor,
      mode === "fixed" && doc.policy !== "paper",
    );
    showSize(size);
    if (root.visible) dirty = true;
  };
  resizeModel(size);
  window.addEventListener("resize", () => {
    panScreen();
    resizeModel(size);
  });
  gestures(
    el,
    (dx, dy) => {
      if (mode === "screen" && placement.origin) placement.drag(dx, dy);
    },
    (factor) => {
      if (root.visible) resizeModel(size * factor);
    },
    () => {
      if (root.visible) {
        item.play("tap");
        dirty = true;
      }
    },
    (dx, dy) => {
      if (mode !== "screen" || !root.visible || !placement.origin) return;
      panScreen(dx, dy);
    },
  );
}
let cards = [],
  targetIndex = 0,
  probeAt = 0,
  cursor = 0,
  hit = -1,
  requested = null,
  activeWork;
const workLabel = $("sync");
const scanBase = prefix.replace(/\/(?:scan|g\/[^/]+)$/, "");
let preferredMode;
async function universalHome() {
  const heading = document.querySelector(".hero h1");
  heading.textContent = grouped ? "分组扫描" : "通用扫描";
  document.title = "纸境 AR · " + heading.textContent;
  const note = document.querySelector(".hero p");
  note.textContent = "正在读取已发布图卡…";
  $("manual").parentElement.hidden = true;
  const res = await fetch(prefix + "/catalog", { cache: "no-store" });
  if (!res.ok) throw Error("无法读取图卡");
  const data = await res.json();
  if (grouped) {
    if (!data.group) throw Error("分组不可用");
    heading.textContent = data.group;
    heading.style.overflowWrap = "anywhere";
    document.title = "纸境 AR · " + data.group;
  }
  cards = data.cards;
  note.textContent = cards.length
    ? (grouped ? "仅识别本组 " : "支持 ") +
      cards.length +
      (cards.length === 1 ? " 张图卡" : " 张图卡 · 解锁后可换图")
    : (grouped ? "本组" : "") + "暂无已发布图卡，发布作品后请刷新。";
  $("go").disabled = !cards.length;
  const tip = document.createElement("p");
  tip.textContent =
    (grouped ? "仅识别本组图卡。" : "") +
    "请每次拍全一张图卡。固定原位和体感环视首次显示模型后会自动锁定作品。点「解锁」后可换图。点左上角作品名可选择同一张图的其他作品。";
  $("instructions").querySelector("h2").after(tip);
}
async function prepareCards() {
  const { Compiler, Controller } = await import("./lib/mindar-image.prod.js");
  const pending = cards.slice(),
    loaded = [];
  let done = 0;
  async function load() {
    while (pending.length) {
      const card = pending.shift();
      try {
        const res = await fetch(
          scanBase + "/v/" + card.works[0].id + "/resource/" + card.mind,
        );
        if (!res.ok) throw Error("图卡读取失败");
        const [data] = new Compiler().importData(await res.arrayBuffer());
        if (data) {
          card.signature = fingerprint(data.trackingData.at(-1));
          loaded.push({ data, card });
        }
      } catch (err) {
        console.warn(err);
      }
      tell(
        "准备图卡 " + ++done + " / " + cards.length,
        "只读取识别特征，匹配后再加载模型。",
      );
    }
  }
  await Promise.all([load(), load(), load()]);
  if (!pumping) return;
  if (!loaded.length) throw Error("图卡加载失败，请返回重试");
  const partial = loaded.length !== cards.length;
  cards = loaded.map((x) => x.card);
  const compiler = new Compiler();
  compiler.data = loaded.map((x) => x.data);
  const ctrl = new Controller({ inputWidth: w, inputHeight: h });
  ctrl.addImageTargetsFromBuffer(compiler.exportData());
  detector = ctrl;
  tell(
    "寻找识别图",
    partial
      ? "部分图卡下载失败，请返回重试或扫描已加载图卡。"
      : "请拍全一张图卡，保持手机稳定。",
  );
}
function chooseWork(i) {
  const dialog = document.createElement("dialog"),
    title = document.createElement("h2");
  title.textContent = "选择这张图卡的作品";
  dialog.append(title);
  for (const work of cards[i].works) {
    const b = document.createElement("button");
    b.style.marginTop = "10px";
    b.textContent = work.title;
    b.onclick = () => {
      requested = { i, work };
      dialog.close();
    };
    dialog.append(b);
  }
  const cancel = document.createElement("button");
  cancel.textContent = "继续扫描";
  cancel.style.cssText = "background:transparent;color:#075f4e;box-shadow:none";
  cancel.onclick = () => dialog.close();
  dialog.append(cancel);
  dialog.onclose = () => {
    probeAt = performance.now() + 1000;
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
}
// Low-resolution grayscale fingerprints already exist inside the .mind file.
// Compare the entire printed layout, not just shared object features.
const cols = 48,
  rows = 64;
function fingerprint(ref) {
  const out = new Float32Array(cols * rows),
    { width, height, data } = ref;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      let n = 0,
        total = 0;
      for (
        let v = Math.floor((y * height) / rows);
        v < Math.floor(((y + 1) * height) / rows);
        v++
      )
        for (
          let u = Math.floor((x * width) / cols);
          u < Math.floor(((x + 1) * width) / cols);
          u++
        ) {
          total += data[v * width + u];
          n++;
        }
      out[y * cols + x] = total / n;
    }
  return out;
}
function sampleCard(i, m, pixels) {
  const [W, H] = detector.markerDimensions[i],
    K = detector.projectionTransform;
  const values = new Float32Array(cols * rows).fill(-1);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const X = ((x + 0.5) * W) / cols,
        Y = ((y + 0.5) * H) / rows;
      const z = m[2][0] * X + m[2][1] * Y + m[2][3];
      if (z <= 0) continue;
      const u = Math.round(
        (K[0][0] * (m[0][0] * X + m[0][1] * Y + m[0][3])) / z + K[0][2],
      );
      const v = Math.round(
        (K[1][1] * (m[1][0] * X + m[1][1] * Y + m[1][3])) / z + K[1][2],
      );
      if (u < 2 || v < 2 || u >= w - 2 || v >= h - 2) continue;
      let sum = 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const p = 4 * ((v + dy) * w + u + dx);
          sum += pixels[p] + pixels[p + 1] + pixels[p + 2];
        }
      values[y * cols + x] = sum / 75;
    }
  return values;
}
function similarity(a, b) {
  let n = 0,
    x = 0,
    y = 0,
    xy = 0,
    xx = 0,
    yy = 0;
  for (let j = 0; j < a.length; j++) {
    const u = a[j],
      v = b[j];
    if (u < 0) continue;
    n++;
    x += u;
    y += v;
    xx += u * u;
    yy += v * v;
    xy += u * v;
  }
  if (n < a.length * 0.42) return -1;
  return (
    (xy * n - x * y) /
    Math.max(1, Math.sqrt(Math.max(0, (xx * n - x * x) * (yy * n - y * y))))
  );
}
let votes = 0,
  lastVote = 0,
  pinned = false,
  autoPinned = false;
function setPinned(value, automatic = false) {
  const btn = $("pinWork");
  if (!btn) return;
  pinned = value;
  autoPinned = automatic && value;
  hit = -1;
  votes = 0;
  btn.setAttribute("aria-pressed", String(pinned));
  btn.textContent = pinned ? "作品已锁定 · 解锁" : "锁定作品";
  btn.style.background = pinned ? "#97f4d4" : "var(--glass)";
  btn.style.color = pinned ? "#082c20" : "white";
}
function pinControl() {
  if (cards.length < 2 || $("pinWork")) return;
  const btn = document.createElement("button");
  btn.id = "pinWork";
  btn.style.cssText =
    "position:fixed;top:calc(var(--top,14px) + 49px);right:16px;padding:8px 12px;font-size:12px;border-radius:20px;background:var(--glass);color:white;border:1px solid #ffffff40;z-index:4";
  btn.textContent = "锁定作品";
  btn.setAttribute("aria-pressed", "false");
  btn.onclick = () => setPinned(!pinned);
  workLabel.after(btn);
}
async function probe(frame) {
  if (!detector || document.querySelector("dialog[open]")) return false;
  if (requested) {
    const { i, work } = requested;
    requested = null;
    if (work.id !== activeWork) {
      await switchWork(i, work);
      return true;
    }
  }
  const now = performance.now();
  if (pinned || now < probeAt || (item && cards.length === 1)) return false;
  probeAt = now + (item ? (locked && mode === "fixed" ? 1050 : 760) : 170);
  const candidates = new Set();
  if (item) candidates.add(targetIndex);
  if (hit >= 0) candidates.add(hit);
  for (let n = 0; n < cards.length && candidates.size < 6; n++)
    candidates.add(cursor++ % cards.length);
  // Latch one camera frame before async detection. Screen mode renders directly.
  if (mode === "screen" && placement?.fixed) ctx.drawImage(output.canvas, 0, 0);
  if (frame.gpu) ctx.drawImage(snapshot.canvas, 0, 0);
  const { featurePoints } = await detector.detect(canvas);

  // The bundled worker returns the first valid hypothesis, not the strongest.
  // Reuse the same detected features and compare each pose against its own card.
  let pixels,
    best = -1,
    runner = -1,
    i = -1;
  const scores = new Map([...candidates].map((j) => [j, -1]));
  while (candidates.size) {
    const result = await detector._workerMatch(featurePoints, [...candidates]);
    const j = result.targetIndex;
    if (!result.modelViewTransform || !candidates.delete(j)) break;
    if (cards.length === 1) {
      i = j;
      best = 1;
      break;
    }
    pixels ??= ctx.getImageData(0, 0, w, h).data;
    const samples = sampleCard(j, result.modelViewTransform, pixels);

    // Similar cards can share enough features that the cleaner geometric fit
    // comes from the other template. Evaluate both on the same rectified pixels.
    const [W, H] = detector.markerDimensions[j];
    for (const [k, previous] of scores) {
      const [a, b] = detector.markerDimensions[k];
      if (Math.abs((a * H) / (b * W) - 1) > 0.04) continue;
      const score = similarity(samples, cards[k].signature);
      if (score > previous) scores.set(k, score);
    }
    if (item && scores.get(targetIndex) > 0.9) break;
  }
  if (cards.length > 1)
    for (const [k, score] of scores) {
      if (score > best) {
        runner = best;
        best = score;
        i = k;
      } else runner = Math.max(runner, score);
    }
  if (
    pinned ||
    cancelled ||
    i < 0 ||
    best < (item ? 0.56 : 0.5) ||
    best - runner < (item ? 0.058 : 0.03) ||
    (item && i === targetIndex)
  ) {
    hit = -1;
    votes = 0;
    return false;
  }
  if (hit !== i || now - lastVote > 1250) {
    votes = 0;
    hit = i;
  }
  lastVote = now;
  if (++votes < (item ? 3 : 2)) {
    probeAt = performance.now() + 165;
    return false;
  }
  hit = -1;
  votes = 0;
  if (cards[i].works.length > 1) {
    chooseWork(i);
    return false;
  }
  await switchWork(i, cards[i].works[0]);
  return true;
}
function releaseModel(old) {
  old.disposeHTML?.();
  old.mixer.stopAllAction();
  old.object.removeFromParent();
  const resources = new Set();
  old.object.traverse((o) => {
    if (o.geometry) resources.add(o.geometry);
    for (const m of [o.material].flat().filter(Boolean)) {
      resources.add(m);
      for (const v of Object.values(m)) if (v?.isTexture) resources.add(v);
    }
  });
  for (const obj of resources) obj.dispose();
}
async function switchWork(i, work) {
  tell("已识别", "正在加载 " + work.title + "…");
  const next = scanBase + "/v/" + work.id;
  const res = await fetch(next + "/manifest");
  if (!res.ok) throw Error("当前作品不可用，请返回重试");
  const data = await res.json();
  const first = !item;
  preferredMode ??= mode;
  if (!first) {
    resetPlacement(false);
    $("tools").hidden = $("modes").hidden = true;
    table?.clear();
    table = null;
  }
  doc = data.doc;
  ratio = data.image.height / data.image.width;
  prefixPath = next;
  targetIndex = i;
  mode = doc.policy === "optional" ? preferredMode : "fixed";
  $("fixed").setAttribute("aria-pressed", mode === "fixed");
  $("screen").setAttribute("aria-pressed", mode === "screen");
  enter();
  if (first) {
    await init();
    root.visible = false;
    demoStart = last = lastPaint = epochFPS = performance.now();
    renderHandle = requestAnimationFrame(animate);
  } else {
    const [model] = await Promise.all([
      content(url(doc.node.model), doc),
      setupTracker(),
    ]);
    releaseModel(item);
    item = model;
    item.prepareHTML?.(renderer);
    mixer = model.mixer;
    root.add(item.object);
    placement = new Placement(item.object, camera);
    refreshTransform();
    panScreen();
  }
  activeWork = work.id;
  $("tools").hidden = false;
  $("modes").hidden = doc.policy !== "optional";
  $("zero").hidden = mode !== "screen";
  $("play").disabled = !(
    doc.node.effects?.length ||
    (doc.node.tracks?.length ?? doc.node.clip)
  );
  workLabel.hidden = false;
  pinControl();
  const multi = cards[i].works.length > 1;
  workLabel.textContent = work.title + (multi ? " ▾" : "");
  workLabel.style.cssText =
    "max-width:53vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:auto";
  workLabel.onclick = multi ? () => chooseWork(i) : null;
  tell("寻找识别图", "请保持图卡在镜头中，直到模型出现。");
  probeAt = performance.now() + 1200;
}

async function matchCurrentCard(previous, verify = false) {
  if (previous) {
    const tracked = await detector.trackUpdate(
      previous,
      await detector.track(canvas, previous, targetIndex),
    );
    if (tracked) return tracked;
  }
  const { featurePoints } = await detector.detect(canvas);
  const { modelViewTransform: m } = await detector.match(
    featurePoints,
    targetIndex,
  );
  if (m && verify && universal && cards.length > 1) {
    const pixels = ctx.getImageData(0, 0, w, h).data;
    if (
      !(
        similarity(
          sampleCard(targetIndex, m, pixels),
          cards[targetIndex].signature,
        ) >= 0.5
      )
    )
      return null;
  }
  return m;
}
async function mind() {
  transform = await matchCurrentCard(transform);
  if (!transform) return null;
  return normalizedCard(transform);
}
// Separate from both the work picker and the map. Keep querying the original
// map on every tracking frame, even while the card supplies a camera pose.
let recovery = null;
async function recoverCard(frame, stamp, epoch) {
  if (recovery?.epoch !== epoch) {
    recovery = { epoch, next: stamp.time + 150, transform: null };
    return null;
  }
  const state = recovery;
  if (stamp.time < state.next || frame?.directSurface) return null;
  if (frame?.gpu) ctx.drawImage(snapshot.canvas, 0, 0);
  state.next = stamp.time + 180;
  try {
    const previous = state.transform;
    state.transform = null;
    const m = await matchCurrentCard(previous, true);
    if (!m || epoch !== generation) return null;
    const card = normalizedCard(m);
    if (!card.elements.every(Number.isFinite) || card.elements[14] >= -0.05)
      return null;
    state.transform = m;
    state.next = stamp.time;
    return card;
  } catch (error) {
    // Optional image matching must never tear down the VIO worker.
    console.warn("Card recovery failed", error);
    return null;
  }
}
function normalizedCard(transform) {
  const [W, H] = detector.markerDimensions[targetIndex];
  const pose = new T.Matrix4()
    .fromArray(detector.getWorldMatrix(transform, targetIndex))
    .multiply(
      new T.Matrix4()
        .makeTranslation(W / 2, H / 2, 0)
        .scale(new T.Vector3(W, W, W)),
    );
  // MindAR returns pixel units. Normalize translation and basis together before comparing against table poses.
  for (let i = 0; i < 15; i++) pose.elements[i] /= W;
  return pose;
}
// Keep display hysteresis separate from fresh geometric evidence used for locking.
let paperReady = false,
  seenAt = -Infinity,
  shown = null,
  source = "",
  scans = 0;
let lastDetection = -Infinity;
async function scan(stamp) {
  let pose = null,
    flow = null;
  const now = performance.now();
  let flat = false;
  if (table && paperReady) {
    const r = await table.frame(ctx, stamp, null, true);
    flat = r.flat;
    if (r.ok) flow = r.pose;
  }
  // Re-detect on failure and periodically verify the fixed paper reference.
  if (
    !flat &&
    (!flow
      ? !placement.origin || now - lastDetection > 145
      : ++scans % 12 === 0)
  ) {
    // Reacquire against the full target after a gap. The old tracker's
    // patch coordinates can be seconds out of date during world tracking.
    if (transform && !flow && now - seenAt > 230) transform = null;
    lastDetection = now;
    pose = await mind();
  }
  if (flow && pose) {
    const a = new T.Vector3().setFromMatrixPosition(pose),
      b = new T.Vector3().setFromMatrixPosition(flow);
    if (a.distanceTo(b) > 0.12) pose = null;
  }
  if (pose && table && (!flow || !paperReady))
    paperReady = (await table.frame(ctx, stamp, pose, true)).ok;
  source = pose ? "识图" : flow ? "图内追踪" : "重识别";
  // Avoid switching estimators every time the detector verifies a good flow track.
  pose = flow || pose;
  if (!pose) {
    if (now - seenAt > 230) {
      // Keep the calibrated references searchable even after a long pan.
      stable = 0;
      prevCenter = null;
      shown = null;
    }
    return null;
  }
  const center = new T.Vector3().setFromMatrixPosition(pose);
  const rotation = new T.Quaternion().setFromRotationMatrix(pose).normalize();
  const old = shown && new T.Quaternion().setFromRotationMatrix(shown);
  const dist = prevCenter ? center.distanceTo(prevCenter) : Infinity;
  const angle = old ? old.angleTo(rotation) : Infinity;
  if (shown && now - seenAt < 230 && (dist > 0.48 || angle > 0.65)) {
    transform = null;
    source = "核对姿态";
    return null;
  }
  stable = dist < 0.085 && angle < 0.18 ? stable + 1 : 1;
  prevCenter = center;
  seenAt = now;
  const filtered = center.clone();
  if (shown && dist < 0.14 && angle < 0.26) {
    const alpha = Math.min(0.92, 0.38 + dist * 7 + angle * 1.8);
    filtered.lerp(new T.Vector3().setFromMatrixPosition(shown), 1 - alpha);
    rotation.slerp(old, 1 - alpha);
  }
  shown = new T.Matrix4()
    .makeRotationFromQuaternion(rotation)
    .setPosition(filtered);
  return pose;
}
function fail(err) {
  pumping = false;
  cancelAnimationFrame(renderHandle);
  console.error(err);
  sensors.stop();
  table?.clear();
  stream?.getTracks().forEach((t) => t.stop());
  tell(
    "已停止",
    err.name === "NotAllowedError"
      ? "请在微信与系统设置中允许相机权限，再重新进入。"
      : err.message || String(err),
  );
  $("go").parentElement.hidden = true;
  $("tools").hidden = false;
  $("play").disabled = true;
  $("modes").hidden = true;
  $("reset").hidden = true;
}
// Preview is never backpressured by recognition. Only one tracking sample
// can own the CPU canvas; skip busy samples, never queue stale poses.
let pumping = false,
  busy = false,
  latest = null,
  cameraFrames = 0,
  cameraHz = 0,
  mediaTime = -1;
// The tracker consumes just the newest
// unprocessed frame, independently of the camera and animation clocks.
const snapshot = Object.assign(document.createElement("canvas"), {
  width: w,
  height: h,
}).getContext("2d");
// When solving is consistently slower than the camera, present at camera
// cadence with a single frame of headroom. Never build a queue of poses.
const staging = document.createElement("canvas");
staging.width = w;
staging.height = h;
const stageCtx = staging.getContext("2d");
let displayed = null,
  pendingFrame = null;
// The camera drives the anchor transform, including frames with no draw
// calls. Keep it in 3D even when the anchor passes behind the camera.
function updateAnchor(frame) {
  if (
    !frame ||
    simulation ||
    cancelled ||
    !found ||
    mode !== "fixed" ||
    doc.policy === "paper" ||
    !placement?.fixed
  )
    return;
  const { stamp, heading, media, motion } = frame;
  if (stamp.time < placement.last) return;
  const m =
    placement.forFrame(stamp, heading, media, motion) ??
    placement.reproject(heading, stamp.time, motion);
  if (!m) return;
  root.matrix.copy(m);
  root.matrixWorldNeedsUpdate = true;
  root.updateWorldMatrix(false, false);
}
function flushCamera() {
  if (!pendingFrame) return;
  output.drawImage(staging, 0, 0);
  displayed = pendingFrame;
  pendingFrame = null;
  updateAnchor(displayed);
  cameraFrames++;
  if (root?.visible) dirty = true;
}
async function trackLatest(frame) {
  busy = true;
  try {
    while (pumping) {
      const epoch = generation;
      if (calibration) {
        await calibrateFrame(frame, calibration);
        break;
      }
      const direct = cancelled || (mode === "screen" && placement?.fixed);
      if (!direct) {
        frame.gpu = !!(locked && table?.bitmap);
        frame.directSurface =
          locked &&
          !universal &&
          recovery?.epoch !== epoch &&
          frame.surface === output.canvas;
        if (!frame.directSurface)
          (frame.gpu ? snapshot : ctx).drawImage(frame.surface, 0, 0);
      }
      if (universal) {
        if (!cancelled && (await probe(frame))) break;
        if (!item) break;
      }
      if (
        epoch !== generation ||
        !pumping ||
        (direct && !cancelled && mode === "fixed")
      )
        break;
      // A recognition operation can outlast a camera interval.
      if (!direct && latest !== frame && performance.now() - frame.at > 40) {
        frame = latest;
        continue;
      }
      const started = performance.now();
      await tick(0, frame);
      if (locked && !direct && mode === "fixed") {
        if (epoch === generation) cadence.solved(performance.now() - started);
      }
      if (
        epoch !== generation ||
        !locked ||
        mode !== "fixed" ||
        cancelled ||
        latest === frame ||
        performance.now() - latest.at > 50
      )
        break;
      frame = latest;
    }
  } catch (e) {
    fail(e);
  } finally {
    busy = false;
  }
}
function cameraFrame(t, meta) {
  if (!pumping) return;
  try {
    cameraHandle = video.requestVideoFrameCallback
      ? video.requestVideoFrameCallback(cameraFrame)
      : requestAnimationFrame(cameraFrame);
    if (video.readyState < 2 || (!meta && mediaTime === video.currentTime))
      return;
    mediaTime = video.currentTime;
    const W = video.videoWidth,
      H = video.videoHeight,
      k = Math.max(w / W, h / H);
    if (!W || !H) return;
    const now = performance.now();

    const media = Number.isFinite(meta?.mediaTime)
      ? meta.mediaTime * 1000
      : null;
    const stamp = cadence.sample(now, frameTime(now, meta), media);
    if (!stamp) return;
    stamp.orientation = sensors.at(stamp.time);
    if (stamp.orientation && mode === "fixed" && placement?.fixed) {
      stamp.orientation = placement.cameraHeading(
        stamp.orientation,
        stamp.orientation.kind === "设备姿态" ? sensors.orientations : sensors.rotations,
      );
    }
    // Use the media timeline for relative display motion, not the arrival
    // jitter of JS callbacks. Sensor integration keeps the original clock.
    const frame = {
      media,
      stamp,
      heading: stamp.orientation,
    };

    const pace = locked && mode === "fixed" && !cancelled && cadence.buffer;
    const target = pace ? stageCtx : output;
    if (pace) flushCamera();
    if (
      !calibration &&
      cameraProfile &&
      cameraProfile.W === W &&
      cameraProfile.H === H
    ) {
      if (cameraProfile.warp) {
        try {
          cameraProfile.warp.draw(video, target);
        } catch {
          cameraProfile.warp.dispose();
          cameraProfile.warp = null;
          target.drawImage(video, ...cameraProfile.rect);
          resetPlacement(false);
        }
      } else target.drawImage(video, ...cameraProfile.rect);
    } else
      target.drawImage(video, (w - W * k) / 2, (h - H * k) / 2, W * k, H * k);
    frame.at = now;
    frame.surface = target.canvas;
    if (
      item &&
      !cancelled &&
      !calibration &&
      mode === "fixed" &&
      doc.policy !== "paper"
    ) {
      frame.motion = previewMotion.capture(
        frame.surface,
        stamp.time,
        frame.heading,
        placement?.referenceMotion,
        placement?.fixed,
        ratio,
      );
    }
    latest = frame;
    if (pace) pendingFrame = frame;
    else {
      pendingFrame = null;
      displayed = frame;
      updateAnchor(displayed);
      cameraFrames++;
      // Group scans receive motion events before the first model exists.
      if (
        root?.visible &&
        mode === "fixed" &&
        (locked || paperReady || frame.heading || frame.motion)
      )
        dirty = true;
    }
    if (busy) return;
    void trackLatest(frame);
  } catch (e) {
    fail(e);
  }
}
async function tick(nowFrame, frame) {
  const epoch = generation,
    frameHeading = frame ? frame.heading : sensors.heading();
  const stamp = frame?.stamp ?? frameTime(performance.now());
  try {
    const direct =
      !simulation && (cancelled || (mode === "screen" && placement.fixed));
    if (simulation) {
      if (
        !cancelled &&
        !locked &&
        !placement.fixed &&
        performance.now() - demoStart > 15000
      )
        throw Error("模拟画面未能锁定，请检查识别图与留白边界。");
      draw(locked || (mode === "screen" && placement.fixed) ? ++index : index);
    }
    let pose,
      gapPrediction,
      via = "",
      n = 0;
    if (!cancelled && !(mode === "screen" && placement.fixed)) {
      try {
        if (!locked) {
          pose = await scan(stamp);
          if (!pose || stable < 3) confirmFrames = 0;
          if (
            epoch === generation &&
            mode === "fixed" &&
            table &&
            pose &&
            stable >= 3 &&
            performance.now() >= retryAt
          ) {
            const obs = await table.frame(
              ctx,
              stamp,
              confirmFrames ? null : pose,
              false,
              false,
              pose,
            );
            const aligned =
              !confirmFrames ||
              (obs.pose &&
                new T.Vector3()
                  .setFromMatrixPosition(obs.pose)
                  .distanceTo(new T.Vector3().setFromMatrixPosition(pose)) <
                  0.09);
            if (epoch === generation && mode === "fixed" && obs.ok && aligned) {
              if (++confirmFrames >= 4) {
                locked = true;
                recovery = null;
                n = obs.n;
                pose = obs.pose;
                item.play("locked");
              }
            } else {
              confirmFrames = 0;
              retryAt = performance.now() + 600;
            }
          }
        } else {
          // Prefer the map, so moving the print cannot move a healthy anchor.
          const r = await table.frame(
            frame?.directSurface ? output : frame?.gpu ? snapshot : ctx,
            stamp,
            null,
            false,
            !spatial,
            null,
            frame?.gpu,
          );
          if (epoch !== generation) return;
          n = r.n;
          cloud = r.cloud || 0;
          spatial = cloud >= 24;
          pose = r.pose;
          if (r.prediction)
            gapPrediction = new T.Matrix4().fromArray(r.prediction);
          via = r.spatial ? "三维定位" : r.weak ? "弱纹理平面" : "环境平面";
          // A solver can also return incompatible jumps while the display
          // is still waiting for a second consistent measurement.
          const rejected =
            pose &&
            placement.paused &&
            placement.pending &&
            stamp.time - placement.last > 480 &&
            !placement.confirmCandidate(pose, frameHeading, frame?.motion);
          if (pose && !rejected) recovery = null;
          else if (!simulation && found && !r.flat) {
            const card =
              !pose && r.measured && !r.local && r.cardPoints >= 20
                ? new T.Matrix4().fromArray(r.measured)
                : await recoverCard(frame, stamp, epoch);
            if (epoch !== generation) return;
            if (card) {
              pose = card;
              via = "图卡定位";
            }
          } else if (r.flat) recovery = null;
        }
      } catch (e) {
        if (!placement.fixed) throw e;
        console.warn(e);

        table?.clear();
        table = null;
        locked = false;
        paperReady = false;
        transform = null;
        pose = null;
      }
    }

    if (epoch !== generation) {
      transform = prevCenter = shown = null;
      paperReady = false;
      stable = confirmFrames = 0;
      seenAt = -Infinity;
      if (simulation) requestAnimationFrame(tick);
      return;
    }
    // Commit a completed pose and its buffered video frame together. A
    // late response must never rewind a newer frame already on screen.
    if (frame && pendingFrame === frame) flushCamera();
    const now = performance.now();
    if (!cancelled) {
      if (mode === "fixed" || !placement.fixed)
        placement.observe(
          pose,
          stamp.time,
          frameHeading,
          locked || (paperReady && stable >= 3),
          stamp.clock,
          spatial && via === "三维定位" && n >= 25 && table?.stats?.rms < 1.1,
          frame?.media,
          mode === "fixed" && found && doc.policy !== "paper",
          frame?.motion,
        );
      if (
        !pose &&
        gapPrediction &&
        !placement.translating &&
        locked &&
        mode === "fixed" &&
        spatial &&
        doc.policy !== "paper"
      )
        placement.previewGap(gapPrediction, stamp.time, stamp.clock, true);

      if (doc.policy !== "paper")
        pose = placement.pose(mode, sensors.heading());
      else pose = pose ? shown : null;
      if (mode === "screen" && pose) {
        const h = sensors.heading();
        tell(
          "体感环视 · " + (h?.kind || "手动"),
          h
            ? "单指旋转，双指平移或缩放。点归零回到中央。"
            : "单指旋转，双指平移或缩放。点归零居中并重试体感授权。",
        );
      } else if (
        mode === "fixed" &&
        doc.policy !== "paper" &&
        placement.unverified(stamp.time)
      ) {
        tell("固定原位 · 正在找回", "请重新对准原来的图卡，模型已保留。");
      } else if (placement.coasting) {
        /* Keep the status stable for a dropped frame. */
      } else if (placement.predicting)
        tell("固定原位 · 短时预测", "请放慢移动，保持图卡或周围景物清晰。");
      else if (placement.translating)
        tell(
          "固定原位 · 帧间追踪",
          "正在用画面移动估计位置，请保持周围景物清晰。",
        );
      else if (placement.bridge)
        tell("固定原位 · 仅估计转向", "请对准原来的图卡或建图时的背景。");
      else if (!pose && placement.origin)
        tell("固定原位 · 正在找回", "请对准原来的图卡或建图时的背景。");
      else if (!pose)
        tell("寻找识别图", "对准识别图，尽量拍全画面并留出四周环境。");
      else if (via === "图卡定位")
        tell("固定原位 · 图卡定位", "已找回图卡，正在继续追踪周围环境。");
      else if (locked)
        tell(
          "固定原位 · " + (via || "已锁定"),
          spatial
            ? table?.stats?.estimatedScale
              ? "空间已锁定，距离为估算值。请保持周围环境可见。"
              : "空间已锁定，可移走图卡。请保持周围环境可见。"
            : "已自动锁定平面。缓慢横移手机约 5–10 厘米，保留图卡可提高建图精度。",
        );
      else if (doc.policy === "paper") tell("跟随纸张", "请保持识别图可见。");
      else
        tell(
          "固定原位 · 尚未建图",
          table
            ? "请保留图卡，稍微后退让桌角、墙角或固定物体入镜。"
            : "环境追踪不可用，请保持识别图可见。",
        );
    } else {
      pose = null;
      tell("已取消放置", "点击重新扫描后，再对准识别图。");
    }
    if (simulation) output.drawImage(canvas, 0, 0);
    const previouslyVisible = root.visible;
    // A missed measurement must not end the current placement. Keep the
    // displayed matrix out of the tracker and wait for a fresh pose.
    // Keep the model and animation alive offscreen. A short grace period
    // covers dropped frames, never an indefinite screen-space anchor.
    const fixedView = mode === "fixed" && doc.policy !== "paper";
    const verified = !fixedView || !placement.unverified(stamp.time);
    const ready =
      !fixedView || found || locked || (stable >= 2 && !placement.paused);
    if (pose && verified && ready) lastProjection = stamp.time;
    const grace =
      found &&
      !cancelled &&
      doc.policy !== "paper" &&
      stamp.time - lastProjection < (fixedView ? placement.graceMs() : 240);
    root.visible =
      ready &&
      ((verified && !!pose && (locked || doc.policy !== "required")) ||
        (grace &&
          previouslyVisible &&
          (verified ||
            stamp.time - lastProjection <
              Math.min(160, placement.solvePeriod * 1.6))));
    if (root.visible && !found) {
      animationStamp = performance.now();
      found = true;
      if (universal && !pinned && doc.policy !== "paper") setPinned(true, true);
      item.beginPlacement?.();
      item.play("found");
    }
    if (pose) {
      root.matrix.copy(pose);
      root.matrixWorldNeedsUpdate = true;
    }
    // A worker reply may describe an older frame than the current preview.
    // Apply its correction at the current camera time, even if hidden.
    updateAnchor(displayed);
    dirty ||= previouslyVisible || root.visible;
    framesSeen++;
    if (now - last >= 750) {
      inputHz = Math.round((framesSeen * 1000) / (now - last));
      cameraHz = Math.round((cameraFrames * 1000) / (now - last));
      cameraFrames = 0;
      framesSeen = 0;
      last = now;
    }
    if ($("instructions").open || simulation || location.search === "?test")
      $("stats").textContent =
        (cancelled
          ? "等待扫描"
          : mode === "screen" && found
            ? sensors.heading()?.kind || "手动环视"
            : locked
              ? (spatial ? "3D 点 " + cloud + " · 内点 " : "环境点 ") + n
              : source + " · 稳定帧 " + stable) +
        "  /  " +
        (simulation ? "回放 " : "相机 " + cameraHz + " Hz · ") +
        (direct ? "" : "追踪 " + inputHz + " Hz · ") +
        "渲染 " +
        (root.visible ? renderFPS : 0) +
        " FPS" +
        (locked && mode === "fixed"
          ? " · " +
            (table?.stats?.mode || "视觉") +
            " · 回环 " +
            (table?.stats?.loops || 0) +
            " · 地图 " +
            (table?.stats?.atlas?.count || 0) +
            " 帧 · " +
            (table?.stats?.atlas?.status || "内存") +
            " · " +
            (table?.stats?.vio?.arm ? "IMU 间距已估计" : "IMU 间距待估计")
          : "");
    if (simulation || location.search === "?test") {
      const p =
        pose && new T.Vector3().setFromMatrixPosition(pose).project(camera);
      window.sample = {
        visible: root.visible,
        period: cadence.period,
        buffered: cadence.buffer,
        solvePeriod: placement.solvePeriod,
        displayedPose: root.visible ? root.matrix.toArray() : null,
        placement: mode,
        via,
        cloud,
        spatial,
        rms: table?.stats?.rms,
        heading: sensors.heading()?.kind,
        center: pose && placement.center.clone().applyMatrix4(pose).toArray(),
        bridge: placement.bridge,
        translating: placement.translating,
        paused: placement.paused,
        pose: pose?.elements.slice(),
        time: mixer.time,
        playing: item.running(),
        fused: !!table?.stats?.fused,
        vio: table?.stats?.vio,
        atlas: table?.stats?.atlas,
        loops: table?.stats?.loops,
        mode: table?.stats?.mode,
        blocked: table?.stats?.blocked,
        seq: table?.stats?.id,
        index,
        source,
        stable,
        n,
        locked,
        angle: pose && (Math.asin(pose.elements[6]) * 180) / Math.PI,
        x: p && ((p.x + 1) * w) / 2,
        y: p && ((1 - p.y) * h) / 2,
        calls: renderer.info.render.calls,
      };
      if (simulation && index >= 80) {
        tickEnd();
        tell(
          "回放结束",
          spatial
            ? "图卡已移出。三维定位使用周围的空间点。"
            : "本轮未建立三维地图，请查看定位状态。",
        );
        return;
      }
    }
    if (simulation) requestAnimationFrame(tick);
  } catch (e) {
    fail(e);
  }
}
let updateClip,
  dirty = false,
  lastPaint = 0,
  count = 0,
  epochFPS = 0,
  renderFPS = 0,
  renderHandle;
let animationStamp = 0;
document.addEventListener("visibilitychange", () => {
  animationStamp = performance.now();
  if (!simulation && placement && mode === "fixed") {
    generation++;

    cadence.reset();
    placement.resetPrediction();
    previewMotion.reset();
    paperReady = false;
    stable = confirmFrames = 0;
    if (root) {
      root.visible = false;
      lastProjection = -Infinity;
      dirty = true;
    }
    transform = prevCenter = shown = null;
    lastDetection = seenAt = -Infinity;
    pendingFrame = null;
  }
});
function advance(t) {
  if (t <= animationStamp) return;
  const dt = (t - animationStamp) / 1000;
  animationStamp = t;
  if (found && !cancelled && !document.hidden) mixer.update(dt);
}
// Lower only the GL backing buffer on sustained overload. Keep the
// camera, tracking coordinates, aspect ratio and touch projection unchanged.
let slow = 0,
  fast = 0,
  level = 0;
function tune(t) {
  if (
    !root.visible ||
    (mode !== "screen" && !item.running()) ||
    document.hidden ||
    t - lastPaint > 200
  ) {
    slow = fast = 0;
    return;
  }
  const dt = t - lastPaint;
  slow = dt > (appleMobile ? 26 : 36) ? slow + 1 : Math.max(0, slow - 1);
  fast = dt < 23 ? fast + 1 : Math.max(0, fast - 2);
  if ((slow >= 12 && level < 2) || (fast >= 240 && level > 0)) {
    level += slow >= 12 ? 1 : -1;
    renderer.setSize(w - level * 60, h - level * 80, false);
    updateClip();
    slow = fast = 0;
  }
}
function paint(t) {
  dirty = false;
  tune(t);
  advance(t);
  lastPaint = t;
  renderer.render(scene, camera);
  item.syncHTML?.(renderer, camera, root.visible, mode);
  count++;
  if (t - epochFPS > 700) {
    renderFPS = Math.round((count * 1000) / (t - epochFPS));
    epochFPS = t;
    count = 0;
  }
}
function animate(t) {
  if (xrEntry) {
    const hide =
      !pumping ||
      !found ||
      cancelled ||
      mode !== "fixed" ||
      doc.policy === "paper";
    if (xrEntry.hidden !== hide) xrEntry.hidden = hide;
  }
  if (
    pendingFrame &&
    (performance.now() - pendingFrame.at >= cadence.limit ||
      !locked ||
      mode !== "fixed")
  )
    flushCamera();
  const moving = root.visible && (item.running() || mode === "screen");
  advance(t);
  if (dirty || (moving && t - lastPaint >= 15)) {
    if (root.visible && mode === "screen" && placement.origin) {
      root.matrix.copy(placement.pose(mode, sensors.heading()));
      root.matrixWorldNeedsUpdate = true;
    }
    paint(t);
  }
  renderHandle = requestAnimationFrame(animate);
}
let animFrame;
function tickEnd() {
  if (root.visible) dirty = true;
}
async function start(mock) {
  enter();
  manual?.destroy();
  manual = null;
  $("manual").disabled = universal;
  $("manual").textContent = "返回 3D 查看";
  simulation = mock;
  $("go").disabled = $("demo").disabled = true;
  try {
    tell("加载中", "首次加载本地视觉引擎与模型，请稍候。");
    if (universal || doc.policy !== "paper") void sensors.start();
    if (mock) draw = await replay(ctx, url(doc.target.image), true);
    else {
      if (!navigator.mediaDevices?.getUserMedia)
        throw Error(
          "当前页面无法使用摄像头。请使用 HTTPS 或本机 localhost 打开。",
        );
      await openVideo();
    }
    if (universal) {
      $("go").parentElement.hidden = true;
      pumping = true;
      cameraFrame(performance.now());
      if (pumping) await prepareCards();
      return;
    }
    await init();
    await viewed();
    $("go").parentElement.hidden = true;
    $("tools").hidden = false;
    $("modes").hidden = doc.policy !== "optional";
    $("manual").hidden = true;
    demoStart = last = lastPaint = epochFPS = performance.now();
    renderHandle = requestAnimationFrame(animate);
    if (mock) tick();
    else {
      pumping = true;
      cameraFrame(performance.now());
    }
  } catch (e) {
    fail(e);
  }
}
$("go").onclick = () => start(false);
let cameraHandle,
  xrEntry,
  inXR = false;
async function openVideo() {
  stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: "environment" },
      width: { ideal: 1280 },
      height: { ideal: 960 },
    },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
}
async function enableSpatial() {
  if (
    !window.isSecureContext ||
    !navigator.xr ||
    !(await navigator.xr.isSessionSupported("immersive-ar"))
  )
    return;
  const { runSpatial } = await import("./spatial-xr.js?v=92");
  const note = document.createElement("p");
  note.textContent =
    "默认自动锁定。可选的 WebXR 模式在支持的安卓 Chrome 上调用 Google Play AR 服务（ARCore）。";
  const link = document.createElement("a");
  link.href = "https://policies.google.com/privacy";
  link.textContent = "Google 隐私政策";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  note.append(link);
  $("privacy").replaceChildren(
    "普通扫描在本机处理相机画面和运动数据。",
    ...Array.from(note.cloneNode(true).childNodes),
  );
  $("instructions").querySelector("h2").after(note.cloneNode(true));
  xrEntry = document.createElement("button");
  xrEntry.id = "spatialEntry";
  xrEntry.hidden = true;
  xrEntry.textContent = "WebXR";
  $("tools").append(xrEntry);
  xrEntry.onclick = async () => {
    if (
      inXR ||
      !pumping ||
      !found ||
      cancelled ||
      mode !== "fixed" ||
      doc.policy === "paper"
    )
      return;
    const work = item;
    inXR = true;
    xrEntry.hidden = true;
    pumping = false;
    generation++;
    cancelAnimationFrame(renderHandle);
    if (video.cancelVideoFrameCallback)
      video.cancelVideoFrameCallback(cameraHandle);
    else cancelAnimationFrame(cameraHandle);
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    pendingFrame = latest = displayed = null;
    let message = "";
    try {
      // requestSession must be called synchronously from the gesture.
      await runSpatial({
        stage: $("stage"),
        renderer,
        scene,
        root,
        item: work,
        width: doc.target.width,
        advance,
        ctx,
        ready: async () => {
          while (busy) await new Promise((resolve) => setTimeout(resolve, 15));
          if (work !== item) throw Error("作品已切换，请重新扫描");
          transform = null;
          if (!locked) work.play("locked");
        },
        detect: async (previous) => {
          const m = previous
            ? await detector.trackUpdate(
                previous,
                await detector.track(canvas, previous, targetIndex),
              )
            : (
                await detector.match(
                  (await detector.detect(canvas)).featurePoints,
                  targetIndex,
                )
              ).modelViewTransform;
          return m ? { m, pose: normalizedCard(m) } : null;
        },
      });
    } catch (e) {
      console.warn(e);
      message = "空间锁定不可用，已返回普通扫描";
    } finally {
      inXR = false;
      try {
        renderer.setSize(w, h, false);
        updateClip();
        resetPlacement(false);
        item.syncHTML?.(renderer, camera, false);
        await openVideo();
        mediaTime = -1;
        cadence.reset();
        pumping = true;
        renderHandle = requestAnimationFrame(animate);
        cameraFrame(performance.now());
        if (message) {
          xrEntry.textContent = "暂不可用";
          setTimeout(() => (xrEntry.textContent = "WebXR"), 3500);
          tell(message, "请重新对准图卡。");
        }
      } catch (e) {
        fail(e);
      }
    }
  };
}
enableSpatial().catch((e) => console.warn("WebXR unavailable", e));
$("demo").onclick = () => start(true);
function choose(next) {
  if (next === mode) return;
  if (placement && !simulation) {
    generation++;
    flushCamera();

    confirmFrames = 0;
    transform = prevCenter = shown = null;
    lastDetection = seenAt = -Infinity;
    paperReady = false;
    scans = stable = 0;
    hit = -1;
    votes = 0;
    cadence.reset();
    placement.resetPrediction();
    previewMotion.reset();
  }
  mode = next;
  if (universal) preferredMode = mode;
  panScreen();
  resizeModel?.(size);
  $("homeFixed").setAttribute("aria-pressed", mode === "fixed");
  $("homeOrbit").setAttribute("aria-pressed", mode === "screen");
  $("fixed").setAttribute("aria-pressed", mode === "fixed");
  $("screen").setAttribute("aria-pressed", mode === "screen");
  if (next === "screen") confirmFrames = 0;
  $("zero").hidden = mode !== "screen";
  if (!placement || !root) return;
  if (mode === "fixed") {
    placement.live = null;
    placement.paused = true;
  }
  lastProjection = -Infinity;
  const m = placement.pose(mode, sensors.heading());
  root.visible = !!m;
  if (m) {
    root.matrix.copy(m);
    root.matrixWorldNeedsUpdate = true;
  }
  dirty = true;
  if (simulation && index >= 80) {
    tickEnd();
    tell(
      mode === "screen" ? "体感环视" : "固定原位",
      "回放结束，返回首页后可体验实时相机。",
    );
    if (mode === "fixed" && placement.fixed) {
      root.visible = true;
      root.matrix.copy(placement.fixed);
      root.matrixWorldNeedsUpdate = true;
      dirty = true;
    }
  }
}
$("zero").onclick = () => {
  if (!sensors.heading()) void sensors.start();
  placement.recenter(sensors.heading());
  panScreen(0, 0, true);
};
$("fixed").onclick = () => choose("fixed");
$("screen").onclick = () => choose("screen");
let calibration = null,
  cameraProfile = null;
const calibrateBtn = document.createElement("button");
calibrateBtn.textContent = "用图卡标定相机";
calibrateBtn.hidden = true;
$("done").before(calibrateBtn);
const calibrationNote = document.createElement("p");
calibrateBtn.before(calibrationNote);
const restoreCamera = document.createElement("button");
const keepMap = document.createElement("button"),
  forgetMap = document.createElement("button");
const mapNote = document.createElement("p");
forgetMap.textContent = "清除此图卡的本机地图";
mapNote.textContent =
  "可选：在本机保存环境特征和空间点，供下次扫描核验。不会上传相机画面。";
for (const el of [mapNote, keepMap, forgetMap]) {
  el.hidden = true;
  $("done").before(el);
}
function mapKey() {
  return JSON.stringify([
    "paper95",
    url(doc.target.mind),
    doc.target.width,
    ratio,
  ]);
}
function remembered() {
  try {
    return !!doc && !simulation && localStorage.getItem(mapKey()) === "1";
  } catch {
    return false;
  }
}
function mapControls() {
  const hide = !table || !calibrationAvailable() || !!calibration;
  mapNote.hidden = keepMap.hidden = forgetMap.hidden = hide;
  keepMap.textContent = remembered() ? "停止保存环境地图" : "记住本机环境";
}
keepMap.onclick = () => {
  try {
    const id = mapKey(),
      enable = !remembered();
    if (enable) localStorage.setItem(id, "1");
    else localStorage.removeItem(id);
    table.worker.postMessage({ archiveControl: { id: enable ? id : null } });
    mapControls();
  } catch {
    mapNote.textContent = "浏览器不允许本机存储，继续使用内存地图。";
  }
};
forgetMap.onclick = async () => {
  try {
    const id = mapKey();
    localStorage.removeItem(id);
    table.worker.postMessage({ archiveControl: { id: null } });
    const { storage } = await import("./atlas.js?v=95");
    await storage("delete", id);
    mapNote.textContent =
      "已清除本机存储并停止保存。当前页面仍可使用内存追踪。";
    mapControls();
  } catch {
    mapNote.textContent = "清除失败，请检查浏览器存储权限。";
  }
};
restoreCamera.textContent = "恢复默认相机";
restoreCamera.hidden = true;
calibrateBtn.after(restoreCamera);
function calibrationAvailable() {
  return (
    !simulation &&
    pumping &&
    doc &&
    detector &&
    mode === "fixed" &&
    !inXR &&
    doc.policy !== "paper"
  );
}
function openHelp() {
  mapControls();
  calibrateBtn.hidden = !calibrationAvailable() && !calibration;
  restoreCamera.hidden =
    !cameraProfile || !calibrationAvailable() || !!calibration;
  calibrateBtn.textContent = calibration ? "取消标定" : "用图卡标定相机";
  if (!calibration)
    calibrationNote.textContent = calibrateBtn.hidden
      ? ""
      : cameraProfile
        ? "本页已标定。"
        : "可选标定会重置当前放置。请保持图卡平整，分别从左、右、上方斜拍。";
  $("instructions").showModal();
}
$("manualAR").onclick = $("help").onclick = openHelp;
function endCalibration(note) {
  calibration = null;
  calibrationNote.textContent = note;
  calibrateBtn.textContent = "重新标定";
  $("modes").hidden = doc.policy !== "optional";
  $("reset").hidden = $("play").hidden = false;
  restoreCamera.hidden = !cameraProfile;
  resetPlacement(false);
  if (!$("instructions").open) $("instructions").showModal();
}
restoreCamera.onclick = () => {
  cameraProfile?.warp?.dispose();
  cameraProfile = null;
  endCalibration("已恢复默认相机。");
};
calibrateBtn.onclick = () => {
  if (calibration) return endCalibration("已取消，保留原参数。");
  if (!calibrationAvailable()) return;
  $("instructions").close();
  resetPlacement(false);
  calibration = {
    fit: new CameraFit(),
    start: performance.now(),
    next: 0,
    W: video.videoWidth,
    H: video.videoHeight,
  };
  $("modes").hidden = $("reset").hidden = $("play").hidden = true;
};
async function calibrateFrame(frame, c) {
  const now = performance.now();
  if (
    c.W !== video.videoWidth ||
    c.H !== video.videoHeight ||
    now - c.start > 35000
  )
    return endCalibration("有效角度不足或画面尺寸变化，已保留原参数。");
  if (now < c.next) return;
  c.next = now + 130;
  ctx.drawImage(frame.surface, 0, 0);
  tell(
    "相机标定 · " + c.fit.frames.length + " 帧",
    "保持图卡平整并拍全，从左右及上方缓慢斜拍。可点帮助取消。",
  );
  try {
    if (!c.m) {
      const { featurePoints } = await detector.detect(canvas);
      c.m = (
        await detector.match(featurePoints, targetIndex)
      ).modelViewTransform;
      return;
    }
    const matches = await detector.track(canvas, c.m, targetIndex);
    c.m = await detector.trackUpdate(c.m, matches);
    if (c !== calibration || !c.m) return;
    c.fit.add(matches, detector.markerDimensions[targetIndex][0]);
    const model = c.fit.fit(),
      rect = calibratedRect(model, c.W, c.H);
    if (rect && c.fit.frames.length >= 12 && c.fit.frames.length !== c.tried) {
      c.tried = c.fit.frames.length;
      const { lens } = await table.call({
        lens: { frames: c.fit.frames, model },
      });
      if (c !== calibration) return;
      if (!lens && c.fit.frames.length < 20) return;
      let warp = null;
      if (lens)
        try {
          warp = makeWarp(lens, c.W, c.H);
        } catch (e) {
          console.warn(e);
        }
      cameraProfile?.warp?.dispose();
      cameraProfile = { rect, warp, W: c.W, H: c.H };
      endCalibration(
        (warp
          ? "畸变标定通过，留出点均方根误差 " + lens.rms.toFixed(2) + " px。"
          : "畸变数据不足，仅校正焦距与主点。") +
          "焦距约 " +
          Math.round(warp ? lens.c[0] : model.f) +
          " 像素（480 × 640 分析画面）。本页生效，请重新扫描。",
      );
    } else if (c.fit.frames.length >= 24)
      endCalibration("标定未通过一致性或裁切检查，已保留原参数。");
  } catch (e) {
    if (c === calibration) endCalibration("标定失败，请检查图卡和光线后重试。");
  }
}
function resetPlacement(cancel) {
  if (!placement) return;
  cancelAnimationFrame(animFrame);
  generation++;

  lastDetection = -Infinity;
  cloud = 0;
  spatial = false;
  cancelled = cancel;
  cadence.reset();
  pendingFrame = null;
  hit = -1;
  $("reset").dataset.label = cancelled ? "重扫" : "取消";
  $("reset").setAttribute("aria-label", cancelled ? "重新扫描" : "取消放置");
  placement.clear();
  recovery = null;
  previewMotion.reset();
  lastProjection = -Infinity;
  if (autoPinned) setPinned(false);

  framing = null;
  panScreen();
  resizeModel?.(1);
  root.visible = false;
  dirty = true;
  transform = prevCenter = shown = null;
  found = locked = paperReady = false;
  seenAt = -Infinity;
  confirmFrames = stable = scans = retryAt = 0;
  mixer.stopAllAction();
  if (simulation) {
    if (index >= 80) requestAnimationFrame(tick);
    index = 0;
    demoStart = performance.now();
  }
}
$("reset").onclick = () => resetPlacement(!cancelled);
$("play").onclick = () => {
  if (root?.visible) {
    item.play();
    if (simulation && index >= 80) {
      last = performance.now();
      tickEnd();
    }
  }
};
$("sizeReset").onclick = () => (manual ? manual.resetSize() : resizeModel?.(1));
$("sizeReset").addEventListener("zoom", (e) => showSize(e.detail));
$("manual").onclick = async () => {
  enter();
  try {
    tell("加载中", "正在加载 3D 内容…");
    manual = await viewer($("stage"), doc, ratio, url);
    manual.play();
    await viewed();
    tell("手动查看", "单指拖动旋转，双指开合或滚轮缩放。");
    $("tools").hidden = false;
    $("zero").hidden = true;
    $("reset").hidden = true;
    $("manualAR").hidden = true;
    $("play").onclick = () => manual.play();
  } catch (e) {
    fail(e);
  }
};
boot().catch((e) => {
  $("privacy").textContent = "入口暂不可用，请核对链接或重新申请预览。";
  console.error(e);
});
addEventListener("pagehide", () => {
  pumping = false;
  cancelAnimationFrame(renderHandle);
  sensors.stop();
  stream?.getTracks().forEach((t) => t.stop());
  table?.clear();
});
for (const [id, path] of Object.entries({
  back: "M6 6l12 12M18 6 6 18",
  zero: "M3 12h4m10 0h4M12 3v4m0 10v4M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  play: "M4 10a8 8 0 1 1 2 8M4 4v6h6",
  manualAR:
    "M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 3v.1M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
  fixed:
    "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  screen: "M8 3h8v18H8zM5 9c-9 4 0 9 14 5l-2-2m2 2-1 3",
})) {
  $(id).insertAdjacentHTML(
    "afterbegin",
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
      path +
      '"/></svg>',
  );
}
