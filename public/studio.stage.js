import * as T from "./lib/three.js";
import { content } from "./view.js?v=104";
import { TransformControls } from "./studio.controls.js";
const $ = (id) => document.getElementById(id),
  V = T.Vector3,
  clamp = T.MathUtils.clamp;
export async function viewer(el, d, ratio, url, edit, valid, signal) {
  const preview = !!edit.preview,
    model = !!d.node.model,
    unit = () => d.target.width * 1000;
  const [item, texture] = await Promise.all([
    model
      ? content(url(d.node.model), d, signal, true)
      : {
          object: new T.Group(),
          parts: [],
          running: () => false,
          update() {},
          stop() {},
        },
    d.target.image
      ? new T.TextureLoader().loadAsync(url(d.target.image))
      : null,
  ]);
  if (!valid()) {
    texture?.dispose();
    item.disposeHTML?.();
    return;
  }
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true }),
    canvas = renderer.domElement;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  el.prepend(canvas);
  const scene = new T.Scene(),
    guide = new T.Scene(),
    pivot = new T.Group(),
    lessonCam = new T.OrthographicCamera(-1, 1, 1, -1, 0.001, 10000),
    ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0.001, 10000),
    persp = new T.PerspectiveCamera(40, 1, 0.001, 10000);
  const light = new T.DirectionalLight(0xffecd2, 2);
  light.position.set(2, 3, 4);
  scene.add(item.object, light, new T.HemisphereLight(0xffffff, 0xb7c0ca, 1.8));
  const paper = new T.Mesh(
    new T.PlaneGeometry(1, ratio),
    new T.MeshBasicMaterial({
      map: texture,
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
    }),
  );
  if (texture) {
    texture.colorSpace = T.SRGBColorSpace;
    paper.position.z = -0.003;
    paper.renderOrder = -10;
    scene.add(paper);
  }
  let cam = ortho,
    angle = 0,
    tilt = 0,
    zoom = 1,
    span = 1,
    mode = "select",
    selected = model,
    showSelection = false,
    picking,
    active,
    frame = 0,
    disposed = false,
    last = 0,
    initialWidth,
    htmlActive = false;
  const aim = new V(),
    ray = new T.Raycaster(),
    box = new T.Box3(),
    bounds = new T.Box3Helper(box, 0x109b79);
  guide.add(pivot, bounds);
  const cardGuides = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({
      color: 0x00896e,
      transparent: true,
      opacity: 0.8,
      depthTest: false,
    }),
  );
  cardGuides.visible = false;
  guide.add(cardGuides);
  function guides(inset) {
    cardGuides.visible = inset != null && !!texture && paper.visible;
    if (cardGuides.visible) {
      const x = 0.5 - inset / unit(),
        y = ratio / 2 - inset / unit();
      const points = [];
      for (const i of [-1, 0, 1]) {
        points.push(
          new V(x * i, -y, 0),
          new V(x * i, y, 0),
          new V(-x, y * i, 0),
          new V(x, y * i, 0),
        );
      }
      cardGuides.geometry.setFromPoints(points);
      cardGuides.geometry.computeBoundingSphere();
    }
    invalidate();
  }
  const overlay = item.syncHTML ? document.createElement("canvas") : null;
  if (overlay) {
    overlay.className = "handles";
    el.append(overlay);
    item.play("found");
  }
  const input = overlay || canvas;
  input.style.touchAction = "none";
  const gizmo = new TransformControls(cam, input);
  gizmo.setSize(0.85);
  guide.add(gizmo);
  const locked = () => $("lockModel").getAttribute("aria-pressed") === "true";
  const enabled = () =>
    !preview &&
    model &&
    item.object.visible &&
    !locked() &&
    !htmlActive &&
    !picking;
  function invalidate() {
    if (!frame && !disposed) frame = requestAnimationFrame(render);
  }
  function sync() {
    if (!gizmo.dragging) {
      pivot.position.copy(item.object.position);
      pivot.rotation.copy(item.object.rotation);
      pivot.scale.setScalar(1);
    }
    if (selected && enabled() && mode !== "select") {
      gizmo.setMode(mode);
      gizmo.attach(pivot);
    } else gizmo.detach();
    gizmo.enabled = !!gizmo.object;
    bounds.visible =
      selected &&
      enabled() &&
      ($("outline").checked || (mode === "select" && showSelection));
    if (!preview)
      $("modelSelect").classList.toggle(
        "selected",
        selected && item.object.visible,
      );
    edit.selection?.(selected && enabled());
    invalidate();
  }
  function update() {
    item.update();
    if (preview) {
      sync();
      return;
    }
    const alpha = +$("alpha").value / 100;
    paper.visible = alpha > 0 && !$("hideCard").classList.contains("off");
    paper.material.opacity = alpha;
    item.object.visible = !$("hideModel").classList.contains("off");
    const opacity = +$("opacity").value / 100;
    if (opacity !== previousOpacity) {
      item.object.traverse((o) => {
        for (const m of [o.material].flat())
          if (m) {
            if (!materials.has(m)) materials.set(m, [m.opacity, m.transparent]);
            const [a, b] = materials.get(m);
            m.opacity = a * opacity;
            m.transparent = b || opacity < 1;
            m.needsUpdate = true;
          }
      });
      previousOpacity = opacity;
    }
    if (htmlActive && !item.object.visible) interact(false);
    sync();
  }
  const materials = new Map();
  let previousOpacity = 1;
  function fit() {
    const w = Math.max(1, el.clientWidth),
      h = Math.max(1, el.clientHeight);
    const pr = renderer.getPixelRatio();
    if (
      canvas.width !== Math.floor(w * pr) ||
      canvas.height !== Math.floor(h * pr)
    ) {
      renderer.setSize(w, h, false);
      if (overlay) {
        overlay.width = canvas.width;
        overlay.height = canvas.height;
      }
    }
    span = Math.max((0.67 * h) / w, ratio * 0.65, 0.7) / zoom;
    cam = !preview && $("perspective").checked ? persp : ortho;
    gizmo.camera = cam;
    Object.assign(ortho, {
      top: span,
      bottom: -span,
      left: (-span * w) / h,
      right: (span * w) / h,
    });
    persp.aspect = w / h;
    cam.updateProjectionMatrix();
    invalidate();
    if (preview) return;
    $("reset").textContent = Math.round(zoom * 100) + "%";
    const label =
      document.querySelector("[data-view].selected")?.textContent || "自由";
    $("viewLabel").textContent =
      label + ($("perspective").checked ? " · 透视" : " · 正交");
  }
  const observer = new ResizeObserver(fit);
  observer.observe(el);

  // Keep the editor camera and draft transform intact during lesson input.
  function frameLesson() {
    const obj = item.object,
      aspect = Math.max(1, el.clientWidth) / Math.max(1, el.clientHeight);
    const scale = Math.max(0.0003, obj.scale.x);
    const half =
      scale *
      (item.prepareHTML
        ? 0.94 * Math.max(1, 1 / aspect)
        : 0.5 * Math.max(9 / 16, 1 / aspect));
    Object.assign(lessonCam, {
      top: half,
      bottom: -half,
      left: -half * aspect,
      right: half * aspect,
    });
    lessonCam.position
      .set(0, 0, scale * 4)
      .applyQuaternion(obj.quaternion)
      .add(obj.position);
    lessonCam.quaternion.copy(obj.quaternion);
    lessonCam.updateProjectionMatrix();
    lessonCam.updateMatrixWorld();
    return lessonCam;
  }
  function setFrameInput() {
    const f = el.querySelector("iframe");
    if (!f) return;
    f.style.pointerEvents = htmlActive ? "auto" : "none";
    if (f.inert === htmlActive) f.inert = !htmlActive;
  }
  function render(now) {
    frame = 0;
    if (disposed) return;
    item.mixer?.update(Math.min(0.1, (now - last) / 1000));
    last = now;
    const radius =
      cam === ortho
        ? Math.max(4 * span, item.object.position.distanceTo(aim) + 3 * span)
        : span / Math.tan((20 * Math.PI) / 180);
    cam.position
      .set(
        Math.sin(angle) * Math.cos(tilt),
        Math.sin(tilt),
        Math.cos(angle) * Math.cos(tilt),
      )
      .multiplyScalar(radius)
      .add(aim);
    cam.lookAt(aim);
    cam.updateMatrixWorld();
    renderer.render(scene, cam);
    if (overlay) {
      item.syncHTML(
        renderer,
        htmlActive ? frameLesson() : cam,
        item.object.visible,
      );
      setFrameInput();
    }
    if (bounds.visible) box.setFromObject(item.object);
    if (!overlay) {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(guide, cam);
      renderer.autoClear = true;
    } else {
      const ctx = overlay.getContext("2d");
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      if (gizmo.visible || bounds.visible) {
        renderer.setRenderTarget(null);
        const helper = (overlayGizmo ??= new T.WebGLRenderer({
          alpha: true,
          antialias: true,
        }));
        if (
          helper.domElement.width !== overlay.width ||
          helper.domElement.height !== overlay.height
        )
          helper.setSize(overlay.width, overlay.height, false);
        helper.render(guide, cam);
        ctx.drawImage(helper.domElement, 0, 0);
      }
    }
    if (item.running()) invalidate();
  }
  let overlayGizmo;
  const rounded = (x) => Math.round(x * 100) / 100;
  function position(p) {
    for (const k of ["x", "y", "z"])
      d.node[k] = rounded(clamp(p[k] * unit(), -3000, 3000));
  }
  function snap(e) {
    return (
      (!preview && $("snapTool").getAttribute("aria-pressed") === "true") ||
      e.ctrlKey
    );
  }
  function step(e) {
    gizmo.translationSnap = snap(e) ? +$("linearStep").value / unit() : null;
    gizmo.rotationSnap = snap(e)
      ? T.MathUtils.degToRad(+$("angleStep").value)
      : null;
    gizmo.scaleSnap = null;
  }
  input.addEventListener("pointerdown", step, true);
  input.addEventListener("pointermove", step, true);
  gizmo.addEventListener("change", invalidate);
  gizmo.addEventListener("axis-changed", ({ value }) => {
    if (
      value === "XYZ" &&
      mode === "translate" &&
      texture &&
      Math.abs(cam.getWorldDirection(new V()).z) > 0.22
    )
      gizmo.axis = "XY";
  });
  gizmo.addEventListener("mouseDown", () => {
    initialWidth = d.node.width;
    edit.begin();
  });
  gizmo.addEventListener("objectChange", () => {
    if (mode === "translate") position(pivot.position);
    if (mode === "rotate")
      for (const k of ["x", "y", "z"])
        d.node["r" + k] = rounded(T.MathUtils.radToDeg(pivot.rotation[k]));
    if (mode === "scale") {
      const scale = pivot.scale
        .toArray()
        .reduce((a, v) => (Math.abs(a - 1) > Math.abs(v - 1) ? a : v), 1);
      const inc = gizmo.translationSnap ? +$("linearStep").value : 0.01;
      d.node.width = clamp(
        rounded(Math.round((initialWidth * scale) / inc) * inc),
        1,
        5000,
      );
    }
    edit.change();
  });
  gizmo.addEventListener("dragging-changed", (e) => {
    if (!e.value) {
      edit.end();
      sync();
    }
  });
  function cast(x, y) {
    const r = input.getBoundingClientRect();
    ray.setFromCamera(
      {
        x: (2 * (x - r.left)) / r.width - 1,
        y: 1 - (2 * (y - r.top)) / r.height,
      },
      cam,
    );
    return ray.ray;
  }
  function hit(e) {
    cast(e.clientX, e.clientY);
    return (
      model &&
      item.object.visible &&
      ray
        .intersectObject(item.object, true)
        .find((h) => item.partIds.has(h.object) || !picking)
    );
  }
  function free() {
    if (!preview)
      document
        .querySelectorAll("[data-view]")
        .forEach((b) => b.classList.remove("selected"));
    fit();
  }
  const touches = new Map();
  // Run before TransformControls handles the press. Pan and pinch belong to
  // the camera even when the first finger landed on an axis.
  input.addEventListener(
    "pointerdown",
    (e) => {
      if (htmlActive) return;
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (touches.size > 1) {
        cancelDrag();
        active = null;
      }
      if (e.altKey || e.button !== 0 || touches.size > 1) gizmo.enabled = false;
    },
    true,
  );
  input.addEventListener("pointerdown", (e) => {
    gizmo.enabled = !!gizmo.object;
    if (gizmo.dragging || htmlActive) return;
    input.setPointerCapture(e.pointerId);
    if (touches.size > 1) return;
    const h = !preview && hit(e);
    if (picking) {
      picking(h ? item.partIds.get(h.object) : null);
      return;
    }
    const pan = e.button === 1 || e.altKey;
    if (e.button === 0 && !pan && h) {
      selected = true;
      showSelection = selected;
      sync();
    }
    const move = h && enabled() && e.button === 0 && !pan && mode !== "select";
    // Project a drag onto a plane parallel to the card, through the picked point.
    // In side views use the screen plane instead of an unstable grazing ray.
    const cardPlane =
      move &&
      texture &&
      mode === "translate" &&
      Math.abs(ray.ray.direction.z) > 0.22;
    active = {
      mode,
      rx: d.node.rx,
      ry: d.node.ry,
      width: d.node.width,
      x: e.clientX,
      y: e.clientY,
      move,
      plane: move
        ? new T.Plane().setFromNormalAndCoplanarPoint(
            cardPlane ? new V(0, 0, 1) : cam.getWorldDirection(new V()),
            h.point,
          )
        : null,
      cardPlane,
      deselect: !preview && !h && e.button === 0 && !pan,
      pan,
      p: item.object.position.clone(),
      start: item.object.position.clone(),
      orbit: !h || e.button === 2,
      moved: false,
    };
    if (move) edit.begin();
  });
  input.addEventListener("pointermove", (e) => {
    if (!touches.has(e.pointerId)) return;
    const old = touches.get(e.pointerId);
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [x, y] = [...touches.entries()].find(
        ([id]) => id !== e.pointerId,
      )[1];
      zoomAt(
        Math.hypot(x - e.clientX, y - e.clientY) /
          Math.max(1, Math.hypot(x - old[0], y - old[1])),
        (x + old[0]) / 2,
        (y + old[1]) / 2,
        (x + e.clientX) / 2,
        (y + e.clientY) / 2,
      );
      return;
    }
    if (!active) return;
    const a = active,
      prevX = a.x,
      prevY = a.y,
      dx = e.clientX - a.x,
      dy = e.clientY - a.y;
    if (!a.moved && Math.hypot(dx, dy) < 3) return;
    a.moved = true;
    a.x = e.clientX;
    a.y = e.clientY;
    const v = new V(dx, -dy, 0)
      .applyQuaternion(cam.quaternion)
      .multiplyScalar(
        ((2 * span) / input.clientHeight) * (e.shiftKey ? 0.15 : 1),
      );
    if (a.pan) aim.sub(v);
    else if (a.move) {
      const quantize = (value, inc) =>
        rounded(snap(e) ? Math.round(value / inc) * inc : value);
      const factor = e.shiftKey ? 0.15 : 1;
      if (a.mode === "rotate") {
        a.rx += dy * factor * 0.5;
        a.ry += dx * factor * 0.5;
        for (const k of ["rx", "ry"])
          d.node[k] = quantize(
            T.MathUtils.euclideanModulo(a[k] + 180, 360) - 180,
            +$("angleStep").value,
          );
      } else if (a.mode === "scale") {
        a.width = clamp(
          a.width * Math.exp((dx - dy) * 0.008 * factor),
          1,
          5000,
        );
        d.node.width = clamp(
          quantize(a.width, +$("linearStep").value),
          1,
          5000,
        );
      } else {
        const start = cast(prevX, prevY).intersectPlane(a.plane, new V());
        const pointer = cast(a.x, a.y);
        const end = pointer.intersectPlane(a.plane, new V());
        if (
          !start ||
          !end ||
          (a.cardPlane && Math.abs(pointer.direction.z) < 0.12)
        )
          return;
        a.p.addScaledVector(end.sub(start), factor);
        if (a.cardPlane) a.p.z = a.start.z;
        const p = a.p.clone();
        if (snap(e)) {
          const inc = +$("linearStep").value;
          for (const k of ["x", "y", "z"]) {
            if (Math.abs(p[k] - a.start[k]) > 1e-8)
              p[k] = (Math.round((p[k] * unit()) / inc) * inc) / unit();
          }
        }
        position(p);
      }
      edit.change();
    } else if (a.orbit) {
      angle -= dx * 0.009;
      tilt = clamp(tilt + dy * 0.009, -1.565, 1.565);
      free();
    }
    invalidate();
  });
  function cancelDrag() {
    if (!active?.move && !gizmo.dragging) return false;
    active = null;
    edit.cancel();
    if (gizmo.dragging) gizmo.pointerUp({ button: 0 });
    update();
    return true;
  }
  function finish(e) {
    touches.delete(e.pointerId);
    if (e.type !== "pointerup" && cancelDrag()) return;
    if (active?.deselect && !active.moved) {
      selected = false;
      sync();
    }
    if (active?.move) edit.end();
    active = null;
  }
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
    input.addEventListener(name, finish);
  input.oncontextmenu = (e) => {
    e.preventDefault();
    if (model && enabled() && hit(e)) edit.menu(e);
  };
  input.ondblclick = (e) => {
    if (hit(e)) focus();
  };
  function magnify(v) {
    zoom = clamp(zoom * v, 0.001, 2000);
    fit();
  }
  // Keep the point on the camera's focus plane under the cursor or pinch midpoint.
  function zoomAt(factor, x, y, nextX = x, nextY = y) {
    const r = input.getBoundingClientRect();
    function offset(px, py) {
      return new V(px - r.left - r.width / 2, r.top + r.height / 2 - py, 0)
        .multiplyScalar((2 * span) / r.height)
        .applyQuaternion(cam.quaternion);
    }
    const before = offset(x, y);
    magnify(factor);
    aim.add(before).sub(offset(nextX, nextY));
  }
  input.onwheel = (e) => {
    e.preventDefault();
    if (active || gizmo.dragging) return;
    zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
  };
  function focus() {
    if (!model) return;
    box.setFromObject(item.object);
    if (box.isEmpty()) return;
    box.getCenter(aim);
    const s = box.getSize(new V());
    zoom = clamp(
      (zoom * span) /
        (0.68 *
          Math.max(s.y, (s.x * el.clientHeight) / el.clientWidth, s.z, 0.001)),
      0.001,
      2000,
    );
    fit();
  }

  function interact(v) {
    if (!overlay || htmlActive === v) return;
    htmlActive = v;
    el.classList.toggle("interacting", v);
    input.style.pointerEvents = v ? "none" : "auto";
    setFrameInput();
    edit.onInteraction?.(v);
    sync();
  }
  function adjust(op, x = 0, y = 0, inset = 0) {
    interact(false);
    if (!model || locked()) return;
    const n = d.node;
    const before = [n.x, n.y, n.z, n.width, n.rx, n.ry, n.rz];
    if (op === "resetModel")
      Object.assign(n, { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
    if (op === "center") {
      n.x = n.y = 0;
    }
    if (["align", "ground", "fitModel"].includes(op)) {
      if (!item.syncHTML) item.stop();
      item.update();
      const bb = new T.Box3().setFromObject(item.object, true);
      if (bb.isEmpty()) return;
      const size = bb.getSize(new V()).multiplyScalar(unit());
      const center = bb
        .getCenter(new V())
        .sub(item.object.position)
        .multiplyScalar(unit());
      const w = unit() - 2 * inset,
        h = ratio * unit() - 2 * inset;
      if (op === "fitModel") {
        const next = clamp(
          rounded((n.width * 0.9) / Math.max(size.x / w, size.y / h, 0.001)),
          1,
          5000,
        );
        const factor = next / n.width;
        n.width = next;
        center.multiplyScalar(factor);
        size.multiplyScalar(factor);
      }
      if (op !== "ground") {
        n.x = clamp(rounded((x * (w - size.x)) / 2 - center.x), -3000, 3000);
        n.y = clamp(rounded((y * (h - size.y)) / 2 - center.y), -3000, 3000);
      }
      if (op !== "align")
        n.z = clamp(rounded(size.z / 2 - center.z), -3000, 3000);
    }
    if (
      [n.x, n.y, n.z, n.width, n.rx, n.ry, n.rz].some((v, i) => v !== before[i])
    )
      edit.change();
    else invalidate();
  }
  fit();
  update();
  if (model && !texture) focus();
  if (preview && overlay) interact(true);
  return {
    ...item,
    focus,
    adjust,
    cancelDrag,
    guides,
    magnify,
    update,
    interact: () => interact(!htmlActive),
    exitInteraction: () => interact(false),
    pick(fn) {
      if (fn) interact(false);
      picking = fn;
      sync();
    },
    tool(v, explicit = true) {
      interact(false);
      showSelection = explicit;
      mode = v;
      selected = true;
      sync();
    },
    fit,
    view(a, b) {
      angle = a;
      tilt = b;
      zoom = 1;
      aim.set(0, 0, 0);
      fit();
      if (model && !texture) focus();
    },
    ...Object.fromEntries(
      ["stop", "control", "play", "effect"].map((k) => [
        k,
        (...a) => {
          invalidate();
          return item[k]?.(...a);
        },
      ]),
    ),
    destroy() {
      disposed = true;
      el.classList.remove("interacting");
      observer.disconnect();
      cancelAnimationFrame(frame);
      item.stop();
      item.disposeHTML?.();
      gizmo.dispose();
      cardGuides.geometry.dispose();
      cardGuides.material.dispose();
      bounds.dispose();
      paper.geometry.dispose();
      paper.material.dispose();
      texture?.dispose();
      item.object.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [o.material].flat())
          if (m) {
            for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
            m.dispose();
          }
      });
      renderer.dispose();
      overlayGizmo?.dispose();
      overlay?.remove();
      canvas.remove();
    },
  };
}
