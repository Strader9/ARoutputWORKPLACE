const $ = (id) => document.getElementById(id);
const size = (n) =>
  n < 1048576 ? Math.ceil(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB";
export async function checkImage(file) {
  const src = URL.createObjectURL(file),
    img = new Image();
  try {
    img.src = src;
    await img.decode();
  } catch {
    throw Error("图片无法解码，请检查格式");
  } finally {
    URL.revokeObjectURL(src);
  }
  if (
    img.width * img.height > 16000000 ||
    Math.min(img.width, img.height) < 160
  )
    throw Error(
      "图片短边至少 160 像素，总计不超过 1600 万像素。可用创建工具裁剪。",
    );
  if (file.type === "image/webp" || /\.webp$/i.test(file.name)) {
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    c.getContext("2d").drawImage(img, 0, 0);
    file = new File(
      [await new Promise((r) => c.toBlob(r))],
      file.name.replace(/\.webp$/i, "") + ".png",
      { type: "image/png" },
    );
  }
  return { file, img };
}
export async function compile(img, signal, progress) {
  const { Compiler } = await import("./lib/mindar-image.prod.js");
  signal.throwIfAborted();
  const c = new Compiler();
  let timer, stop;
  try {
    const [data] = await Promise.race([
      c.compileImageTargets([img], (p) => {
        if (!signal.aborted) progress(Math.floor(p));
      }),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Error("特征提取超时，请缩小图片后重试")),
          150000,
        );
        stop = () => reject(new DOMException("已取消", "AbortError"));
        signal.addEventListener("abort", stop, { once: true });
      }),
    ]);
    return { blob: new Blob([c.exportData()]), data };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}
