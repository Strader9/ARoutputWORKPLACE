import { lessonSource } from "./lesson-runtime.js?v=104";
import * as T from "./lib/three.js";

// HTML never receives camera frames, account data or access to the host DOM.
const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'">`;
function isolated(source) {
  const frame = document.createElement("iframe");
  frame.title = "HTML 课件";
  frame.sandbox = "allow-scripts";
  frame.referrerPolicy = "no-referrer";
  frame.setAttribute(
    "allow",
    "camera 'none'; microphone 'none'; geolocation 'none'",
  );
  frame.srcdoc =
    "<!doctype html>" + policy + source.replace(/^\s*<!doctype[^>]*>/i, "");
  return frame;
}
export function htmlModel(source, editor = false) {
  const solar = [
    "window.__solar=",
    "model.bookPreview={",
    "ue.tick(Gi,i)",
    "function setupBookPreview(model)",
    "book-placement-config",
  ].every((s) => source.includes(s));
  const scene = new T.Group(),
    proxy = new T.Mesh(
      new T.PlaneGeometry(1, solar ? 1 : 9 / 16),
      new T.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: false,
        transparent: true,
      }),
    );
  proxy.name = solar ? "太阳系" : "网页面板";
  scene.add(proxy);
  scene.lessonDay = 0;
  const animations = solar
    ? [
        new T.AnimationClip("行星运动", 365.25 / 1.6, [
          new T.NumberKeyframeTrack(
            ".lessonDay",
            [0, 365.25 / 1.6],
            [0, 365.25],
          ),
        ]),
      ]
    : [];
  let frame,
    el,
    ready = false,
    last,
    replay = 0;
  const view = new T.Matrix4(),
    css = new T.Matrix4(),
    scale = new T.Matrix4()
      .makeScale(1 / 1280, -1 / 1280, 1)
      .setPosition(-0.5, 9 / 32, 0);
  const clip = new T.Matrix4(),
    frustum = new T.Frustum(),
    projection = new T.Matrix4(),
    exitMargin = new T.Matrix4(),
    cursor = new T.Vector3();
  function message(e) {
    if (!frame || e.source !== frame.contentWindow) return;
    if (e.data === "lesson-painted" && solar && !frame.hidden) {
      frame.style.visibility = "visible";
      return;
    }
    if (e.data === "lesson-ready") {
      ready = true;
      if (last && !frame.hidden) frame.contentWindow.postMessage(last, "*");
      return;
    }
    if (frame.hidden || e.data?.type !== "lesson-pointer") return;
    const { name, id, x, y, dy, shift } = e.data;
    if (
      ![
        "pointerdown",
        "pointermove",
        "pointerup",
        "pointercancel",
        "lostpointercapture",
        "wheel",
      ].includes(name) ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    )
      return;
    if (!solar && !editor && name === "wheel") return;
    if (!solar) cursor.set(x, y, 0).applyMatrix4(css);
    const rect = el.getBoundingClientRect();
    const options = {
      clientX: rect.left + (solar ? x : cursor.x),
      clientY: rect.top + (solar ? y : cursor.y),
      pointerId: id,
      shiftKey: !!shift,
      deltaY: dy,
    };
    el.dispatchEvent(
      name === "wheel"
        ? new WheelEvent(name, options)
        : new PointerEvent(name, options),
    );
  }
  function prepare(renderer) {
    el = renderer.domElement;
    if (!frame) {
      frame = isolated(lessonSource(source, solar));
      frame.style.cssText =
        "position:absolute;border:0;pointer-events:auto;transform-origin:0 0;left:0;top:0;width:1280px;height:720px;background:transparent";
      if (solar) {
        frame.style.width = frame.style.height = "100%";
        frame.style.visibility = "hidden";
      }
      window.addEventListener("message", message);
      el.after(frame);
    }
  }
  function sync(renderer, camera, visible = true, mode = "fixed") {
    if (!frame && !visible) return;
    prepare(renderer);
    const w = el.clientWidth,
      h = el.clientHeight;
    const k =
      getComputedStyle(el).objectFit === "cover"
        ? Math.max(w / el.width, h / el.height)
        : 0;
    const W = k ? el.width * k : w,
      H = k ? el.height * k : h;
    view.multiplyMatrices(camera.matrixWorldInverse, proxy.matrixWorld);
    if (solar && visible && w && h) {
      clip.makeScale(W / w, H / h, 1).multiply(camera.projectionMatrix);
      // The lesson runs in a full-screen iframe. Cull its HTML labels and
      // pause its entrance too when the physical model is outside the crop.
      projection.multiplyMatrices(clip, camera.matrixWorldInverse);
      // Give only an already visible lesson a small exit margin. Do not
      // clamp its position or change the projection sent to the lesson.
      if (!editor && mode === "fixed" && !frame.hidden && last) {
        projection.premultiply(
          exitMargin.makeScale(w / (w + 24), h / (h + 24), 1),
        );
      }
      frustum.setFromProjectionMatrix(projection);
      visible = frustum.intersectsObject(proxy);
    }
    if (frame.hidden === visible) {
      if (solar) frame.style.visibility = "hidden";
      frame.hidden = !visible;
      if (!visible)
        frame.contentWindow.postMessage({ type: "paper-hide" }, "*");
    }
    el.parentElement.classList.toggle("lesson-active", visible && solar);
    if (!visible || !w || !h) return;
    frame.style.opacity = String(proxy.material.opacity);
    if (solar) {
      last = {
        type: "paper-frame",
        mode,
        p: clip.toArray(),
        v: view.toArray(),
        day: scene.lessonDay,
        editor,
        replay,
      };
      if (ready) frame.contentWindow.postMessage(last, "*");
    } else {
      css
        .set(W / 2, 0, 0, w / 2, 0, -H / 2, 0, h / 2, 0, 0, 1, 0, 0, 0, 0, 1)
        .multiply(camera.projectionMatrix)
        .multiply(view)
        .multiply(scale);
      frame.style.transform = "matrix3d(" + css.elements.join(",") + ")";
    }
  }
  function dispose() {
    window.removeEventListener("message", message);
    frame?.remove();
    el?.parentElement?.classList.remove("lesson-active");
    frame = last = null;
  }
  return {
    scene,
    animations,
    prepare: solar ? prepare : undefined,
    sync,
    dispose,
    replay() {
      replay++;
    },
  };
}
