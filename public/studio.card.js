import { compile } from "./studio.tasks.js";
const $ = (id) => document.getElementById(id),
  clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.round(w);
  c.height = Math.round(h);
  return c;
}
async function pdfPage(doc, n) {
  const page = await doc.getPage(n),
    v = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({
    scale: Math.min(3, 3400 / Math.max(v.width, v.height)),
  });
  const c = canvas(viewport.width, viewport.height);
  await page.render({ canvasContext: c.getContext("2d"), viewport }).promise;
  return c;
}
// Map the output rectangle to four user-selected page corners.
function rectify(src, p) {
  const [[a, b], [c, d], [e, f], [g, h]] = p;
  const dist = (i, j) => Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]);
  for (let i = 0; i < 4; i++) {
    const [x, y] = p[i],
      [u, v] = p[(i + 1) % 4],
      [w, z] = p[(i + 2) % 4];
    if ((u - x) * (z - v) - (v - y) * (w - u) <= 0)
      throw Error("请保持四角顺序，边线不能交叉");
  }
  const W = Math.round(Math.max(dist(0, 1), dist(2, 3))),
    H = Math.round(Math.max(dist(1, 2), dist(0, 3)));
  if (W * H > 16000000 || Math.min(W, H) < 160)
    throw Error("选区短边至少 160 像素，最多 1600 万像素");
  const det = (c - e) * (h - f) - (g - e) * (d - f);
  const k = ((a - c + e - g) * (h - f) - (b - d + f - h) * (g - e)) / det;
  const l = ((b - d + f - h) * (c - e) - (a - c + e - g) * (d - f)) / det;
  const out = canvas(W, H),
    ctx = out.getContext("2d"),
    img = ctx.createImageData(W, H),
    data = src.getContext("2d").getImageData(0, 0, src.width, src.height).data;
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W,
        v = (y + 0.5) / H,
        t = 1 + k * u + l * v;
      const px = clamp(
          Math.floor((a + u * (c - a + k * c) + v * (g - a + l * g)) / t),
          0,
          src.width - 1,
        ),
        py = clamp(
          Math.floor((b + u * (d - b + k * d) + v * (h - b + l * h)) / t),
          0,
          src.height - 1,
        );
      const at = 4 * (py * src.width + px);
      for (let m = 0; m < 4; m++) img.data[i++] = data[at + m];
    }
  ctx.putImageData(img, 0, 0);
  return out;
}
export function cardEditor({ submit, width, library }) {
  const dlg = $("builder");
  dlg.innerHTML = `<div class="row"><h2>创建识别图</h2><button id="bcancel">关闭</button></div>
 <div class="cardTools"><button id="bfile">打开图片 / PDF</button><button id="bcamera">拍摄</button><button id="bcapture" hidden>拍照使用</button><button id="blib">素材库</button>
 <span id="pages" hidden>第 <input type="number" id="pageNo" min="1" value="1"> / <b id="pagesN"></b> 页</span>
 <button id="brotate">旋转 90°</button><button id="bflip">翻转</button><button id="btrim">去白边</button><button id="borig">恢复原图</button></div>
 <div class="cardBody"><div id="bboard"><p id="btip">打开教材图片或 PDF，也可以直接粘贴截图</p><canvas id="bc" hidden></canvas><video id="bvideo" muted autoplay playsinline hidden></video></div>
 <div><label>识别图名称<input id="bname" maxlength="130"></label>
 <label>实际识别区域宽度 · mm<input id="bwidth" type="number" min="10" max="3000"></label>
 <label>选区方式<select id="bmode"><option value="rect">矩形裁剪</option><option value="quad">四角透视校正</option><option value="1">正方形</option><option value="1.77778">16 : 9</option><option value=".7071">A 系列竖版</option></select></label>
 <p>拖动框角微调，框内拖动移动选区。矩形模式下从任意位置拖出新框可按住 Shift。</p>
 <label>预览缩放<input id="bzoom" type="range" min="1" max="4" step=".1" value="1"></label>
 <label>亮度<input id="bright" type="range" min="50" max="150" value="100"></label><label>对比度<input id="contrast" type="range" min="50" max="180" value="100"></label>
 <div class="pair"><button id="bedit">编辑选区</button><button id="bpreview">预览成品</button></div>
 <button id="btest" class="primaryLite">分析识别特征</button>
 <p role="status" id="bmetrics"></p><button id="bsim" hidden>模拟试扫与相似图检查</button><p id="breport"></p></div></div>
 <div class="row"><small id="bstate" role="status"></small><span class="grow"></span><button id="bstore">只存入素材库</button><button id="bapply" class="accent">用于当前作品</button></div>`;
  const c = $("bc"),
    ctx = c.getContext("2d"),
    board = $("bboard");
  let original,
    source,
    doc,
    p,
    drag,
    output,
    compiled,
    request,
    generation = 0,
    points = [],
    preview = false;
  const state = (s) => ($("bstate").textContent = s);
  const filter = () =>
    "brightness(" +
    $("bright").value +
    "%) contrast(" +
    $("contrast").value +
    "%)";
  function invalidate() {
    generation++;
    request?.abort();
    compiled = output = null;
    preview = false;
    points = [];
    $("bmetrics").textContent = "";
    $("bsim").hidden = true;
    $("breport").textContent = "";
    state("");
    $("btest").disabled = false;
  }
  function paint() {
    if (!source) return;
    const img = preview ? output : source,
      scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    c.width = img.width * scale;
    c.height = img.height * scale;
    const factor =
      Math.min(
        (board.clientWidth - 20) / c.width,
        (board.clientHeight - 20) / c.height,
      ) * +$("bzoom").value;
    c.style.width = c.width * factor + "px";
    c.style.height = c.height * factor + "px";
    ctx.filter = preview ? "none" : filter();
    ctx.drawImage(img, 0, 0, c.width, c.height);
    ctx.filter = "none";
    const r = 5 / factor;
    if (preview) {
      ctx.fillStyle = "#007e61";
      for (const [x, y] of points)
        ctx.fillRect(
          x * c.width - 1 / factor,
          y * c.height - 1 / factor,
          2 / factor,
          2 / factor,
        );
      return;
    }
    ctx.beginPath();
    for (const [x, y] of p) ctx.lineTo(x * scale, y * scale);
    ctx.closePath();
    ctx.strokeStyle = "#08af83";
    ctx.lineWidth = 2 / factor;
    ctx.stroke();
    ctx.rect(0, 0, c.width, c.height);
    ctx.fillStyle = "#122c3580";
    ctx.fill("evenodd");
    for (const [x, y] of p) {
      ctx.beginPath();
      ctx.arc(x * scale, y * scale, r, 0, Math.PI * 2);
      ctx.fillStyle = "white";
      ctx.fill();
      ctx.stroke();
    }
  }
  function reset(src) {
    invalidate();
    source = src;
    p = [
      [0, 0],
      [src.width, 0],
      [src.width, src.height],
      [0, src.height],
    ];
    $("bmode").value = "rect";
    $("bzoom").value = 1;
    c.hidden = false;
    $("btip").hidden = true;
    paint();
    state(src.width + " × " + src.height + " px");
  }
  function restore() {
    $("bright").value = $("contrast").value = 100;
    if (original) reset(original);
  }
  function finish() {
    if (stream) throw Error("请先拍照或取消拍摄");
    if (!source) throw Error("请先选择图片");
    if (!output) {
      const raw = rectify(source, p);
      output = canvas(raw.width, raw.height);
      const g = output.getContext("2d");
      g.fillStyle = "white";
      g.fillRect(0, 0, raw.width, raw.height);
      g.filter = filter();
      g.drawImage(raw, 0, 0);
    }
    preview = true;
    paint();
    state(output.width + " × " + output.height + " px");
    return output;
  }
  async function guard(fn) {
    try {
      await fn();
    } catch (e) {
      if (e.name !== "AbortError") state(e.message || "处理失败，请换一张图");
    }
  }

  let stream;
  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    $("bvideo").srcObject = null;
    $("bvideo").hidden = $("bcapture").hidden = true;
    $("bcamera").textContent = "拍摄";
    c.hidden = !source;
    $("btip").hidden = !!source;
  }
  async function open(file) {
    if (!dlg.open) {
      dlg.showModal();
      $("bwidth").value = width();
      $("bname").value = "";
      $("pages").hidden = true;
      c.hidden = true;
      $("btip").hidden = false;
      state("");
    }
    if (!file) return;
    stopCamera();
    invalidate();
    const id = generation;
    state("读取文件…");
    source = original = null;
    c.hidden = true;
    $("btip").hidden = false;
    doc?.destroy();
    doc = null;
    $("pages").hidden = true;
    $("bname").value = file.name.replace(/\.[^.]+$/, "").slice(0, 115);
    let src;
    if (/\.pdf$/i.test(file.name)) {
      const pdf = await import("./studio.pdf.js");
      pdf.GlobalWorkerOptions.workerSrc = new URL(
        "./studio.pdf.worker.js",
        import.meta.url,
      ).href;
      const result = await pdf.getDocument({
        data: await file.arrayBuffer(),
        isEvalSupported: false,
        useSystemFonts: true,
      }).promise;
      if (id !== generation) {
        result.destroy();
        return;
      }
      doc = result;
      $("pages").hidden = false;
      $("pagesN").textContent = doc.numPages;
      $("pageNo").max = doc.numPages;
      $("pageNo").value = 1;
      src = await pdfPage(doc, 1);
    } else {
      const img = await createImageBitmap(file);
      const s = Math.min(1, 4000 / Math.max(img.width, img.height));
      src = canvas(img.width * s, img.height * s);
      src.getContext("2d").drawImage(img, 0, 0, src.width, src.height);
      img.close();
    }
    if (id !== generation) return;
    original = src;
    restore();
  }
  $("pageNo").onchange = () =>
    guard(async () => {
      invalidate();
      const id = generation;
      const n = clamp(Math.round(+$("pageNo").value), 1, doc.numPages);
      $("pageNo").value = n;
      state("渲染页面…");
      source = original = null;
      c.hidden = true;
      const src = await pdfPage(doc, n);
      if (id === generation) {
        original = src;
        restore();
      }
    });
  dlg.onclose = () => {
    invalidate();
    source = original = null;
    stopCamera();
    doc?.destroy();
    doc = null;
  };
  $("bcancel").onclick = () => dlg.close();
  $("blib").onclick = () => {
    dlg.close();
    library();
  };
  for (const [button, file] of [
    ["bfile", "sourceFile"],
    ["bcamera", "cameraFile"],
  ]) {
    $(button).onclick = () => $(file).click();
    $(file).onchange = (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (f) guard(() => open(f));
    };
  }

  $("bcamera").onclick = () =>
    guard(async () => {
      if (stream) {
        stopCamera();
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        $("cameraFile").click();
        return;
      }
      const id = generation;
      try {
        const result = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
          },
          audio: false,
        });
        if (id !== generation || !dlg.open) {
          result.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = result;
        $("bvideo").srcObject = stream;
        $("bvideo").hidden = $("bcapture").hidden = false;
        c.hidden = $("btip").hidden = true;
        $("bcamera").textContent = "取消拍摄";
      } catch {
        state("摄像头不可用，请打开图片文件或检查相机权限");
      }
    });
  $("bcapture").onclick = () => {
    const v = $("bvideo");
    if (!v.videoWidth) return;
    const img = canvas(v.videoWidth, v.videoHeight);
    img.getContext("2d").drawImage(v, 0, 0);
    stopCamera();
    doc?.destroy();
    doc = null;
    $("pages").hidden = true;
    original = img;
    $("bname").value = "拍摄图卡";
    restore();
  };
  dlg.onpaste = (e) => {
    const f = e.clipboardData.files[0];
    if (f) {
      e.preventDefault();
      guard(() => open(f));
    }
  };
  dlg.ondrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    $("viewport").classList.remove("drop");
    const f = e.dataTransfer.files[0];
    if (f) guard(() => open(f));
  };
  $("borig").onclick = restore;
  for (const id of ["brotate", "bflip"])
    $(id).onclick = () => {
      if (!source) return;
      const turn = id === "brotate",
        dst = canvas(
          turn ? source.height : source.width,
          turn ? source.width : source.height,
        ),
        g = dst.getContext("2d");
      g.translate(dst.width, 0);
      if (turn) g.rotate(Math.PI / 2);
      else g.scale(-1, 1);
      g.drawImage(source, 0, 0);
      reset(dst);
    };
  $("btrim").onclick = () => {
    if (!source) return;
    const { width: w, height: h } = source,
      a = source.getContext("2d").getImageData(0, 0, w, h).data;
    let l = w,
      t = h,
      r = 0,
      b = 0;
    for (let y = 0; y < h; y += 2)
      for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * 4;
        if (a[i + 3] > 50 && Math.min(a[i], a[i + 1], a[i + 2]) < 230) {
          l = Math.min(l, x);
          t = Math.min(t, y);
          r = Math.max(r, x + 2);
          b = Math.max(b, y + 2);
        }
      }
    if (r - l < 160 || b - t < 160) return state("没有找到足够大的内容区域");
    invalidate();
    p = [
      [l, t],
      [r, t],
      [r, b],
      [l, b],
    ];
    $("bmode").value = "rect";
    paint();
  };
  $("bzoom").oninput = paint;
  for (const k of ["bright", "contrast", "bedit"])
    $(k)[k === "bedit" ? "onclick" : "oninput"] = () => {
      invalidate();
      paint();
    };
  $("bmode").onchange = () => {
    if (!source) return;
    invalidate();
    const w = source.width,
      h = source.height,
      a = +$("bmode").value || w / h,
      W = Math.min(w, h * a),
      H = W / a,
      x = (w - W) / 2,
      y = (h - H) / 2;
    p = [
      [x, y],
      [x + W, y],
      [x + W, y + H],
      [x, y + H],
    ];
    paint();
  };
  function pos(e) {
    const b = c.getBoundingClientRect();
    return [
      clamp((e.clientX - b.left) / b.width, 0, 1) * source.width,
      clamp((e.clientY - b.top) / b.height, 0, 1) * source.height,
    ];
  }
  c.onpointerdown = (e) => {
    if (preview) return;
    const [x, y] = pos(e),
      quad = $("bmode").value === "quad";
    let i = p.findIndex(
      ([a, b]) =>
        Math.hypot(a - x, b - y) < (20 * source.width) / c.clientWidth,
    );
    if (
      i < 0 &&
      !quad &&
      (e.shiftKey || x < p[0][0] || x > p[2][0] || y < p[0][1] || y > p[2][1])
    ) {
      p = [
        [x, y],
        [x, y],
        [x, y],
        [x, y],
      ];
      i = 2;
    }
    drag = { x, y, i, quad, old: p };
    c.setPointerCapture(e.pointerId);
  };
  c.onpointerup = c.onpointercancel = () => (drag = null);
  c.onpointermove = (e) => {
    if (!drag) return;
    invalidate();
    let [x, y] = pos(e);
    const { i, old, quad } = drag;
    if (i < 0) {
      const offset = (k, v, size) =>
        clamp(
          v,
          -Math.min(...old.map((a) => a[k])),
          size - Math.max(...old.map((a) => a[k])),
        );
      const dx = offset(0, x - drag.x, source.width),
        dy = offset(1, y - drag.y, source.height);
      p = old.map(([a, b]) => [a + dx, b + dy]);
    } else if (quad) {
      p = old.map((a, j) => (j === i ? [x, y] : a));
    } else {
      const [a, b] = old[(i + 2) % 4],
        ratio = +$("bmode").value;
      if (ratio) {
        const w = Math.min(Math.abs(x - a), Math.abs(y - b) * ratio);
        x = a + Math.sign(x - a) * w;
        y = b + (Math.sign(y - b) * w) / ratio;
      }
      const l = Math.min(a, x),
        t = Math.min(b, y),
        r = Math.max(a, x),
        u = Math.max(b, y);
      p = [
        [l, t],
        [r, t],
        [r, u],
        [l, u],
      ];
    }
    paint();
  };
  $("bpreview").onclick = () => guard(finish);
  $("btest").onclick = () =>
    guard(async () => {
      if ($("btest").disabled) return;
      const img = finish(),
        id = generation;
      request = new AbortController();
      $("btest").disabled = true;
      try {
        const result = await compile(img, request.signal, (v) => {
          if (generation === id) state("特征提取 " + v + "%");
        });
        if (id !== generation) return;
        compiled = result;
        points = result.data.matchingData.flatMap((m) =>
          [...m.maximaPoints, ...m.minimaPoints].map((a) => [
            a.x / m.width,
            a.y / m.height,
          ]),
        );
        const zones = new Set(
          points.map(([x, y]) => Math.floor(4 * y) * 4 + Math.floor(4 * x)),
        );
        const half = [
          [0, 1],
          [0, -1],
          [1, 1],
          [1, -1],
        ].map(([k, s]) => points.filter((a) => (a[k] - 0.5) * s > 0).length);
        $("bmetrics").textContent =
          points.length +
          " 个多尺度特征 · 覆盖 " +
          zones.size +
          "/16 格。最少一侧半图含 " +
          Math.min(...half) +
          " 个特征。" +
          (points.length < 16
            ? "特征太少，不能使用。"
            : zones.size < 12
              ? "分布集中，建议扩大选区。"
              : "分布较广，仍需实机试扫。");
        $("bsim").hidden = points.length < 16;
        state("绿色标记为真实匹配特征");
        paint();
        if (!$("bsim").hidden) $("bsim").scrollIntoView({ block: "nearest" });
      } finally {
        $("btest").disabled = false;
      }
    });

  $("bsim").onclick = () =>
    guard(async () => {
      if (!compiled) return;
      const id = generation,
        signal = request.signal;
      $("bsim").disabled = $("btest").disabled = true;
      try {
        const report = await simulate(output, compiled, signal, (name) =>
          state("模拟试扫 · " + name),
        );
        if (id !== generation) return;
        $("breport").textContent = report;
        state("检查相似图…");
        const text = await similar(output, signal);
        if (id === generation) {
          $("breport").textContent += "。" + text;
          state("模拟结果仅供参考，印刷前请实机复核。");
          $("breport").scrollIntoView({ block: "nearest" });
        }
      } finally {
        $("bsim").disabled = $("btest").disabled = false;
      }
    });
  for (const id of ["bapply", "bstore"])
    $(id).onclick = () =>
      guard(async () => {
        const width = +$("bwidth").value;
        if (width < 10 || width > 3000)
          throw Error("请输入 10 至 3000 mm 的实宽");
        const out = finish(),
          gen = generation;
        const blob = await new Promise((r) => out.toBlob(r, "image/png"));
        if (!blob) throw Error("图片处理失败，请缩小选区");
        if (gen !== generation || !dlg.open) return;
        const name =
          ($("bname").value.trim() || "识别图") +
          (doc ? "-P" + $("pageNo").value : "") +
          ".png";
        submit(
          new File([blob], name, { type: "image/png" }),
          "image",
          id === "bapply",
          width,
          compiled,
        );
        dlg.close();
      });
  return (file) => guard(() => open(file));
}

