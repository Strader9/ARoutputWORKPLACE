const $ = (id) => document.getElementById(id);
const fields = {
  translate: ["x", "y", "z"],
  rotate: ["rx", "ry", "rz"],
  scale: ["width"],
};
const names = {
  x: "水平位置",
  y: "垂直位置",
  z: "离纸高度",
  rx: "绕 X 旋转",
  ry: "绕 Y 旋转",
  rz: "绕 Z 旋转",
  width: "模型宽度",
};
const arrows = {
  arrowleft: [0, -1],
  arrowright: [0, 1],
  arrowup: [1, 1],
  arrowdown: [1, -1],
  pageup: [2, 1],
  pagedown: [2, -1],
};

export function precision({ read, write, adjust, guides }) {
  const dock = $("editDock"),
    sheet = $("alignSheet"),
    inset = $("inset"),
    toggle = $("alignToggle");
  let mode,
    limit,
    selected = false;
  function close() {
    if (sheet.hidden) return;
    sheet.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    guides(null);
  }
  function margin() {
    const mm = inset.valueAsNumber;
    const valid = Number.isFinite(mm) && mm >= 0 && mm < limit;
    $("alignHint").textContent = valid
      ? "按模型外沿对齐，保持离纸高度。"
      : "边距应小于 " + Number(limit.toFixed(2)) + " mm";
    inset.setAttribute("aria-invalid", String(!valid));
    for (const b of sheet.querySelectorAll(
      "#alignGrid button,[data-adjust=fitModel]",
    ))
      b.disabled = !valid;
    guides(valid ? mm : null);
  }
  toggle.onclick = () => {
    if (!sheet.hidden) return close();
    sheet.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    margin();
  };
  $("alignClose").onclick = close;
  inset.oninput = margin;
  document.addEventListener("pointerdown", (e) => {
    if (!dock.contains(e.target)) close();
  });
  const points = [
    "左上",
    "顶部居中",
    "右上",
    "左侧居中",
    "水平垂直居中",
    "右侧居中",
    "左下",
    "底部居中",
    "右下",
  ];
  points.forEach((label, i) => {
    const button = document.createElement("button");
    button.title = label;
    button.setAttribute("aria-label", label);
    const x = (i % 3) - 1,
      y = 1 - Math.floor(i / 3);
    button.style.justifyContent = ["start", "center", "end"][x + 1];
    button.style.alignItems = ["end", "center", "start"][y + 1];
    button.onclick = () => {
      adjust("align", x, y, inset.valueAsNumber);
      close();
    };
    $("alignGrid").append(button);
  });
  for (const b of sheet.querySelectorAll("[data-adjust]"))
    b.onclick = () => {
      adjust(b.dataset.adjust, 0, 0, inset.valueAsNumber);
      close();
    };
  function nudge(key, sign, fine, snap, group) {
    const rotation = key.startsWith("r");
    const step = fine
      ? 0.1
      : snap
        ? +$(rotation ? "angleStep" : "linearStep").value
        : 1;
    const v = read(key);
    const next =
      snap && !fine
        ? (Math.floor((sign * v) / step + 1e-7) + 1) * step * sign
        : v + sign * step;
    const src = $(key);
    write(key, Math.max(+src.min, Math.min(+src.max, +next.toFixed(2))), group);
  }
  function build(key) {
    const label = document.createElement("label"),
      name = document.createElement("b");
    name.textContent = key === "width" ? "宽" : key.slice(-1).toUpperCase();
    label.dataset.axis = key.slice(-1);
    label.title = names[key] + " · 回车确认，Esc 取消";
    const field = document.createElement("input"),
      src = $(key);
    field.type = "number";
    field.step = "any";
    field.min = src.min;
    field.max = src.max;
    field.dataset.field = key;
    field.setAttribute("aria-label", names[key]);
    field.onfocus = () => field.select();
    field.onblur = () => {
      const original = read(key);
      if (
        field.value &&
        field.validity.valid &&
        field.valueAsNumber !== +original.toFixed(2)
      )
        write(key, +field.valueAsNumber.toFixed(2));
      field.value = +read(key).toFixed(2);
    };
    field.onkeydown = (e) => {
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") field.value = +read(key).toFixed(2);
        field.blur();
      } else if (["ArrowUp", "ArrowDown"].includes(e.key)) {
        e.preventDefault();
        const sign = e.key === "ArrowUp" ? 1 : -1;
        if (
          field.value &&
          field.validity.valid &&
          field.valueAsNumber !== +read(key).toFixed(2)
        )
          write(key, +field.valueAsNumber.toFixed(2));
        nudge(
          key,
          sign,
          e.shiftKey,
          e.ctrlKey || $("snapTool").ariaPressed === "true",
          "key-" + key,
        );
        field.value = +read(key).toFixed(2);
      }
    };
    label.append(name, field);
    return label;
  }
  function sync() {
    if (dock.hidden) return;
    for (const field of $("dockFields").querySelectorAll("input"))
      if (field !== document.activeElement)
        field.value = +read(field.dataset.field).toFixed(2);
  }
  function show(next, canEdit, half) {
    selected = canEdit;
    const hidden = !selected || !fields[next];
    if (hidden || mode !== next || half !== limit) close();
    dock.hidden = hidden;
    if (hidden) return;
    limit = half;
    toggle.disabled = !half;
    toggle.title = half ? "按识别图定位模型" : "添加识别图后可对齐";
    if (mode !== next) {
      mode = next;
      const unit = document.createElement("small");
      unit.textContent = mode === "rotate" ? "°" : "mm";
      $("dockFields").replaceChildren(...fields[mode].map(build), unit);
    }
    sync();
  }
  function keydown(e) {
    if (e.key === "Escape" && !sheet.hidden) {
      close();
      return true;
    }
    const delta = arrows[e.key.toLowerCase()];
    if (dock.hidden || !selected || !delta || e.metaKey || e.altKey)
      return false;
    const [axis, sign] = delta;
    const key = mode === "scale" ? "width" : fields[mode][axis];
    nudge(
      key,
      sign,
      e.shiftKey,
      e.ctrlKey || $("snapTool").ariaPressed === "true",
      "key-" + key,
    );
    return true;
  }
  return { show, sync, keydown, close };
}
