import { jobs } from "./studio.tasks.js";
import { cardEditor } from "./studio.card.js";
import { showWorks, publicationSummary } from "./studio.works.js";
import { precision } from "./studio.precision.js";
let transport,
  drawId = 0,
  pendingPlay = false;
const localFiles = new Map();
function remember(id, file) {
  if (!localFiles.has(id)) localFiles.set(id, URL.createObjectURL(file));
}
function prune() {
  for (const [id, href] of localFiles)
    if (id !== d.node.model && id !== d.target.image) {
      URL.revokeObjectURL(href);
      localFiles.delete(id);
    }
}
const $ = (id) => document.getElementById(id),
  url = (id) => localFiles.get(id) || "./api/assets/" + id,
  base = "./api/scenes";
let current,
  d,
  stage,
  dirty = false,
  saveError = "",
  snap,
  busy = false,
  timer;
async function api(path, data, method = "POST") {
  const res = await fetch(
    path,
    data === undefined
      ? {}
      : {
          method,
          headers: {
            "X-Studio": "1",
            "Content-Type":
              data instanceof Blob
                ? "application/octet-stream"
                : "application/json",
          },
          body: data instanceof Blob ? data : JSON.stringify(data),
        },
  );
  if (res.status === 401)
    throw Error("登录已过期，请在新标签页登录创作台后返回保存。");
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
function notice(s) {
  const o = document.querySelector("output");
  clearTimeout(timer);
  o.hidden = false;
  o.textContent = s;
  timer = setTimeout(() => (o.hidden = true), 4500);
}
function status() {
  const live = current.releases.find((v) => v.id === current.live);
  const state = !live
    ? "未发布"
    : dirty || !current.matchesLive
      ? "待更新"
      : "已同步";
  $("liveStatus").textContent = live
    ? "线上 v" +
      live.num +
      " · " +
      (state === "待更新" ? "草稿有修改，发布后生效" : "与草稿一致")
    : "仅草稿 · 读者不可见";
  $("liveStatus").classList.toggle("pending", state === "待更新");
  $("status").classList.toggle("saveError", !!saveError);
  $("rescue").hidden = !saveError;
  $("status").title = saveError;
  $("save").textContent = saveError ? "重试保存" : "保存草稿";
  const pageTitle =
    (dirty ? "● " : "") + (d.title.trim() || "未命名作品") + " · 纸境创作台";
  if (document.title !== pageTitle) document.title = pageTitle;
  $("status").textContent = dirty
    ? saveError
      ? "保存失败 · 可重试"
      : !d.title.trim()
        ? "请填写作品名称"
        : "有修改 · 等待保存"
    : "草稿 v" + current.rev + " 已保存 · " + state;
}
// Keep the form outside the inert editor. It can also open over the asset dialog.
function ask(title, action, message, field, extra) {
  const panel = document.createElement("dialog");
  panel.id = "decision";
  panel.setAttribute("aria-labelledby", "decisionTitle");
  panel.innerHTML = `<form method="dialog">
    <h2 id="decisionTitle"></h2><p style="font-size:14px"></p>
    <label hidden><span></span><input autocomplete="off" style="font-size:16px;padding:12px"></label>
    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:24px">
      <button type="button">取消</button><button class="accent" type="submit" value="ok"></button>
    </div></form>`;
  const input = panel.querySelector("input");
  const submit = panel.querySelector(".accent");
  panel.querySelector("h2").textContent = title;
  panel.querySelector("p").textContent = message;
  if (extra) panel.querySelector("p").after(extra);
  panel.querySelector("button").onclick = () => panel.close();
  submit.textContent = action;
  if (action === "移入回收站") submit.classList.add("danger");
  if (field) {
    panel.querySelector("label").hidden = false;
    panel.querySelector("span").textContent = field.label;
    input.value = field.value;
    input.maxLength = field.limit;
    input.placeholder = field.placeholder || "";
    input.oninput = () => {
      submit.disabled = !input.value.trim() || input.value.length > field.limit;
    };
    input.oninput();
  }
  return new Promise((resolve) => {
    panel.onclose = () => {
      panel.remove();
      resolve(
        panel.returnValue === "ok" ? (field ? input.value.trim() : true) : null,
      );
    };
    document.body.append(panel);
    panel.showModal();
    if (field) {
      input.focus();
      input.select();
    }
  });
}
function task(fn) {
  return async (e) => {
    if (busy || gesture) return;
    busy = true;
    const timerId = setTimeout(() => {
      if (!$("decision") && !$("status").textContent.includes("编译"))
        $("status").textContent = "处理中…";
    }, 350);
    document.querySelector(".workspace").inert = true;

    document.querySelector("header").inert = true;
    try {
      if (autosaving) await autosaving;
      await fn(e);
    } catch (err) {
      console.error(err);
      if ($("modal").open) $("modal").close();
      notice(err.message);
    } finally {
      clearTimeout(timerId);
      if (current) status();
      busy = false;
      document.querySelector(".workspace").inert = false;

      document.querySelector("header").inert = false;
    }
  };
}
function change(group) {
  stage?.exitInteraction();
  recordEdit(group);
  dirty = true;
  snap = null;
  status();
  stage?.update();
}
function numbers(id, fields, key) {
  for (const [k, name] of Object.entries(fields)) {
    const label = document.createElement("label"),
      el = document.createElement("input");
    label.textContent = name;
    el.type = "number";
    el.step = "any";
    const [lo, hi] =
      key === "target"
        ? [0, 2000]
        : k === "width"
          ? [1, 5000]
          : k.startsWith("r")
            ? [-360, 360]
            : [-3000, 3000];
    el.min = lo;
    el.max = hi;
    el.title = name + " · " + lo + " 至 " + hi;
    el.id = k;
    el.oninput = () => {
      if (!el.value || !el.validity.valid) {
        notice(name + " 范围为 " + lo + " 至 " + hi);
        return;
      }
      d[key][k] = +el.value;
      change();
    };
    el.onchange = () => (el.value = d[key][k]);

    if (key === "node") {
      const title = document.createElement("span");
      title.textContent = name;
      title.className = "scrub";
      title.title = "左右拖动调整 · 双击重置";
      label.replaceChildren(title);
      let origin;
      title.onpointerdown = (e) => {
        if (el.disabled) return;
        title.setPointerCapture(e.pointerId);
        dragging = true;
        origin = [e.clientX, d.node[k]];
        e.preventDefault();
      };
      title.onpointermove = (e) => {
        if (!title.hasPointerCapture(e.pointerId)) return;
        el.value = clamp(
          +(
            origin[1] +
            (e.clientX - origin[0]) * (e.shiftKey ? 0.1 : 1)
          ).toFixed(2),
          lo,
          hi,
        );
        el.dispatchEvent(new Event("input"));
      };
      title.onlostpointercapture = () => {
        dragging = false;
        finishEdit();
      };
      title.ondblclick = () => {
        if (!el.disabled) {
          el.value = k === "width" ? Math.round(d.target.width * 800) : 0;
          el.dispatchEvent(new Event("input"));
        }
      };
    }
    label.append(el);
    $(id).append(label);
  }
}
numbers(
  "margins",
  { left: "左", right: "右", top: "上", bottom: "下" },
  "target",
);
numbers("size", { width: "模型宽度" }, "node");
numbers("coords", { x: "X", y: "Y", z: "Z" }, "node");
numbers("angles", { rx: "绕 X", ry: "绕 Y", rz: "绕 Z" }, "node");
function coords() {
  $("sizeSlider").max = Math.max(
    500,
    d.node.width,
    Math.min(5000, d.target.width * 2000),
  );
  $("sizeSlider").value = d.node.width;
  for (const k of ["x", "y", "z", "rx", "ry", "rz", "width"])
    $(k).value = +d.node[k].toFixed(2);
  precisionBar.sync();
}
const precisionBar = precision({
  read: (key) => d.node[key],
  write(key, value, group) {
    if (!stage || dragging || busy || $(key).disabled || value === d.node[key])
      return;
    d.node[key] = value;
    coords();
    change(group);
  },
  adjust: (...args) => stage?.adjust(...args),
  guides: (inset) => stage?.guides(inset),
});
let gesture = null;
const transformKeys = ["x", "y", "z", "rx", "ry", "rz", "width"];
function startGesture() {
  if (gesture) return;
  finishEdit();
  gesture = Object.fromEntries(transformKeys.map((k) => [k, d.node[k]]));
  dragging = true;
}
function finishGesture(cancel = false) {
  if (!gesture) return;
  const initial = gesture;
  gesture = null;
  dragging = false;
  finishEdit();
  if (cancel) {
    Object.assign(d.node, initial);
    coords();
  } else if (transformKeys.some((k) => initial[k] !== d.node[k])) change();
}
window.addEventListener("blur", () => stage?.cancelDrag());
function policy() {
  $("fallback").textContent = {
    paper: "丢图时隐藏，重新识别后恢复。",
    optional: "图像或环境定位，失去参照时保留锚点。可切换至体感环视。",
    required: "锁定前隐藏模型，可切换到手动 3D。",
  }[d.policy];
  if (d.policy === "paper")
    for (const t of [...d.node.tracks, ...(d.node.effects || [])])
      if (t.trigger === "locked") t.trigger = "found";
  renderTracks();
}
function draw() {
  precisionBar.show("select", false);
  transport?.abort();
  transport = new AbortController();
  const signal = transport.signal;
  const ticket = ++drawId;
  pendingPlay = false;
  prune();
  stage?.destroy();
  stage = null;
  cancelPick();

  $("createCard").textContent = current.image ? "编辑识别图" : "＋ 创建识别图";
  $("cardState").textContent = current.image ? "已添加" : "待添加";
  $("htmlInteract").hidden = current.model?.format !== "html";
  lessonState(false);
  $("htmlInteract").disabled = true;
  $("target").hidden = !current.image;
  if (current.image) $("target").src = url(d.target.image);
  $("features").textContent = current.image
    ? current.image.width +
      " × " +
      current.image.height +
      " px · " +
      current.mind.points +
      " 个特征"
    : "上传图片或从素材库选取";
  $("mesh").textContent =
    current.model?.format === "html"
      ? current.model.solar
        ? "HTML · 三维太阳系 · 行星运动"
        : "HTML · 互动网页面板"
      : current.model
        ? current.model.nodes +
          " 个节点 · " +
          current.model.clips.length +
          " 段动画"
        : "支持 GLB 或单文件 HTML";
  if (current.model?.name)
    $("mesh").textContent = current.model.name + " · " + $("mesh").textContent;
  $("clip").replaceChildren(
    ...(current.model?.clips || []).map((x) => new Option(x, x)),
  );
  $("add").disabled = !current.model?.clips.length;
  $("clip").parentElement.hidden = $("add").disabled;
  $("clipTip").textContent = $("add").disabled
    ? "当前没有自带动画，请使用上方内置动效。"
    : "同一触发方式可同时播放多段。次数为 0 时持续循环。";
  $("title").value = d.title;
  $("policy").value = d.policy;

  policy();
  $("paperWidth").value = d.target.width * 1000;
  coords();
  for (const k of ["left", "right", "top", "bottom"]) $(k).value = d.target[k];
  $("empty").onclick = null;

  $("empty").hidden = !!(current.image || current.model);
  $("viewport").classList.toggle("blankScene", !$("empty").hidden);
  $("nextAsset").hidden = !!current.image === !!current.model;
  $("nextAsset").textContent = current.image ? "＋ 导入模型" : "＋ 创建识别图";
  $("nextAsset").onclick = () =>
    $(current.image ? "glbPick" : "createCard").click();
  $("animate").hidden = $("stopAll").hidden = !current.model;
  $("toggleCard").hidden = !current.image;
  $("toggleModel").hidden = !current.model;
  $("selection").textContent = current.model
    ? current.image
      ? "图卡与模型"
      : "模型预览 · 待添加图卡"
    : current.image
      ? "图卡预览 · 待添加模型"
      : "空白作品";
  refreshControls();
  if (!$("empty").hidden) {
    $("empty").innerHTML = `
      <b>开始创作</b><p>为作品添加识别图和展示内容，顺序不限</p>
      <div class="startOptions">
        <section>
          <h4>读者扫描什么？</h4><p>图片、PDF 或截图</p>
          <button class="accent" data-start="createCard">创建识别图</button>
          <button data-start="cardLibrary">从素材库选图</button>
        </section>
        <section>
          <h4>扫码后看到什么？</h4><p>GLB 模型或 HTML 课件</p>
          <button class="accent" data-start="glbPick">导入展示内容</button>
          <button data-start="modelLibrary">从素材库选择</button>
        </section>
      </div>`;
    for (const button of $("empty").querySelectorAll("[data-start]"))
      button.onclick = () => $(button.dataset.start).click();
    return true;
  }
  $("empty").hidden = false;
  $("empty").textContent = "正在加载预览…";
  const doc = d,
    ratio = current.image ? current.image.height / current.image.width : 1;
  async function display() {
    const { viewer } = await import("./studio.stage.js");
    if (ticket !== drawId) return;
    const next = await viewer(
      $("viewport"),
      doc,
      ratio,
      url,
      {
        change: () => {
          coords();
          if (gesture) stage?.update();
          else change();
        },
        begin: startGesture,
        end: () => finishGesture(),
        cancel: () => finishGesture(true),
        selection: (selected) => {
          const image = current.image;
          precisionBar.show(
            mode,
            selected,
            image
              ? 500 * d.target.width * Math.min(1, image.height / image.width)
              : 0,
          );
        },
        menu: contextMenu,
        onInteraction: lessonState,
      },
      () => ticket === drawId,
      signal,
    );
    if (ticket !== drawId) {
      next?.destroy();
      return;
    }
    stage = next;
    refreshControls();
    $("htmlInteract").disabled = !stage.syncHTML;
    stage.tool(mode, false);
    renderEffects();
    stage.update();
    $("empty").hidden = true;
    view(0);
    if (pendingPlay) stage.play();
    return true;
  }
  return display().catch((e) => {
    if (ticket === drawId) {
      console.error(e);
      $("empty").textContent = "预览加载失败，点击重试";
      $("empty").onclick = () => draw();
      return false;
    }
  });
}
function history() {
  $("history").replaceChildren();

  if (!current.live) $("history").textContent = "尚未发布";
  for (const v of current.releases) {
    const row = document.createElement("p");
    row.className = "row";
    row.textContent =
      "v" + v.num + " · " + new Date(v.created).toLocaleDateString();
    const b = document.createElement("button");
    b.textContent = current.live === v.id ? "生效中" : "回滚";
    b.disabled = current.live === v.id;
    b.onclick = task(async () => {
      if (
        await ask(
          "回滚发布版本",
          "确认回滚",
          "系统总码和全部所属组别码将切换到 v" + v.num + "。当前草稿会保留。",
        )
      ) {
        current = await api(base + "/" + current.id + "/rollback", {
          id: v.id,
          live: current.live,
        });
        history();
        notice("已切换发布版本");
      }
    });
    row.append(b);
    $("history").append(row);
  }
}
async function load(s, list) {
  sceneEpoch++;
  requests.clear();
  clearTimeout(saveTimer);
  current = s;
  saveError = "";
  const address = new URL(location.href);
  address.searchParams.set("work", s.id);
  window.history.replaceState(null, "", address);
  d = s.doc;
  d.node.effects ??= [];
  showMotion(false);
  d.node.tracks ??= d.node.clip
    ? [{ clip: d.node.clip, trigger: d.node.trigger, speed: 1, loops: 0 }]
    : [];
  syncLegacy();
  dirty = false;
  snap = null;
  if (list)
    $("scenes").replaceChildren(...list.map((a) => new Option(a.title, a.id)));
  if (![...$("scenes").options].some((o) => o.value === s.id))
    $("scenes").prepend(new Option(d.title, s.id));

  $("scenes").value = current.id;
  $("scenes").selectedOptions[0].textContent = d.title;
  document.querySelectorAll("aside").forEach((el) => (el.scrollTop = 0));
  history();
  status();
  resetEdits();
  mode = "select";
  $("gestureHint").textContent = "点击选中 · W 移动 · 滚轮缩放";
  resetHelpers();
  void draw();
}
async function save() {
  if (dirty) {
    const version = draftKey();
    let saved;
    $("status").textContent = "正在保存草稿…";
    try {
      saved = await api(
        base + "/" + current.id,
        { doc: d, rev: current.rev },
        "PUT",
      );
    } catch (e) {
      saveError = e.message;
      status();
      throw e;
    }
    saveError = "";
    dirty = draftKey() !== version;
    current.rev = saved.rev;
    current.matchesLive = saved.matchesLive;
    status();
    const option = [...$("scenes").options].find((o) => o.value === current.id);
    if (option) option.textContent = saved.doc.title;
  }
}
$("save").onclick = task(async () => {
  await save();
  notice("草稿已保存");
});
$("new").textContent = "＋ 新建作品";
async function switchTo(destination) {
  const next = await api(base + "/" + current.id + "/switch", {
    ...destination,
    doc: dirty ? d : undefined,
    rev: current.rev,
  });
  $("scenes").selectedOptions[0].textContent = d.title;
  await load(next);
}
$("new").onclick = task(async () => {
  const name = await ask(
    "新建空白作品",
    "创建作品",
    dirty
      ? "创建前会先保存当前草稿，已发布版本不变。"
      : "创建后可上传识别图和模型，也可以从素材库选取。",
    { label: "作品名称", value: "", limit: 48, placeholder: "输入作品名称" },
  );
  if (!name) return;
  await switchTo({ create: true, title: name });
  notice("已创建「" + name + "」");
});
const openWork = task((id) => switchTo({ next: id }));
$("scenes").onchange = () => {
  const id = $("scenes").value;
  $("scenes").value = current.id;
  return openWork(id);
};
const copyWork = task(async (id) => {
  if (queue.pending()) return notice("请等素材处理完成后再复制作品");
  const here = id === current.id;
  const source = here ? d : (await api(base + "/" + id)).doc;
  const title = await ask(
    "另存为副本",
    "创建副本",
    (dirty
      ? here
        ? "本次未保存的修改只写入副本。"
        : "会先保存当前草稿。"
      : "") + "复用识别图、模型和动画设置。副本未发布，不继承分组和版本记录。",
    {
      label: "副本名称",
      value: (source.title.trim() || "未命名作品").slice(0, 43) + " · 副本",
      limit: 48,
    },
  );
  if (!title) return;
  if (!here) await save();
  const created = await api(base, { ...source, title });
  await load(created);
  notice("已打开副本「" + title + "」");
});
$("rescue").onclick = $("duplicate").onclick = () => copyWork(current.id);
$("worksOpen").onclick = task(async () => {
  const data = await api("./api/works");
  if (data.works.some((w) => w.id === current.id)) {
    $("scenes").replaceChildren(
      ...data.works.map((w) => new Option(w.title, w.id)),
    );
    $("scenes").value = current.id;
  }
  showWorks(
    data,
    {
      id: current.id,
      dirty,
      title: d.title,
      model: d.node.model,
      format: current.model?.format,
      image: d.target.image,
      matchesLive: false,
    },
    openWork,
    copyWork,
    url,
  );
});
const topbar = document.querySelector("header");
function expandMenu(expanded) {
  topbar.classList.toggle("expanded", expanded);
  $("moreStudio").setAttribute("aria-expanded", String(expanded));
  $("moreStudio").textContent = expanded ? "收起" : "更多";
}
$("moreStudio").onclick = () =>
  expandMenu(!topbar.classList.contains("expanded"));
topbar.addEventListener("click", (e) => {
  if (e.target.closest("button") && !e.target.closest("#moreStudio"))
    expandMenu(false);
});
$("deleteScene").onclick = task(async () => {
  const title = d.title.trim();
  if (!title) return notice("请先填写作品名称");
  const warning = current.live
    ? "确认后将立即下架，组别码和系统总码都将无法再扫描这件作品。"
    : "删除后可从回收站恢复。";
  const last =
    $("scenes").options.length === 1
      ? "这是最后一件作品，删除后将打开一个空白作品。"
      : "";
  if (
    !(await ask(
      "删除「" + title + "」？",
      "移入回收站",
      warning + "草稿和历史版本会保留，共用素材不受影响。" + last,
    ))
  )
    return;
  const next = await api(base + "/" + current.id + "/trash", {
    rev: current.rev,
    live: current.live,
    doc: dirty ? d : undefined,
  });
  await load(next.scene, next.list);
  notice("「" + title + "」已移入回收站");
});
$("trash").onclick = task(async () => {
  const items = await api("./api/trash");
  dialog(
    "作品回收站",
    null,
    items.length ? "恢复时会保留历史版本和原有分组。" : "回收站为空。",
  );
  for (const item of items) {
    const row = document.createElement("div"),
      text = document.createElement("div"),
      title = document.createElement("strong"),
      details = document.createElement("small"),
      restore = document.createElement("button");
    row.className = "trashRow";
    title.textContent = item.title;
    details.textContent =
      new Date(item.deleted).toLocaleString() +
      " · " +
      (item.live ? "删除前已发布" : "草稿");
    text.append(title, details);
    restore.textContent = "恢复";
    restore.onclick = task(async () => {
      const groups = item.groups.length
        ? "恢复分组「" + item.groups.join("」「") + "」。"
        : "";
      const warning = item.live
        ? "恢复后原发布版本将重新上线。"
        : "恢复后仍为草稿。";
      if (
        !(await ask(
          "恢复「" + item.title + "」？",
          "恢复并打开",
          warning + groups + (dirty ? "将先保存当前草稿。" : ""),
        ))
      )
        return;
      await save();
      const next = await api("./api/trash/" + item.id + "/restore", {
        rev: item.rev,
      });
      $("modal").close();
      await load(next.scene, next.list);
      notice("已恢复「" + item.title + "」");
    });
    row.append(text, restore);
    $("body").append(row);
  }
});
$("title").oninput = () => {
  d.title = $("title").value;
  change();
};
$("policy").onchange = () => {
  if (
    $("policy").value === "paper" &&
    [...d.node.tracks, ...d.node.effects].some((t) => t.trigger === "locked")
  ) {
    $("policy").value = d.policy;
    return task(async () => {
      if (
        !(await ask(
          "切换为跟随纸张",
          "确认切换",
          "相关动画会从锁定触发改为识别触发，可撤销恢复。",
        ))
      )
        return;
      $("policy").value = d.policy = "paper";
      policy();
      syncLegacy();
      change();
    })();
  }
  d.policy = $("policy").value;
  policy();
  syncLegacy();
  change();
};
$("paperWidth").oninput = (e) => {
  const w = +e.target.value;
  if (w < 10 || w > 3000) {
    notice("识别图实宽范围为 10 至 3000 mm");
    return;
  }
  if (setWidth(w)) {
    coords();
    change();
  }
};
$("paperWidth").onchange = (e) =>
  (e.target.value = +(d.target.width * 1000).toFixed(4));
function view(i) {
  const buttons = [...document.querySelectorAll("[data-view]")];
  buttons.forEach((b, j) => b.classList.toggle("selected", i === j));
  stage?.view(...buttons[i].dataset.view.split(",").map(Number));
}
document
  .querySelectorAll("[data-view]")
  .forEach((b, i) => (b.onclick = () => view(i)));
$("plus").onclick = () => stage?.magnify(1.2);
$("minus").onclick = () => stage?.magnify(1 / 1.2);
$("reset").onclick = () => view(0);
$("animate").onclick = () =>
  d.node.model && (d.node.tracks.length || d.node.effects?.length)
    ? (renderTracks(), stage ? stage.play() : (pendingPlay = true))
    : (showMotion(true), notice("请先导入模型并添加动画"));

function dialog(title, link, msg) {
  $("modal").classList.remove("libraryWide", "modelWide");
  $("heading").textContent = title;
  const area = $("body");
  area.replaceChildren();
  if (link) {
    const img = new Image();
    img.src = "./api/qr?url=" + encodeURIComponent(link);
    const a = document.createElement("a");
    a.href = link;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = link;
    area.append(img, a);
    if (link.startsWith("http://127.0.0.1"))
      msg += " 当前为本机地址，请点击链接体验。手机扫码需要接入 HTTPS。";
  }
  const p = document.createElement("p");
  p.textContent = msg;
  area.append(p);
  if (link) {
    const b = document.createElement("a");
    b.href = "./api/qr?url=" + encodeURIComponent(link);
    b.download = "AR-all.png";
    b.textContent = link.startsWith("http://127.0.0.1")
      ? "下载本机测试码（手机不可用）"
      : "下载二维码";
    area.append(b, document.createElement("br"));
  }
  $("modal").showModal();
}

$("universal").onclick = () => {
  const link = new URL(
    location.pathname.endsWith("/studio/") ? "../scan" : "./scan",
    location.href,
  ).href;
  dialog(
    "系统总码",
    link,
    "识别全部已发布作品。仅需部分作品时，请使用作品分组中的组别码。",
  );
};
$("close").onclick = () => $("modal").close();
function complete() {
  if (queue.pending()) throw Error("请等素材处理完成后再预览或发布");
  const missing = [];
  if (!d.title.trim())
    missing.push([
      "填写作品名称",
      () => {
        if (workspace.classList.contains("focus")) $("full").click();
        if (narrow.matches) workspace.classList.add("leftClosed");
        workspace.classList.remove("rightClosed");
        showMotion(false);
        $("title").focus();
      },
    ]);
  if (!d.target.image)
    missing.push(["创建识别图", () => $("createCard").click()]);
  if (!d.node.model)
    missing.push(["导入模型或课件", () => $("glbPick").click()]);
  if (!missing.length) return true;
  dialog(
    "还差 " + missing.length + " 项",
    "",
    "补齐以下内容后，就可以预览和发布。",
  );
  for (const [label, go] of missing) {
    const b = document.createElement("button");
    b.textContent = label + " →";
    b.className = "missingAction";
    b.onclick = () => {
      $("modal").close();
      go();
    };
    $("body").append(b);
  }
  return false;
}
$("preview").onclick = task(async () => {
  if (!complete()) return;
  snap = await api(base + "/" + current.id + "/preview", {
    rev: current.rev,
    follow: true,
    doc: dirty ? d : undefined,
  });
  current.rev = snap.rev;
  current.matchesLive = snap.matchesLive;
  saveError = "";
  dirty = false;
  status();
  $("scenes").selectedOptions[0].textContent = d.title;
  dialog(
    "预览草稿 v" + current.rev,
    null,
    "仅供创作端登录后预览，30 分钟内保存草稿可同步。此链接不生成二维码。",
  );
  const a = document.createElement("a");
  a.textContent = "打开预览 ↗";
  a.target = "_blank";
  a.rel = "noopener";
  a.href = snap.url;
  $("body").append(a);
});
$("release").onclick = task(async () => {
  if (!complete()) return;
  const { area, expectedLive, expectedGroups } = publicationSummary(
    await api("./api/works"),
    current,
    d,
    dirty,
    url,
  );
  if (
    !(await ask(
      "发布「" + d.title + "」",
      "确认发布",
      "请核对识别图和扫码范围。发布后读者即可看到本次内容。",
      null,
      area,
    ))
  )
    return;
  current = await api(base + "/" + current.id + "/publish", {
    rev: current.rev,
    direct: true,
    expectedLive,
    expectedGroups,
    doc: dirty ? d : undefined,
  });
  dirty = false;
  saveError = "";
  $("scenes").selectedOptions[0].textContent = d.title;
  snap = null;
  history();
  status();
  dialog(
    "已发布 · v" + current.releases[0].num,
    null,
    "已加入系统总码。可在作品分组中管理组别码的识别范围。",
  );
  const b = document.createElement("button");
  b.textContent = "管理作品分组";
  b.onclick = () => {
    $("modal").close();
    $("groups").click();
  };
  $("body").append(b);
});
window.onbeforeunload = (e) => {
  if (dirty || gesture || queue.pending()) {
    e.preventDefault();
    e.returnValue = "";
  }
};
function syncLegacy() {
  const t = d.node.tracks[0];
  d.node.clip = t?.clip || "";
  d.node.trigger = t?.trigger || "found";
}
function initialLayout(asset) {
  if (d.node.model || !asset.layout) return;
  const [width, x, y, z] = asset.layout.map(
    (n) => +(n * d.target.width * 1000).toFixed(2),
  );
  Object.assign(d.node, { width, x, y, z });
}
function initClips(g) {
  d.node.effects = [];
  d.node.tracks = g.clips.length
    ? [{ clip: g.clips[0], speed: 1, trigger: "found", loops: 0 }]
    : [];
  syncLegacy();
}
function renderTracks() {
  renderEffects();
  const list = d.node.tracks;
  $("trackCount").textContent =
    list.length + " / " + (current.model?.clips.length || 0);
  $("tracks").replaceChildren();
  for (const t of list) {
    const el = document.createElement("section");
    el.innerHTML =
      '<div class="row"><b></b><button title="移除动画">×</button></div><div class="params"><label>触发<select><option value="found">识别</option><option value="locked">锁定</option><option value="tap">点击</option></select></label><label>倍速<input type="number" min=".1" max="4" step=".1"></label><label>次数<input type="number" min="0" max="99"></label></div><div class="row"><button>单轨重播</button><button>暂停</button><button>停止</button></div>';
    el.querySelector("b").textContent = t.clip;
    const [remove, replay, pause, stop] = el.querySelectorAll("button");
    const [speed, loops] = el.querySelectorAll("input"),
      event = el.querySelector("select");
    speed.value = t.speed;
    loops.value = t.loops;
    event.value = t.trigger;
    event.options[1].disabled = d.policy === "paper";
    const control = (op) => stage?.control(t.clip, op);
    remove.onclick = () => {
      control("stop");
      list.splice(list.indexOf(t), 1);
      syncLegacy();
      renderTracks();
      change();
    };
    replay.onclick = () => {
      control("restart");
      pause.textContent = "暂停";
    };
    stop.onclick = () => {
      control("stop");
      pause.textContent = "暂停";
    };
    pause.onclick = () => {
      pause.textContent = control("pause") ? "继续" : "暂停";
    };
    speed.onchange = () => {
      speed.value = t.speed = Math.max(0.1, Math.min(4, +speed.value));
      stage?.control(t.clip, "speed", t.speed);
      change();
    };
    loops.onchange = () => {
      loops.value = t.loops = Math.max(
        0,
        Math.min(99, Math.floor(+loops.value)),
      );
      replay.onclick();
      change();
    };
    event.onchange = () => {
      t.trigger = event.value;
      syncLegacy();
      change();
    };
    $("tracks").append(el);
  }
}
$("add").onclick = () => {
  const clip = $("clip").value;
  if (!clip || d.node.tracks.some((t) => t.clip === clip))
    return notice("此动画已添加");
  d.node.tracks.push({ clip, speed: 1, trigger: "found", loops: 0 });
  syncLegacy();
  renderTracks();
  change();
  stage?.play(null, clip);
};
async function library(filter = "") {
  const entries = await api("./api/library");
  dialog(
    "素材库",
    null,
    "可跨作品复用。移出素材库不会删除已发布作品中的资源。",
  );
  const area = $("body"),
    search = document.createElement("input");
  search.placeholder = "按名称筛选";

  $("modal").classList.add("libraryWide");
  const type = document.createElement("select"),
    upload = document.createElement("input"),
    add = document.createElement("button");
  type.add(new Option("全部类型", ""));
  type.add(new Option("识别图", "image"));
  type.add(new Option("所有模型", "model"));
  type.add(new Option("GLB", "glb"));
  type.add(new Option("HTML", "html"));
  type.value = filter;
  upload.type = "file";
  upload.multiple = true;
  upload.hidden = true;
  upload.accept = ".png,.jpg,.jpeg,.webp,.glb,.htm,.html";
  add.textContent = "批量入库";
  add.onclick = () => upload.click();
  upload.onchange = () => {
    queue.files([...upload.files], false);
    $("modal").close();
  };
  const tools = document.createElement("div");
  tools.className = "libraryTools";
  tools.append(search, type, add, upload);
  area.append(tools);
  const grid = document.createElement("div");
  grid.className = "assetGrid";
  area.append(grid);

  for (const a of entries) {
    const row = document.createElement("section");
    row.className = "asset";
    row.dataset.type = a.kind;
    row.dataset.format = a.format || "glb";
    row.innerHTML =
      '<div class="row"><strong></strong><div><b></b><p></p></div></div><div class="row"><button>使用</button><button>重命名</button><button>移出</button></div>';
    row.querySelector("b").textContent = a.name;
    row.querySelector("p").textContent =
      a.kind === "image"
        ? a.width + " × " + a.height + " · " + a.mind.points + " 特征"
        : (a.format === "html" ? "HTML" : "GLB") +
          " · " +
          a.clips.length +
          " 段动画";
    const icon = row.querySelector("strong");
    if (a.kind === "image") {
      const img = new Image();
      img.loading = "lazy";
      img.src = url(a.id);
      icon.append(img);
    } else icon.textContent = a.format === "html" ? "HTML" : "GLB";
    const [use, rename, hide] = row.querySelectorAll("button");

    use.onclick = task(async () => {
      $("modal").close();
      const { usage, bytes, ...entry } = a;
      const result = await applyAsset(entry, context(a.kind, true));
      notice(result);
    });
    const preview = document.createElement("button");
    preview.textContent = "预览";
    use.after(preview);
    preview.onclick = async () => {
      await new Promise((resolve) => {
        $("modal").addEventListener("close", resolve, { once: true });
        $("modal").close();
      });
      if (a.kind === "image") return editAsset(a);
      await previewModel(a);
    };
    const update = async (name, hide = false) => {
      await api("./api/library/" + a.id, { name, mind: a.mind?.id, hide });
      if (hide) row.remove();
      else {
        a.name = name;
        row.querySelector("b").textContent = name;
      }
    };
    rename.onclick = task(async () => {
      const name = await ask(
        "重命名素材",
        "保存名称",
        "仅修改素材库中的显示名称。",
        { label: "素材名称", value: a.name, limit: 180 },
      );
      if (name) await update(name);
    });
    hide.onclick = task(async () => {
      if (
        await ask(
          "移出素材库",
          "移出",
          "移出「" + a.name + "」后，已引用它的作品仍可使用。",
        )
      )
        await update(a.name, true);
    });

    const refs = document.createElement("details"),
      summary = document.createElement("summary");
    summary.textContent =
      (a.bytes / 1048576).toFixed(2) + " MB · " + a.usage.length + " 条引用";
    refs.append(summary);
    for (const use of a.usage) {
      const line = document.createElement("p");
      line.textContent =
        use.title +
        " · " +
        use.state +
        (a.kind === "image" ? " · " + +use.width.toFixed(2) + " mm" : "");
      refs.append(line);
    }
    row.append(refs);
    if (a.kind === "image") {
      const link = document.createElement("a");
      link.href = url(a.id);
      link.download = a.name.replace(/\.(png|jpe?g)$/i, "") + "." + a.type;
      link.textContent = "下载原图";
      refs.append(link);
    }
    grid.append(row);
  }
  const empty = document.createElement("p");
  empty.textContent = "没有匹配的素材";
  area.append(empty);
  type.onchange = search.oninput = () => {
    for (const r of grid.children)
      r.hidden =
        !!(
          type.value &&
          type.value !== r.dataset.type &&
          !(r.dataset.type === "model" && r.dataset.format === type.value)
        ) ||
        !r
          .querySelector("b")
          .textContent.toLowerCase()
          .includes(search.value.trim().toLowerCase());
    empty.hidden = !!grid.querySelector("section:not([hidden])");
  };
  search.oninput();
}
$("library").onclick = task(() => library());
$("cardLibrary").onclick = task(() => library("image"));
$("modelLibrary").onclick = task(() => library("model"));

if (location.pathname.endsWith("/studio/")) {
  $("signout").hidden = false;
  $("signout").onsubmit = async (e) => {
    if (!dirty && !queue.pending()) return;
    e.preventDefault();
    if (
      await ask(
        "退出创作台",
        "放弃修改并退出",
        "当前草稿有未保存的修改。取消后可以先保存草稿。",
      )
    ) {
      dirty = false;
      $("signout").submit();
    }
  };
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
}

const presets = {
  spin: ["自转", "绕指定轴旋转，负角度反转。", 360, "y", 6],
  float: ["悬浮", "沿轴来回漂浮，幅度按模型宽度计算。", 6, "y", 3],
  pulse: ["呼吸", "从原尺寸放大，再平滑恢复。", 10, "y", 2],
  swing: ["摇摆", "绕中心左右摆动，角度表示单侧幅度。", 18, "z", 2],
  move: ["移动", "从原位移出再返回，负数表示反向。", 25, "x", 3],
  orbit: ["环绕", "围绕原位转圈。选 Z 轴时在图面内转动。", 25, "z", 5],
  path: ["路径", "从中心出发，按画出的路线往返。", 40, "z", 5],
  pop: ["弹出", "由小变大，轻微回弹后停在原尺寸。", 100, "y", 1],
  fade: ["淡入", "从透明渐变到原本的透明度。", 100, "y", 1.2],
  explode: [
    "拆解",
    "按网格中心向外分开，再回到原位。复杂模型可能降低帧率。",
    20,
    "y",
    4,
  ],
};
let preset = "spin",
  picking = false,
  expanded = "";
function cancelPick() {
  stage?.pick(null);
  picking = false;
  $("pick").textContent = "点选部件";
  $("viewport").classList.remove("picking");
}
function showMotion(on) {
  cancelPick();
  $("scenePanel").hidden = on;
  $("motionPanel").hidden = !on;
  $("sceneTab").setAttribute("aria-pressed", String(!on));
  $("motionTab").setAttribute("aria-pressed", String(on));
  $("motionPanel").parentElement.scrollTop = 0;
}
$("motionTab").onclick = $("openMotion").onclick = () => showMotion(true);
$("sceneTab").onclick = () => showMotion(false);
$("stopAll").onclick = () => {
  stage?.stop();
  pendingPlay = false;
  renderTracks();
};
function setPreset(kind) {
  cancelPick();
  preset = kind;
  for (const btn of $("presets").children)
    btn.setAttribute("aria-pressed", String(btn.dataset.kind === kind));
  $("presetTip").textContent = presets[kind][1];
  const split = kind === "explode",
    n = stage?.parts.length || 0;
  $("part").disabled = !n || split;
  if (split) $("part").value = "0";
  $("pick").disabled = !n || split;
  $("addFx").disabled = !stage || (split && n < 2);
  $("addFx").textContent = "＋ 添加" + presets[kind][0];
  $("fxHint").textContent = !stage
    ? "请先添加识别图和 GLB 或 HTML，等待模型显示。"
    : split && n < 2
      ? "拆解需要至少两个可独立移动的网格。"
      : "每次添加自动试播。次数填 0 持续循环，延迟从触发时开始计算。";
}
for (const [kind, [name]] of Object.entries(presets)) {
  const b = document.createElement("button");
  b.textContent = name;
  b.dataset.kind = kind;
  b.onclick = () => setPreset(kind);
  $("presets").append(b);
}
$("pick").onclick = () => {
  if (picking) return cancelPick();
  picking = true;
  $("pick").textContent = "取消点选";
  $("viewport").classList.add("picking");
  notice("点击画布中的模型部件");
  stage.pick((id) => {
    if (!id) return notice("未选中可独立移动的部件，请再点一次");
    $("part").value = String(id);
    cancelPick();
    notice("已选中 " + stage.parts[id - 1].name);
  });
};
$("addFx").onclick = () => {
  const list = d.node.effects;
  if (list.length >= 32) return notice("最多支持 32 条内置动效");
  const [, , amount, axis, duration] = presets[preset];
  const e = {
    id: "fx_" + crypto.getRandomValues(new Uint32Array(2)).join("_"),
    kind: preset,
    target: +$("part").value,
    axis,
    duration,
    amount,
    delay: 0,
    loops: ["pop", "fade"].includes(preset) ? 1 : 0,
    trigger: "found",
  };
  if (preset === "path")
    e.points = [
      [0, 0],
      [0.45, 0.65],
      [0.85, 0],
    ];
  list.unshift(e);
  expanded = e.id;
  renderEffects();
  change();
  stage.effect(e.id, "restart");
  $("effects").firstChild.scrollIntoView({ block: "nearest" });
};
function drawPath(container, e, commit) {
  container.innerHTML =
    '<canvas width="500" height="500" aria-label="绘制运动路径"></canvas><div class="row"><small>中心为起点，拖动画线或点击加点</small><button>撤销</button></div>';
  const c = container.firstChild,
    ctx = c.getContext("2d");
  function paint() {
    ctx.clearRect(0, 0, 500, 500);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#cee2da";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(250, 0);
    ctx.lineTo(250, 500);
    ctx.moveTo(0, 250);
    ctx.lineTo(500, 250);
    ctx.stroke();
    ctx.strokeStyle = "#057860";
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (const [x, y] of e.points) ctx.lineTo(250 + 240 * x, 250 - 240 * y);
    ctx.stroke();
    for (const [x, y] of [e.points[0], e.points.at(-1)]) {
      ctx.fillStyle = x === 0 && y === 0 ? "#08745f" : "#d77836";
      ctx.beginPath();
      ctx.arc(250 + x * 240, 250 - y * 240, 9, 0, 7);
      ctx.fill();
    }
  }
  let start = null,
    dragged = false;
  function point(ev) {
    const r = c.getBoundingClientRect();
    return [
      (((ev.clientX - r.left) * 500) / r.width - 250) / 240,
      (250 - ((ev.clientY - r.top) * 500) / r.height) / 240,
    ].map((n) => Math.max(-1, Math.min(1, +n.toFixed(3))));
  }
  let before;
  c.onpointercancel = () => {
    if (start) {
      e.points = before;
      start = null;
      paint();
    }
  };
  c.onpointerdown = (ev) => {
    if (!ev.isPrimary) return;
    before = e.points;
    c.setPointerCapture(ev.pointerId);
    start = point(ev);
    dragged = false;
  };
  c.onpointermove = (ev) => {
    if (!start || !ev.isPrimary) return;
    const p = point(ev),
      a = dragged ? e.points.at(-1) : start;
    if (Math.hypot(p[0] - a[0], p[1] - a[1]) < 0.065) return;
    if (!dragged) {
      e.points = [[0, 0], start];
      dragged = true;
    }
    if (e.points.length < 48) e.points.push(p);
    else e.points[47] = p;
    paint();
  };
  c.onpointerup = () => {
    if (!start) return;
    if (!dragged && e.points.length < 48) e.points.push(start);
    start = null;
    paint();
    commit();
  };
  container.querySelector("button").onclick = () => {
    if (e.points.length > 2) {
      e.points.pop();
      paint();
      commit();
    }
  };
  paint();
}
function renderEffects() {
  const list = d.node.effects || [],
    parts = stage?.parts || [];
  const name = (id) => (id ? parts[id - 1]?.name || "部件 " + id : "整个模型");
  const prev = $("part").value;
  if ($("part").source !== parts) {
    $("part").source = parts;
    $("part").replaceChildren(
      new Option("整个模型", "0"),
      ...parts.map((p) => new Option(p.name, p.id)),
    );
    $("part").value = prev && parts[+prev - 1] ? prev : "0";
  }
  setPreset(preset);
  $("totalFx").textContent = list.length + d.node.tracks.length || "";
  $("effects").replaceChildren();
  for (const e of list) {
    const row = document.createElement("details");
    row.open = e.id === expanded;
    row.innerHTML =
      '<summary><b></b><span></span></summary><div class="params"><label>触发<select><option value="found">识别</option><option value="locked">锁定</option><option value="tap">点击</option></select></label></div><div class="params extra"></div><div class="path"></div><div class="row"><button>重播</button><button>暂停</button><button>停止</button><button class="remove">移除</button></div>';
    const [replay, pause, stop, remove] = row.querySelectorAll("button");
    const event = row.querySelector("select");
    event.value = e.trigger;
    event.options[1].disabled = d.policy === "paper";
    row.ontoggle = () => {
      if (row.open) expanded = e.id;
    };
    function label() {
      row.querySelector("b").textContent =
        presets[e.kind][0] + " · " + name(e.target);
      row.querySelector("span").textContent =
        event.selectedOptions[0].text +
        "后 " +
        e.delay +
        " 秒开始　" +
        e.duration +
        " 秒 / 次　" +
        (e.loops ? e.loops + " 次" : "循环");
    }
    label();
    replay.onclick = () => {
      stage?.effect(e.id, "restart");
      pause.textContent = "暂停";
    };
    pause.onclick = () => {
      pause.textContent = stage?.effect(e.id, "pause") ? "继续" : "暂停";
    };
    stop.onclick = () => {
      stage?.effect(e.id, "stop");
      pause.textContent = "暂停";
    };
    remove.onclick = () => {
      stop.onclick();
      list.splice(list.indexOf(e), 1);
      change();
      renderEffects();
    };
    const commit = () => {
      change();
      label();
      replay.onclick();
    };
    event.onchange = () => {
      e.trigger = event.value;
      commit();
    };
    if (parts.length && e.kind !== "explode") {
      const target = document.createElement("label");
      target.textContent = "作用对象";
      const select = document.createElement("select");
      select.add(new Option(name(e.target), e.target));
      const populate = () => {
        if (select.length > 1) return;
        select.replaceChildren(
          new Option("整个模型", 0),
          ...parts.map((p) => new Option(p.name, p.id)),
        );
        select.value = String(e.target);
      };
      select.onfocus = select.onpointerdown = populate;
      select.onchange = () => {
        e.target = Number(select.value);
        commit();
      };
      target.append(select);
      row.querySelector(".params").before(target);
    }
    function numeric(parent, key, text, min, max, step) {
      const l = document.createElement("label"),
        x = document.createElement("input");
      l.textContent = text;
      Object.assign(x, { type: "number", min, max, step, value: e[key] });
      x.dataset.key = key;
      x.onchange = () => {
        if (!x.value) {
          x.value = e[key];
          return;
        }
        x.value = e[key] = Math.min(
          max,
          Math.max(min, step === 1 ? Math.round(+x.value) : +x.value),
        );
        commit();
      };
      l.append(x);
      row.querySelector(parent).append(l);
    }
    numeric(".params", "duration", "时长 / 秒", 0.2, 120, 0.1);
    numeric(".params", "delay", "延迟 / 秒", 0, 120, 0.1);
    const deg = ["spin", "swing"].includes(e.kind);
    if (deg || ["move", "orbit", "float"].includes(e.kind)) {
      const l = document.createElement("label"),
        x = document.createElement("select");
      l.textContent = "方向轴";
      for (const a of ["x", "y", "z"])
        x.add(new Option(a.toUpperCase() + " 轴", a));
      x.value = e.axis;
      x.onchange = () => {
        e.axis = x.value;
        commit();
      };
      l.append(x);
      row.querySelector(".extra").append(l);
    }
    if (e.kind !== "fade")
      numeric(
        ".extra",
        "amount",
        deg ? "角度 °" : e.kind === "pop" ? "回弹 %" : "幅度 %",
        deg ? -1440 : ["move", "float"].includes(e.kind) ? -200 : 0,
        deg ? 1440 : 200,
        1,
      );
    numeric(".extra", "loops", "次数", 0, 99, 1);
    if (e.kind === "path") drawPath(row.querySelector(".path"), e, commit);
    $("effects").append(row);
  }
}

// Group edits are independent of the open scene and its unsaved draft.
{
  const panel = $("groupPanel"),
    name = $("groupName"),
    search = $("groupSearch"),
    save = $("groupSave");
  let rows = [],
    works = [],
    active = null,
    picked = new Set(),
    saving = false;
  function message(text, error = false) {
    $("groupMsg").textContent = text;
    $("groupMsg").classList.toggle("error", error);
  }
  function changed() {
    if (!active) return !!name.value.trim() || picked.size > 0;
    return (
      name.value.trim() !== active.name ||
      picked.size !== active.members.length ||
      active.members.some((k) => !picked.has(k))
    );
  }
  function summary() {
    const count = works.filter((w) => picked.has(w.id) && w.published).length;
    $("groupCount").textContent = "已选 " + picked.size + " · 已发布 " + count;
    save.disabled = saving || !name.value.trim() || !changed();
    $("groupDiscard").hidden = !changed();
    message(
      changed()
        ? "尚未保存。二维码仅对应已保存内容。"
        : active && !count
          ? "本组暂无已发布作品，可以先下载二维码。"
          : "",
    );
  }
  function renderMembers() {
    const area = $("groupWorks");
    area.replaceChildren();
    const needle = search.value.trim().toLowerCase();
    for (const w of works) {
      if (!(w.title + " " + (w.published || "")).toLowerCase().includes(needle))
        continue;
      const line = document.createElement("label"),
        box = document.createElement("input"),
        title = document.createElement("span"),
        state = document.createElement("small");
      box.type = "checkbox";
      box.value = w.id;
      box.checked = picked.has(w.id);
      box.onchange = () => {
        if (box.checked) picked.add(w.id);
        else picked.delete(w.id);
        summary();
      };
      title.textContent =
        w.title +
        (w.published && w.published !== w.title
          ? "（线上：" + w.published + "）"
          : "");
      state.textContent = w.published ? "已发布" : "未发布";
      if (!w.published) state.className = "draft";
      line.append(box, title, state);
      area.append(line);
    }
    if (!area.children.length) area.textContent = "未找到作品";
  }
  function guard(fn) {
    if (saving) return;
    if (changed()) return message("请先保存分组，或点击「放弃修改」。", true);
    fn();
  }
  function show(g) {
    active = g;
    name.value = g?.name || "";
    search.value = "";
    picked = new Set(g?.members);
    const list = $("groupList");
    list.replaceChildren();
    for (const row of rows) {
      const button = document.createElement("button"),
        count = document.createElement("small");
      button.textContent = row.name;
      count.textContent = row.members.length + " 件作品";
      button.append(count);
      button.classList.toggle("selected", row === active);
      button.onclick = () => guard(() => show(row));
      list.append(button);
    }
    renderMembers();
    $("groupEmpty").hidden = !!g;
    $("groupLinks").hidden = !g;
    if (g) {
      $("groupOpen").href = g.url;
      $("groupDownload").href = $("groupImage").src =
        "./api/qr?url=" + encodeURIComponent(g.url);
      $("groupDownload").download = "AR-" + g.name + ".png";
    } else name.focus();
    save.textContent = g ? "保存分组" : "创建分组";
    summary();
  }
  $("groups").onclick = task(async () => {
    const result = await api("./api/groups");
    rows = result.groups;
    works = result.works;
    panel.showModal();
    show(rows[0] || null);
  });
  $("groupNew").onclick = () => guard(() => show(null));
  $("groupClose").onclick = () => guard(() => panel.close());
  panel.oncancel = (e) => {
    e.preventDefault();
    guard(() => panel.close());
  };
  $("groupDiscard").onclick = () => {
    if (!saving) show(active);
  };
  name.oninput = summary;
  search.oninput = renderMembers;
  save.onclick = async () => {
    if (saving || save.disabled) return;
    saving = true;
    save.disabled = true;
    panel.setAttribute("aria-busy", "true");
    panel.querySelector(".groupLayout").inert = true;
    message("正在保存…");
    try {
      const result = await api(
        "./api/groups" + (active ? "/" + active.id : ""),
        { name: name.value.trim(), members: [...picked], rev: active?.rev },
      );
      rows = [result, ...rows.filter((row) => row.id !== result.id)];
      show(result);
      message(
        "分组已保存 · " +
          (result.rev === 1 ? "二维码已生成" : "二维码保持不变"),
      );
    } catch (e) {
      message(e.message, true);
    } finally {
      saving = false;
      panel.setAttribute("aria-busy", "false");
      panel.querySelector(".groupLayout").inert = false;
      save.disabled = !name.value.trim() || !changed();
    }
  };
}

let sceneEpoch = 0,
  mode = "select",
  dragging = false,
  saveTimer,
  autosaving,
  prior,
  editKey = "",
  priorTime = 0;
const requests = new Map(),
  past = [],
  future = [];
const draftKey = () => JSON.stringify(d);
function capture() {
  return JSON.stringify({
    doc: d,
    image: current.image,
    model: current.model,
    mind: current.mind,
  });
}
function refreshControls() {
  $("undo").disabled = !past.length;
  $("redo").disabled = !future.length;
  document.querySelectorAll("[data-mode]").forEach((b) => {
    b.classList.toggle(
      "selected",
      b.dataset.mode === mode && $("exitLesson").hidden,
    );
    b.disabled = !current.model;
  });
  const disabled =
    !current.model || $("lockModel").getAttribute("aria-pressed") === "true";
  for (const el of document.querySelectorAll(
    ".quick button,#coords input,#angles input,#size input,#sizeSlider",
  ))
    el.disabled = disabled;
  for (const id of [
    "modelSelect",
    "hideModel",
    "toggleModel",
    "lockModel",
    "focusModel",
    "snapTool",
  ])
    $(id).disabled = !current.model;
  for (const id of ["cardSelect", "hideCard", "toggleCard"])
    $(id).disabled = !current.image;
  $("fitModel").disabled = disabled || !current.image;
  $("openAlign").disabled = disabled || !current.image || !stage;
}
function resetEdits() {
  past.length = future.length = 0;
  prior = capture();
  editKey = "";
  dragging = false;
}
function finishEdit() {
  editKey = "";
  priorTime = 0;
}
function schedule() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (!dirty) return;
    if (
      busy ||
      autosaving ||
      dragging ||
      document.querySelector("dialog[open]") ||
      !d.title.trim()
    ) {
      schedule();
      return;
    }
    const id = sceneEpoch;
    try {
      autosaving = save();
      await autosaving;
      if (id === sceneEpoch && !dirty)
        $("status").textContent = $("status").textContent.replace(
          "已保存",
          "已自动保存",
        );
    } catch (e) {
      notice("未能自动保存 · " + e.message);
    } finally {
      autosaving = null;
    }
  }, 2500);
}
function recordEdit(group) {
  const next = capture();
  if (prior === next) return;
  const a = document.activeElement,
    key = group || (dragging ? "drag" : a?.matches("input") ? a.id || a : "");
  const t = performance.now();
  if (!key || key !== editKey || (!dragging && t - priorTime > 750)) {
    if (prior) past.push(prior);
    if (past.length > 80) past.shift();
  }
  prior = next;
  future.length = 0;
  editKey = key;
  priorTime = t;
  refreshControls();
  schedule();
}
function restore(src, dst) {
  if (!src.length || busy || dragging) return;
  finishEdit();
  requests.clear();
  dst.push(prior);
  prior = src.pop();
  const snap = JSON.parse(prior);
  const motion = !$("motionPanel").hidden;
  const rebuild =
    snap.doc.target.image !== d.target.image ||
    snap.doc.node.model !== d.node.model;
  if (rebuild) {
    d = snap.doc;
    Object.assign(current, snap);
    resetHelpers();
    void draw();
  } else {
    Object.assign(d, snap.doc);
    coords();
    $("title").value = d.title;
    $("policy").value = d.policy;
    $("paperWidth").value = d.target.width * 1000;
    for (const k of ["left", "right", "top", "bottom"])
      $(k).value = d.target[k];
    policy();
    stage?.stop();
    stage?.update();
  }
  if (motion) showMotion(true);
  dirty = true;
  status();
  refreshControls();
  schedule();
}
$("undo").onclick = () => restore(past, future);
$("redo").onclick = () => restore(future, past);
function setWidth(w) {
  if ($("keepScale").checked && current.model) {
    const next = {};
    for (const k of ["width", "x", "y", "z"]) {
      next[k] = +((d.node[k] * w) / (d.target.width * 1000)).toFixed(5);
      if (
        k === "width" ? next[k] < 1 || next[k] > 5000 : Math.abs(next[k]) > 3000
      ) {
        notice("等比调整将超出模型范围，请先减小模型或取消等比调整");
        return false;
      }
    }
    Object.assign(d.node, next);
  }
  d.target.width = w / 1000;
  return true;
}
function context(kind, attach) {
  const ticket = Symbol();
  if (attach) requests.set(kind, ticket);
  return { epoch: sceneEpoch, kind, ticket };
}
async function applyAsset(a, dest, width, file) {
  const live = () =>
    sceneEpoch === dest.epoch && requests.get(dest.kind) === dest.ticket;
  if (
    !live() ||
    document.querySelector("dialog[open]") ||
    (busy && file) ||
    dragging
  )
    return "已入库 · 请从素材库选用";
  const image = a.kind === "image",
    same = image ? a.id === d.target.image : a.id === d.node.model;
  if (same && (!width || width === d.target.width * 1000))
    return "当前已使用此素材";
  if (!image && current.model) {
    if (
      !(await ask(
        "替换模型",
        "替换并保留兼容动画",
        "保留位置、大小、整体动效和同名动画。部件动效与不匹配的轨道会移除，可撤销恢复。",
      ))
    )
      return "已入库 · 未替换";
  }
  if (!live()) return "已入库 · 未应用";
  if (width && !setWidth(width)) return "已入库 · 请检查实宽";
  if (file) remember(a.id, file);
  if (image) {
    current.image = a;
    current.mind = a.mind;
    Object.assign(d.target, { image: a.id, mind: a.mind.id });
    setHidden("Card", false);
  } else {
    const old = current.model;
    initialLayout(a);
    current.model = a;
    d.node.model = a.id;
    if (old) {
      d.node.effects = d.node.effects.filter(
        (e) => !e.target && e.kind !== "explode",
      );
      d.node.tracks = d.node.tracks.filter((t) => a.clips.includes(t.clip));
      if (!d.node.tracks.length && a.clips.length)
        d.node.tracks.push({
          clip: a.clips[0],
          speed: 1,
          loops: 0,
          trigger: "found",
        });
      syncLegacy();
    } else initClips(a);
    resetHelpers();
  }
  finishEdit();
  const rendering = draw();
  change();
  const ok = await rendering;
  return ok === false
    ? "已入库 · 预览失败，可在画布重试"
    : ok
      ? "已应用 · 预览就绪"
      : "已入库 · 预览已切换";
}
const queue = jobs({
  api,
  context,
  apply: applyAsset,
  openCard: (file) => openCard(file),
});
const openCard = cardEditor({
  submit: queue.enqueue,
  width: () => +(d.target.width * 1000).toFixed(3),
  library: () => $("cardLibrary").click(),
});
async function editAsset(a) {
  const epoch = sceneEpoch;
  try {
    const r = await fetch(url(a.id));
    if (!r.ok) throw Error("原图读取失败");
    const blob = await r.blob();
    if (epoch === sceneEpoch)
      openCard(
        new File([blob], a.name || "识别图." + a.type, { type: blob.type }),
      );
  } catch (e) {
    notice(e.message);
  }
}
async function previewModel({ usage, bytes, ...a }) {
  dialog(
    a.name,
    null,
    a.format === "html"
      ? "可直接操作课件。"
      : "拖动旋转观察，滚轮缩放，双击聚焦。",
  );
  $("modal").classList.add("modelWide");
  const container = document.createElement("div");
  container.className = "previewModel";
  $("body").append(container);
  const b = document.createElement("button");
  b.textContent = "用于当前作品";
  $("body").append(b);
  const copy = structuredClone(d);
  copy.target.image = null;
  copy.node.width = copy.target.width * 1000;
  copy.node.model = a.id;
  Object.assign(copy.node, {
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    effects: [],
    tracks: a.clips
      .slice(0, 1)
      .map((clip) => ({ clip, speed: 1, loops: 0, trigger: "found" })),
  });
  let temp;
  const ac = new AbortController();
  $("modal").addEventListener(
    "close",
    () => {
      ac.abort();
      temp?.destroy();
      stage?.fit();
      stage?.update();
    },
    { once: true },
  );
  b.onclick = task(async () => {
    $("modal").close();
    notice(await applyAsset(a, context("model", true)));
  });
  try {
    const { viewer } = await import("./studio.stage.js");
    temp = await viewer(
      container,
      copy,
      1,
      url,
      { preview: true },
      () => !ac.signal.aborted,
      ac.signal,
    );
    if (temp && !temp.syncHTML) temp.play();
  } catch (e) {
    if (!ac.signal.aborted) container.textContent = "预览失败 · " + e.message;
  }
}
$("target").onclick = () => editAsset(current.image);
$("target").onkeydown = (e) => {
  if (e.key === "Enter") $("target").click();
};
$("createCard").onclick = () =>
  current.image ? editAsset(current.image) : openCard();
