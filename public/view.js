import { gestures } from "./gestures.js?v=90";
import * as T from "./lib/three.js";
import { GLTFLoader } from "./lib/GLTFLoader.js";
import { motionRig } from "./effects.js?v=79";
import { batch } from "./batch.js?v=79";
export async function content(url, doc, signal, editing = false) {
  const loader = new GLTFLoader();
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error("模型下载失败 " + response.status);
  const bytes = await response.arrayBuffer();
  const html = /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(
    new TextDecoder().decode(bytes.slice(0, 4096)),
  );
  const model = html
    ? (await import("./html-model.js?v=105")).htmlModel(
        new TextDecoder().decode(bytes),
        editing,
      )
    : await loader.parseAsync(bytes, "");
  if (signal?.aborted) throw new DOMException("预览已切换", "AbortError");
  const parts = [];
  model.scene.traverse((o) => {
    if (
      o.isMesh &&
      !o.isSkinnedMesh &&
      !o.isInstancedMesh &&
      !o.children.length
    )
      parts.push(o);
  });
  const all =
    editing ||
    globalThis.location?.pathname.includes("/p/") ||
    doc.node.effects?.some((e) => e.kind === "explode");
  const keep = new Set(
    all
      ? parts
      : (doc.node.effects || [])
          .map((e) => parts[e.target - 1])
          .filter(Boolean),
  );
  batch(model, keep);
  const object = new T.Group(),
    mixer = new T.AnimationMixer(model.scene);
  const box = new T.Box3().setFromObject(model.scene),
    c = box.getCenter(new T.Vector3()),
    width = box.max.x - box.min.x;
  if (!Number.isFinite(width) || width <= 0) throw Error("模型宽度无效");
  model.scene.position.sub(new T.Vector3(c.x, c.y, box.min.z));
  object.add(model.scene);
  function update() {
    const n = doc.node,
      unit = doc.target.width * 1000;
    object.scale.setScalar(n.width / width / unit);
    object.position.set(n.x / unit, n.y / unit, n.z / unit);
    object.rotation.set(...[n.rx, n.ry, n.rz].map(T.MathUtils.degToRad));
  }
  const rig = motionRig(
    object,
    model,
    parts,
    new T.Vector3(0, 0, c.z - box.min.z),
    width,
    doc,
    keep,
  );
  const actions = new Map();
  function tracks() {
    const n = doc.node;
    return (
      n.tracks ??
      (n.clip ? [{ clip: n.clip, speed: 1, loops: 0, trigger: n.trigger }] : [])
    );
  }
  function play(event, only) {
    if (!event && !only) {
      stop();
      actions.clear();
    }
    if (!only) rig.play(event);
    for (const t of tracks()) {
      if ((event && event !== t.trigger) || (only && only !== t.clip)) continue;
      const clip = T.AnimationClip.findByName(model.animations, t.clip);
      if (!clip) continue;
      // Finding the card and completing the map are two tracking events
      // within one placement. Neither should restart an active entrance.
      if (event !== "found" && event !== "locked") model.replay?.();
      const a = mixer.clipAction(clip);
      a.reset()
        .setEffectiveTimeScale(t.speed)
        .setLoop(
          t.loops === 1 ? T.LoopOnce : T.LoopRepeat,
          t.loops || Infinity,
        );
      a.clampWhenFinished = true;
      a.play();
      actions.set(t.clip, a);
    }
  }
  function control(name, op, value) {
    const a = actions.get(name);
    if (op === "restart") return play(null, name);
    if (!a) return;
    if (op === "pause") a.paused = !a.paused;
    if (op === "speed") a.setEffectiveTimeScale(value);
    if (op === "stop") {
      a.stop();
      actions.delete(name);
    }
    return a.paused;
  }
  function stop() {
    rig.stop();
    mixer.stopAllAction();
    actions.clear();
  }
  update();
  return {
    object,
    prepareHTML: model.prepare,
    beginPlacement: model.replay,
    syncHTML: model.sync,
    disposeHTML: model.dispose,
    restCenter: new T.Vector3(0, 0, c.z - box.min.z),
    update,
    play,
    mixer: {
      get time() {
        return mixer.time;
      },
      stopAllAction: stop,
      update(dt) {
        mixer.update(dt);
        rig.advance(dt);
      },
    },
    parts: rig.names,
    partIds: rig.ids,
    effect: rig.control,
    stop,
    control,
    tracks,
    running: () =>
      rig.running() || [...actions.values()].some((a) => a.isRunning()),
  };
}
export async function viewer(
  el,
  d,
  ratio,
  url,
  drag,
  valid = () => true,
  signal,
) {
  const [item, texture] = await Promise.all([
    content(url(d.node.model), d, signal, !!drag),
    drag ? new T.TextureLoader().loadAsync(url(d.target.image)) : null,
  ]);
  if (!valid()) {
    texture?.dispose();
    return null;
  }
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));

  const light = new T.DirectionalLight(0xffecd2, 2);
  light.position.set(2, 3, 4);
  scene.add(item.object, light, new T.HemisphereLight(0xffffff, 0xb7c0ca, 1.8));
  if (drag) {
    texture.colorSpace = T.SRGBColorSpace;
    const paper = new T.Mesh(
      new T.PlaneGeometry(1, ratio),
      new T.MeshBasicMaterial({ map: texture, side: T.DoubleSide }),
    );
    paper.position.z = -0.003;
    scene.add(paper);
  }
  if (drag && item.syncHTML) item.play("found");
  el.prepend(renderer.domElement);
  let angle = 0,
    tilt = 0,
    zoom = 1,
    t = performance.now(),
    id;
  let disposed = false;
  function invalidate() {
    if (!id && !disposed) {
      t = performance.now();
      id = requestAnimationFrame(draw);
    }
  }
  function fit() {
    invalidate();
    const w = el.clientWidth,
      h = el.clientHeight,
      s = Math.max((0.68 * h) / w, ratio * 0.67, 0.75) / zoom;
    const pixelRatio = renderer.getPixelRatio();
    if (
      renderer.domElement.width !== Math.floor(w * pixelRatio) ||
      renderer.domElement.height !== Math.floor(h * pixelRatio)
    )
      renderer.setSize(w, h, false);
    Object.assign(camera, {
      top: s,
      bottom: -s,
      left: (-s * w) / h,
      right: (s * w) / h,
    });
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(fit);
  observer.observe(el);
  fit();
  function draw(now) {
    id = 0;
    if (disposed) return;
    item.mixer.update(Math.min(0.12, Math.max(0, (now - t) / 1000)));
    t = now;
    camera.position.set(
      6 * Math.sin(angle) * Math.cos(tilt),
      6 * Math.sin(tilt),
      6 * Math.cos(angle) * Math.cos(tilt),
    );
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    item.syncHTML?.(renderer, camera);
    if (item.running()) id = requestAnimationFrame(draw);
  }
  invalidate();
  const canvas = renderer.domElement;
  let picking;
  gestures(
    canvas,
    (dx, dy, e) => {
      invalidate();
      if (drag && !e.shiftKey && angle === 0 && tilt === 0) {
        const k = ((camera.top * 2) / el.clientHeight) * d.target.width * 1000;
        d.node.x += dx * k;
        d.node.y -= dy * k;
        item.update();
        drag();
      } else {
        angle -= dx * 0.01;
        tilt = T.MathUtils.clamp(tilt + dy * 0.01, -1.53, 1.53);
      }
    },
    magnify,
    (e) => {
      if (!drag) {
        item.play("tap");
        invalidate();
        return;
      }
      if (!picking) return;
      const rect = canvas.getBoundingClientRect(),
        ray = new T.Raycaster();
      ray.setFromCamera(
        {
          x: (2 * (e.clientX - rect.left)) / rect.width - 1,
          y: 1 - (2 * (e.clientY - rect.top)) / rect.height,
        },
        camera,
      );
      const hit = ray
        .intersectObject(item.object, true)
        .find((h) => item.partIds.has(h.object));
      picking(hit ? item.partIds.get(hit.object) : null);
    },
  );
  function magnify(v) {
    zoom = T.MathUtils.clamp(zoom * v, 0.2, 5);
    fit();
    el.querySelector("#sizeReset")?.dispatchEvent(
      new CustomEvent("zoom", { detail: zoom }),
    );
    return Math.round(100 * zoom);
  }
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(e.deltaY < 0 ? 1.1 : 1 / 1.1);
  };
  return {
    ...item,
    pick(fn) {
      picking = fn;
    },
    stop() {
      item.stop();
      invalidate();
    },
    effect(...args) {
      const paused = item.effect(...args);
      invalidate();
      return paused;
    },
    update() {
      item.update();
      invalidate();
    },
    play(...a) {
      item.play(...a);
      invalidate();
    },
    control(...a) {
      const result = item.control(...a);
      invalidate();
      return result;
    },
    magnify,
    resetSize: () => magnify(1 / zoom),
    view(a, b) {
      angle = a;
      tilt = b;
      zoom = 1;
      fit();
    },
    destroy() {
      item.stop();
      disposed = true;
      item.disposeHTML?.();
      cancelAnimationFrame(id);
      observer.disconnect();
      scene.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [o.material].flat())
          if (m) {
            for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
            m.dispose();
          }
      });
      renderer.dispose();
      canvas.remove();
    },
  };
}