async function transfer(kind, bytes, job) {
  const label = { mind: "上传特征", model: "上传模型", image: "上传图片" }[
      kind
    ],
    signal = job.signal;
  let compressed = false;
  if (kind !== "image" && bytes.size > 262144 && globalThis.CompressionStream) {
    job.update("压缩文件");
    try {
      const smaller = await new Response(
        bytes.stream().pipeThrough(new CompressionStream("gzip")),
      ).blob();
      if (smaller.size < bytes.size * 0.94) {
        bytes = smaller;
        compressed = true;
      }
    } catch {}
  }
  signal.throwIfAborted();
  job.update(label, 0);
  return new Promise((resolve, reject) => {
    const req = new XMLHttpRequest(),
      abort = () => req.abort();
    signal.addEventListener("abort", abort, { once: true });
    req.onloadend = () => signal.removeEventListener("abort", abort);
    req.open("POST", "./api/assets/" + kind);
    req.responseType = "json";
    req.timeout = 240000;
    req.setRequestHeader("X-Studio", "1");
    req.setRequestHeader("Content-Type", "application/octet-stream");
    if (compressed) req.setRequestHeader("Content-Encoding", "gzip");
    const start = performance.now();
    req.upload.onprogress = (e) => {
      if (!e.lengthComputable || signal.aborted) return;
      const seconds = (performance.now() - start) / 1000;
      job.update(
        label +
          " · " +
          size(e.loaded) +
          " / " +
          size(e.total) +
          (seconds > 0.5 ? " · " + size(e.loaded / seconds) + "/s" : ""),
        Math.floor((e.loaded / e.total) * 100),
      );
    };
    req.upload.onload = () =>
      job.update(
        "服务端校验" +
          (kind === "model" ? "模型" : kind === "image" ? "图片" : "特征"),
      );
    req.onerror =
      req.onabort =
      req.ontimeout =
        () => reject(Error("传输中断，请重试"));
    req.onload = () =>
      req.status === 200 && req.response?.id
        ? resolve(req.response)
        : reject(Error(req.response?.error || "上传失败 " + req.status));
    req.send(bytes);
  });
}
export function jobs({ api, apply, context, openCard }) {
  const entries = [],
    panel = $("jobPanel");
  let running = false,
    collapse;
  const show = () => {
    clearTimeout(collapse);
    panel.hidden = false;
  };
  $("jobsOpen").onclick = () => {
    clearTimeout(collapse);
    panel.hidden = !panel.hidden;
  };
  $("jobsClose").onclick = () => (panel.hidden = true);
  $("jobStatus").onclick = show;
  const pending = () => entries.some((j) => !j.done);
  function summary() {
    const n = entries.filter((j) => !j.done).length,
      errors = entries.filter((j) => j.failed).length;
    $("jobCount").textContent = n || errors || 0;
    $("jobStatus").textContent =
      entries.find((j) => j.active)?.text ||
      (errors ? errors + " 项待处理" : entries.length ? "查看素材任务" : "");
  }
  $("clearJobs").onclick = () => {
    for (const job of [...entries]) if (job.done && !job.failed) remove(job);
    summary();
  };
  function remove(j) {
    j.row.remove();
    entries.splice(entries.indexOf(j), 1);
    summary();
  }
  async function run(j) {
    let { file, kind, signal } = j;
    if (!file.size || file.size > 60 * 1024 * 1024)
      throw Error("请选择非空且不超过 60 MB 的文件");
    j.update("检查文件");
    let img;
    if (kind === "image") ({ img, file } = await checkImage(file));
    let known;
    if (globalThis.crypto?.subtle) {
      const digest = await crypto.subtle.digest(
        "SHA-256",
        await file.arrayBuffer(),
      );
      const id = Array.from(new Uint8Array(digest), (v) =>
        v.toString(16).padStart(2, "0"),
      ).join("");
      known = await api("./api/known/" + kind + "/" + id);
    }
    signal.throwIfAborted();
    let { asset, mind } = known || {};
    if (!asset) {
      if (kind === "image") {
        const compiled =
          j.compiled ||
          (await compile(img, signal, (p) => j.update("提取识别特征", p)));
        const count = compiled.data.matchingData.reduce(
          (n, a) => n + a.minimaPoints.length + a.maximaPoints.length,
          0,
        );
        if (count < 16) throw Error("有效特征太少，请扩大裁剪范围或换图");
        signal.throwIfAborted();
        asset = await transfer(kind, file, j);
        mind = await transfer("mind", compiled.blob, j);
      } else asset = await transfer(kind, file, j);
      signal.throwIfAborted();
      j.update("写入素材库");
      await api("./api/library/" + asset.id, {
        name: file.name.slice(0, 180),
        mind: mind?.id,
      });
    }
    signal.throwIfAborted();
    const prefix = known?.asset ? "复用素材 · " : "";
    const a = { ...asset, name: file.name, mind };
    j.asset = a;
    if (!j.attach) return prefix + "已存入素材库";
    j.update("已入库 · 准备预览");
    j.cancel.disabled = true;
    return prefix + (await apply(a, j.dest, j.width, file));
  }
  async function pump() {
    if (running) return;
    running = true;
    try {
      for (let j; (j = entries.find((x) => !x.done && !x.active));) {
        j.active = true;
        try {
          const result = await run(j);
          j.update(result, result.includes("失败") ? null : 100);
        } catch (err) {
          j.failed = !j.signal.aborted;
          j.update(j.failed ? err.message || "处理失败" : "已取消");
        }
        j.done = true;
        j.active = false;
        j.compiled = null;
        j.cancel.disabled = false;
        j.cancel.textContent = j.failed ? "重试" : "移除";
        j.row.classList.toggle("failed", !!j.failed);
        if (!j.failed) j.file = null;
        if (j.failed) show();
        summary();
      }
    } finally {
      running = false;
      if (!entries.some((j) => j.failed))
        collapse = setTimeout(() => {
          if (
            !panel.matches(":hover") &&
            !panel.matches(":focus-within") &&
            !pending()
          )
            panel.hidden = true;
        }, 4000);
    }
  }
  function enqueue(file, kind, attach = true, width, compiled) {
    const row = document.createElement("section");
    row.innerHTML =
      '<div class="row"><b></b><button>取消</button></div><progress max="100"></progress><small></small>';
    const cancel = row.querySelector("button"),
      bar = row.querySelector("progress"),
      label = row.querySelector("small");
    row.querySelector("b").textContent = file.name + " · " + size(file.size);
    const j = {
      file,
      kind,
      row,
      cancel,
      attach,
      width,
      compiled,
      dest: context(kind, attach),
      update(text, p) {
        j.text = text + (p == null ? "" : " " + p + "%");
        label.textContent = text + (p == null ? "" : " " + p + "%");
        if (p == null) bar.removeAttribute("value");
        else bar.value = p;
        summary();
      },
    };
    function start() {
      j.controller = new AbortController();
      j.signal = j.controller.signal;
      j.failed = j.done = false;
      cancel.textContent = "取消";
      row.classList.remove("failed");
      j.update("等待处理");
      pump();
    }
    cancel.onclick = () => {
      if (j.done) {
        if (j.failed) start();
        else remove(j);
      } else {
        j.controller.abort();
        if (!j.active) remove(j);
        else cancel.disabled = true;
      }
    };
    const discard = document.createElement("button");
    discard.textContent = "移除失败任务";
    discard.className = "discard";
    discard.onclick = () => remove(j);
    row.append(discard);
    entries.push(j);
    $("jobList").prepend(row);
    show();
    start();
  }
  function files(list, attach = true) {
    for (const f of list) {
      const kind = /\.(glb|html?)$/i.test(f.name) ? "model" : "image";
      if (/\.pdf$/i.test(f.name)) openCard(f);
      else enqueue(f, kind, attach && list.length === 1);
    }
  }
  for (const type of ["img", "glb"]) {
    $(type + "Pick").onclick = () => $(type + "File").click();
    $(type + "File").onchange = (e) => {
      files([...e.target.files]);
      e.target.value = "";
    };
  }
  document.addEventListener("dragover", (e) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault();
      $("viewport").classList.add("drop");
    }
  });
  document.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) $("viewport").classList.remove("drop");
  });
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    $("viewport").classList.remove("drop");
    if (document.querySelector("dialog[open]")) return;
    files([...e.dataTransfer.files]);
  });
  document.addEventListener("paste", (e) => {
    const f = [...e.clipboardData.files].find((f) =>
      f.type.startsWith("image/"),
    );
    if (f && !document.querySelector("dialog[open]")) {
      e.preventDefault();
      openCard(f);
    }
  });
  return { enqueue, files, pending };
}