// Run the same detector as the reader on controlled 480x640 projections.
// These measurements describe these frames, not a real-camera probability.
async function simulate(img, compiled, signal, progress) {
  const { Controller } = await import("./lib/mindar-image.prod.js");
  const detector = new Controller({ inputWidth: 480, inputHeight: 640 });
  const frame = canvas(480, 640),
    g = frame.getContext("2d"),
    result = [];
  try {
    detector.addImageTargetsFromBuffer(await compiled.blob.arrayBuffer());
    const ratio = img.height / img.width,
      w = Math.min(340, 440 / ratio),
      h = w * ratio;
    for (const [name, deg, cover] of [
      ["正面", 0, 0],
      ["斜看 35°", 35, 0],
      ["遮挡左侧 1/3", 0, 1 / 3],
      ["遮挡右侧 1/3", 0, -1 / 3],
    ]) {
      signal.throwIfAborted();
      progress(name);
      g.fillStyle = "#444";
      g.fillRect(0, 0, 480, 640);
      if (!deg) g.drawImage(img, 240 - w / 2, 320 - h / 2, w, h);
      else {
        const theta = (deg * Math.PI) / 180;
        for (let u = 0; u < 480; u++) {
          const dx = u - 240,
            x = dx / (Math.cos(theta) - (dx * Math.sin(theta)) / 773);
          if (Math.abs(x) > w / 2) continue;
          const H = h / (1 + (x * Math.sin(theta)) / 773);
          g.drawImage(
            img,
            (x / w + 0.5) * img.width,
            0,
            img.width / w,
            img.height,
            u,
            320 - H / 2,
            1,
            H,
          );
        }
      }
      if (cover)
        g.fillRect(
          cover > 0 ? 240 - w / 2 : 240 + w / 2 + w * cover,
          320 - h / 2,
          Math.abs(w * cover),
          h,
        );
      const hit = await detector.detect(frame);
      const matched = await detector.match(hit.featurePoints, 0);
      result.push(name + (matched.modelViewTransform ? " ✓" : " 未识别"));
    }
    return result.join(" · ");
  } finally {
    detector.dispose();
    detector.worker.terminate();
  }
}
function fingerprint(img) {
  const c = canvas(32, 32),
    g = c.getContext("2d");
  g.fillStyle = "white";
  g.fillRect(0, 0, 32, 32);
  g.drawImage(img, 0, 0, 32, 32);
  const a = g.getImageData(0, 0, 32, 32).data,
    values = [];
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) {
    const n = (a[i] + 2 * a[i + 1] + a[i + 2]) / 4;
    values.push(n);
    sum += n;
  }
  const diff = values.map((n) => n - sum / values.length),
    norm = Math.hypot(...diff) || 1;
  return diff.map((v) => v / norm);
}
async function similar(img, signal) {
  const rows = await (await fetch("./api/library", { signal })).json();
  const thumb = await createImageBitmap(img, {
    resizeWidth: 64,
    resizeHeight: 64,
  });
  const query = fingerprint(thumb),
    matches = [];
  thumb.close();
  let tested = 0;
  for (const a of rows.filter((a) => a.kind === "image").slice(0, 24)) {
    signal.throwIfAborted();
    try {
      const res = await fetch("./api/assets/" + a.id, { signal });
      if (!res.ok) continue;
      const bitmap = await createImageBitmap(await res.blob(), {
        resizeWidth: 64,
        resizeHeight: 64,
      });
      const data = fingerprint(bitmap);
      bitmap.close();
      tested++;
      if (data.reduce((n, v, i) => n + v * query[i], 0) > 0.9)
        matches.push(a.name);
    } catch {
      signal.throwIfAborted();
    }
  }
  return (
    "已比对 " +
    tested +
    " 张库内缩略图" +
    (matches.length
      ? "，构图相似：" + matches.slice(0, 3).join("、")
      : "，未发现高度相似图。")
  );
}