$("cardSelect").onclick = () => $("createCard").click();

function lessonState(active) {
  $("htmlInteract").textContent = active ? "返回模型编辑" : "体验课件交互";
  $("htmlInteract").setAttribute("aria-pressed", String(active));
  $("exitLesson").hidden = $("lessonHint").hidden = !active;
  if (active && narrow.matches) packPanels();
  refreshControls();
}
$("htmlInteract").onclick = () => {
  cancelPick();
  if ($("hideModel").classList.contains("off")) $("toggleModel").click();
  stage?.interact();
};
$("exitLesson").onclick = () => stage?.exitInteraction();
function setHidden(kind, hidden) {
  const side = $("hide" + kind),
    button = $("toggle" + kind);
  const name = kind === "Card" ? "识别图" : "模型";
  side.classList.toggle("off", hidden);
  side.textContent = hidden ? "显示" : "隐藏";
  button.textContent = side.textContent + name;
  button.classList.toggle("off", hidden);
  side.setAttribute("aria-label", button.textContent);
}
function resetHelpers() {
  setHidden("Card", false);
  setHidden("Model", false);
  $("lockModel").setAttribute("aria-pressed", "false");
  $("lockModel").textContent = "锁定";
  $("alpha").value = $("opacity").value = 100;
}
for (const kind of ["Card", "Model"]) {
  const side = $("hide" + kind);
  side.onclick = $("toggle" + kind).onclick = () => {
    if (kind === "Model") cancelPick();
    setHidden(kind, !side.classList.contains("off"));
    stage?.update();
  };
}
function toggle(id) {
  const v = $(id).getAttribute("aria-pressed") !== "true";
  $(id).setAttribute("aria-pressed", "" + v);
  return v;
}
$("lockModel").onclick = () => {
  stage?.exitInteraction();
  $("lockModel").textContent = toggle("lockModel") ? "解锁" : "锁定";
  refreshControls();
  stage?.update();
};

