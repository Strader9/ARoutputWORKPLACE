const $ = (id) => document.getElementById(id);

function element(tag, className, value) {
  const node = document.createElement(tag);
  node.className = className;
  if (value != null) node.textContent = value;
  return node;
}

export function showWorks({ works, groups }, active, open, copy, url) {
  const panel = $("workPanel"),
    query = $("workQuery"),
    group = $("workGroup"),
    filters = $("workStates"),
    grid = $("workGrid");
  const memberships = new Map(works.map((w) => [w.id, []]));
  for (const g of groups)
    for (const id of g.members) memberships.get(id)?.push(g);
  const items = works
    .map((w) => {
      const here = w.id === active.id;
      if (here && active.dirty) Object.assign(w, active);
      const tags = memberships.get(w.id);
      const name = w.title.trim() || "未命名作品";
      const state = !w.live ? "draft" : w.matchesLive ? "live" : "changed";
      const card = element("section", "workCard");
      const button = element("button", "openWork");
      button.setAttribute("aria-label", (here ? "继续编辑 " : "打开 ") + name);
      const cover = element("span", "workCover");
      if (w.image) {
        const img = new Image();
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        img.onerror = () => cover.replaceChildren("识别图加载失败");
        img.src = url(w.image);
        cover.append(img);
      } else cover.textContent = "待添加识别图";
      if (here) {
        card.classList.add("isCurrent");
        button.append(element("span", "workCurrent", "正在编辑"));
      }
      const title = element("b", "workName", name);
      title.title = name;
      const tagsText = tags.map((g) => g.name).join(" · ") || "未分组";
      const meta = element(
        "span",
        "workMeta",
        (w.model ? (w.format === "html" ? "HTML" : "GLB") : "待添加模型") +
          "  /  " +
          tagsText,
      );
      meta.title = tagsText;
      button.append(cover, title, meta);
      button.onclick = () => {
        panel.close();
        if (!here) open(w.id);
      };
      const bar = element("div", "workFoot");
      const badge = element(
        "small",
        "workBadge " + state,
        {
          draft: "未发布",
          changed: "待更新",
          live: "已同步",
        }[state] + (w.num ? " · v" + w.num : ""),
      );
      const duplicate = element("button", "copyWork", "复制");
      duplicate.setAttribute("aria-label", "复制 " + name);
      duplicate.onclick = () => {
        panel.close();
        copy(w.id);
      };
      bar.append(badge, duplicate);
      card.append(button, bar);
      return {
        card,
        state,
        tags,
        here,
        text: [name, w.liveTitle, tagsText].join(" ").toLowerCase(),
      };
    })
    .sort((a, b) => Number(b.here) - Number(a.here));
  grid.replaceChildren(...items.map((item) => item.card));
  $("workTotal").textContent = works.length + " 件";
  group.replaceChildren(
    new Option("全部分组", ""),
    new Option("未分组", "none"),
    ...groups.map((g) => new Option(g.name, g.id)),
  );
  let state;
  function filter() {
    const needle = query.value.trim().toLowerCase();
    let count = 0;
    for (const item of items) {
      const matched =
        !group.value ||
        (group.value === "none"
          ? !item.tags.length
          : item.tags.some((g) => g.id === group.value));
      item.card.hidden =
        !matched ||
        (state !== "all" && item.state !== state) ||
        !item.text.includes(needle);
      if (!item.card.hidden) count++;
    }
    $("workMessage").textContent =
      "显示 " +
      count +
      " 件 · " +
      (active.dirty ? "切换作品前会先保存当前草稿" : "选择作品继续编辑");
    $("workNone").hidden = count > 0;
    grid.hidden = !count;
    grid.scrollTop = 0;
  }
  function select(next) {
    state = next;
    for (const b of filters.children)
      b.setAttribute("aria-pressed", String(b.dataset.state === state));
    filter();
  }
  query.oninput = group.onchange = filter;
  filters.onclick = (e) => {
    if (e.target.dataset.state) select(e.target.dataset.state);
  };
  $("clearFilters").onclick = () => {
    query.value = group.value = "";
    select("all");
    query.focus();
  };
  $("worksClose").onclick = () => panel.close();
  for (const [from, to] of [
    ["worksNew", "new"],
    ["worksTrash", "trash"],
  ])
    $(from).onclick = () => {
      panel.close();
      $(to).click();
    };
  query.value = "";
  select("all");
  // Release image elements and per-work event handlers while editing a scene.
  panel.onclose = () => {
    grid.replaceChildren();
    filters.onclick =
      query.oninput =
      group.onchange =
      $("clearFilters").onclick =
        null;
    panel.onclose = null;
  };
  panel.showModal();
  query.focus();
}

export function publicationSummary(
  { groups, works },
  current,
  doc,
  dirty,
  url,
) {
  const row = works.find((w) => w.id === current.id);
  if (!row || row.rev !== current.rev)
    throw Error(
      "草稿已在其他窗口更新。请另存为副本保留本次编辑，或刷新后查看最新版本。",
    );
  const scope = groups.filter((g) => g.members.includes(row.id));
  const names = scope.map((g) => g.name);
  const others = works
    .filter(
      (w) =>
        w.id !== row.id &&
        w.live &&
        (w.liveImage === doc.target.image || w.liveMind === doc.target.mind),
    )
    .map((w) => w.liveTitle);
  const area = element("div", "publishReview");
  const head = element("div", "reviewHead");
  const img = new Image();
  img.src = url(doc.target.image);
  img.alt = "本次发布的识别图";
  const details = element("div", "");
  const format = current.model.format === "html" ? "HTML 课件" : "GLB 模型";
  details.append(
    element("b", "", current.model.name || format),
    element(
      "p",
      "",
      "识别图宽 " +
        +(doc.target.width * 1000).toFixed(2) +
        " mm · " +
        $("policy").selectedOptions[0].textContent,
    ),
  );
  head.append(img, details);
  area.append(head);
  for (const [name, value] of [
    [
      "发布版本",
      !row.live
        ? "首次发布"
        : "将替换线上 v" +
          row.num +
          (dirty || !row.matchesLive ? "，历史版本可回滚" : "，内容与线上一致"),
    ],
    [
      "识别范围",
      names.length
        ? "系统总码、" + names.join("、")
        : "仅系统总码（未加入分组）",
    ],
  ]) {
    const line = element("div", "reviewLine");
    line.append(element("small", "", name), element("span", "", value));
    area.append(line);
  }
  if (others.length)
    area.append(
      element(
        "p",
        "reviewWarning",
        "同图提醒 · 已发布的「" +
          others.join("」「") +
          "」也使用这张识别图。通过总码扫描时会匹配多件作品。",
      ),
    );
  return {
    area,
    expectedLive: row.live,
    expectedGroups: scope
      .map((g) => [g.id, g.name])
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  };
}