$("toolstrip").addEventListener(
  "click",
  (e) => {
    if (
      e.target.closest(
        "[data-mode],#undo,#redo,#snapTool,#focusModel,#settingsBtn",
      )
    )
      stage?.exitInteraction();
  },
  true,
);
function snapLabel() {
  return (
    "移动与缩放 " +
    $("linearStep").value +
    " mm，旋转 " +
    $("angleStep").value +
    "°"
  );
}
$("snapTool").onclick = () =>
  notice(
    toggle("snapTool")
      ? "已开启吸附 · " + snapLabel()
      : "已关闭吸附 · 按住 Ctrl 可临时吸附",
  );

for (const b of document.querySelectorAll("[data-mode]"))
  b.onclick = () => {
    cancelPick();
    mode = b.dataset.mode;
    if ($("hideModel").classList.contains("off"))
      notice("模型已隐藏，点击画布下方的「显示模型」恢复");
    else if (
      mode !== "select" &&
      $("lockModel").getAttribute("aria-pressed") === "true"
    )
      notice("模型已锁定，解锁后可变换");
    else
      $("gestureHint").textContent = {
        select: "点击选中 · W 移动 · 滚轮缩放",
        translate: "拖模型移动 · 方向键微调 · PgUp / PgDn 调高度",
        rotate: "拖动圆环旋转 · 方向键调 X / Y · PgUp / PgDn 调 Z",
        scale: "向右或向上拖动放大 · 方向键微调宽度",
      }[mode];
    stage?.tool(mode);
    refreshControls();
    if (mode !== "select" && !narrow.matches && !$("scenePanel").hidden)
      $("size").scrollIntoView({ block: "center" });
  };
$("modelSelect").onclick = $("focusModel").onclick = () => {
  cancelPick();
  if ($("hideModel").classList.contains("off")) $("toggleModel").click();
  stage?.tool(mode);
  stage?.focus();
};
$("moreViews").onchange = (e) => {
  if (!e.target.value) return;
  document
    .querySelectorAll("[data-view]")
    .forEach((b) => b.classList.remove("selected"));
  stage?.view(...e.target.value.split(",").map(Number));
  e.target.value = "";
};
$("sizeSlider").oninput = (e) => {
  d.node.width = +e.target.value;
  coords();
  change();
};
$("sizeSlider").onpointerdown = () => (dragging = true);
$("sizeSlider").onchange =
  $("sizeSlider").onpointerup =
  $("sizeSlider").onpointercancel =
    () => {
      dragging = false;
      finishEdit();
    };
$("width").addEventListener("input", () => {
  $("sizeSlider").value = d.node.width;
});
for (const b of document.querySelectorAll(".quick button"))
  b.onclick = () => stage?.adjust(b.id);
$("openAlign").onclick = () => {
  if (narrow.matches) packPanels();
  if ($("hideModel").classList.contains("off")) $("toggleModel").click();
  document.querySelector('[data-mode="translate"]').click();
  if ($("alignSheet").hidden) $("alignToggle").click();
};
$("settingsBtn").onclick = () => ($("settings").hidden = !$("settings").hidden);
$("settings").oninput = () => {
  $("snapTool").title = snapLabel();
  $("viewport").classList.toggle("plain", !$("grid").checked);
  $("phoneFrame").hidden = !$("safe").checked;
  stage?.fit();
  stage?.update();
};
function contextMenu(e) {
  const box = $("context");
  box.hidden = false;
  box.style.left = clamp(e.clientX, 0, innerWidth - box.offsetWidth) + "px";
  box.style.top = clamp(e.clientY, 0, innerHeight - box.offsetHeight) + "px";
}
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#context")) $("context").hidden = true;
  if (!e.target.closest("#settings,#settingsBtn")) $("settings").hidden = true;
});
$("context").onclick = (e) => {
  const id = e.target.dataset.do;
  if (id) $(id).click();
  $("context").hidden = true;
};
$("keys").onclick = () =>
  dialog(
    "画布快捷键",
    null,
    "Q 选择 · W 移动 · E 旋转 · R 等比缩放 · F 聚焦。移动时直接拖模型可保持离纸高度，接近侧视时沿屏幕移动。拖控制柄可沿轴变换，Esc 取消本次拖动。方向键调 X / Y，PgUp、PgDn 调 Z，缩放时调宽度。按住 Shift 精调到 0.1，Ctrl 临时吸附。滚轮在指针处缩放，拖空白旋转视角，中键或 Alt 拖动平移。Ctrl + Z 撤销，Ctrl + Y 重做，Ctrl + K 打开作品库，Ctrl + S 保存。",
  );
const workspace = document.querySelector(".workspace");
const narrow = matchMedia("(max-width:850px)");
function packPanels() {
  for (const side of ["left", "right"])
    workspace.classList.toggle(side + "Closed", narrow.matches);
}
packPanels();
narrow.addEventListener("change", packPanels);
for (const side of ["left", "right"]) {
  $(side + "Toggle").onclick = () => {
    if (narrow.matches)
      workspace.classList.add((side === "left" ? "right" : "left") + "Closed");
    if (workspace.classList.contains("focus")) {
      $("full").click();
      workspace.classList.remove(side + "Closed");
    } else workspace.classList.toggle(side + "Closed");
  };
  const handle = document.querySelector('[data-side="' + side + '"]');
  handle.onpointerdown = (e) => handle.setPointerCapture(e.pointerId);
  handle.onpointermove = (e) => {
    if (handle.hasPointerCapture(e.pointerId))
      workspace.style.setProperty(
        "--" + side,
        clamp(
          side === "left" ? e.clientX : innerWidth - e.clientX,
          side === "left" ? 190 : 265,
          innerWidth * 0.35,
        ) + "px",
      );
  };
}
$("full").onclick = () => {
  const focused = workspace.classList.toggle("focus");
  $("full").textContent = focused ? "退出专注" : "专注";
  $("full").setAttribute("aria-pressed", String(focused));
  document.querySelector("header").hidden = focused;
};
document.addEventListener("keydown", (e) => {
  if (busy || e.isComposing || document.querySelector("dialog[open]")) return;
  const key = e.key.toLowerCase(),
    ctrl = e.ctrlKey || e.metaKey;
  if (gesture) {
    if (key === "escape") stage?.cancelDrag();
    e.preventDefault();
    return;
  }
  if (key === "escape" && precisionBar.keydown(e)) {
    e.preventDefault();
    return;
  }
  if (ctrl && key === "k") {
    e.preventDefault();
    $("worksOpen").click();
    return;
  }
  if (ctrl && key === "s") {
    e.preventDefault();
    if ($("dockFields").contains(e.target)) e.target.blur();
    $("save").click();
    return;
  }
  if (e.target.matches("input,select,textarea")) return;
  if (precisionBar.keydown(e)) {
    e.preventDefault();
    return;
  }
  if (ctrl) {
    if (["y", "z"].includes(key)) {
      e.preventDefault();
      $(key === "y" || e.shiftKey ? "redo" : "undo").click();
    }
    return;
  }
  if (key === "escape") {
    $("settings").hidden = $("context").hidden = true;
    cancelPick();
    if (!$("exitLesson").hidden) stage?.exitInteraction();
    else if (workspace.classList.contains("focus")) $("full").click();
  }
  if (key === "f") $("focusModel").click();
  const i = ["q", "w", "e", "r"].indexOf(key);
  if (i >= 0) document.querySelectorAll("[data-mode]")[i].click();
});

task(async () => {
  const state = $("initial");
  if (state) {
    const { list, scene } = JSON.parse(state.textContent);
    state.remove();
    return load(scene, list);
  }
  const list = await api(base);
  await load(await api(base + "/" + list[0].id), list);
})();
