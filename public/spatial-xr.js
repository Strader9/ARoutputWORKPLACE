import * as T from "./lib/three.js";

// MindAR's virtual camera is 480x640, centred, 45 degrees vertically.
// XRView is asymmetric. Resample rays, not the browser's CSS video rectangle.
export function crop(p) {
  const k = Math.tan(Math.PI / 8);
  return new T.Vector4(
    (1 - p[8]) / 2,
    (1 - p[9]) / 2,
    p[0] * k * 0.75,
    p[5] * k,
  );
}
export function worldCard(view, card, width) {
  if (!(width > 0) || !card || card.elements[14] >= 0) return null;
  const m = card.clone();
  for (let i = 12; i < 15; i++) m.elements[i] *= width;
  m.premultiply(view);
  return m.elements.every(Number.isFinite) &&
    Math.abs(m.determinant() - 1) < 0.05
    ? m
    : null;
}
const pos = (m) => new T.Vector3().setFromMatrixPosition(m);
const rot = (m) => new T.Quaternion().setFromRotationMatrix(m).normalize();
export function consistent(a, b, width) {
  return (
    a &&
    b &&
    pos(a).distanceTo(pos(b)) < Math.min(0.035, width * 0.12) &&
    rot(a).angleTo(rot(b)) < 0.14
  );
}
// Manual placement uses the normal of the real plane, with the card's
// horizontal axis parallel to screen right projected onto that plane.
export function planeCard(hit, view) {
  const z = new T.Vector3().setFromMatrixColumn(hit, 1).normalize();
  if (z.dot(pos(view).sub(pos(hit))) < 0) z.negate();
  const x = new T.Vector3().setFromMatrixColumn(view, 0).projectOnPlane(z);
  if (x.lengthSq() < 0.04) return null;
  x.normalize();
  return new T.Matrix4()
    .makeBasis(x, new T.Vector3().crossVectors(z, x), z)
    .setPosition(pos(hit));
}
function sampler(renderer, ctx) {
  const target = new T.WebGLRenderTarget(480, 640, { depthBuffer: false });
  const frame = ctx.createImageData(480, 640);
  const bytes = new Uint8Array(frame.data.buffer);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  const texture = new T.Texture(),
    params = new T.Vector4();
  const mesh = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: { source: { value: texture }, rect: { value: params } },
      vertexShader:
        "varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}",
      fragmentShader:
        "uniform sampler2D source;uniform vec4 rect;varying vec2 v;void main(){vec2 q=rect.xy+(v-.5)*vec2(1.,-1.)*rect.zw;gl_FragColor=any(greaterThan(abs(q-.5),vec2(.5)))?vec4(.5,.5,.5,1.):texture2D(source,q);}",
    }),
  );
  scene.add(mesh);
  return {
    read(view, handle) {
      const prior = renderer.getRenderTarget(),
        enabled = renderer.xr.enabled;
      // Three r160: borrow the opaque texture only inside its active XR frame.
      const prop = renderer.properties.get(texture);
      prop.__webglTexture = handle;
      try {
        params.copy(crop(view.projectionMatrix));
        renderer.xr.enabled = false;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        renderer.readRenderTargetPixels(target, 0, 0, 480, 640, bytes);
        ctx.putImageData(frame, 0, 0);
      } finally {
        prop.__webglTexture = null;
        renderer.xr.enabled = enabled;
        renderer.setRenderTarget(prior);
      }
    },
    dispose() {
      renderer.properties.remove(texture);
      mesh.material.dispose();
      mesh.geometry.dispose();
      target.dispose();
    },
  };
}

export async function runSpatial({
  stage,
  renderer,
  scene,
  root,
  item,
  width,
  advance,
  ctx,
  ready,
  detect,
}) {
  const session = await navigator.xr.requestSession("immersive-ar", {
    requiredFeatures: ["dom-overlay", "anchors"],
    optionalFeatures: ["camera-access", "hit-test"],
    domOverlay: { root: stage },
  });
  let ended = false,
    source,
    reader,
    anchor,
    binding,
    serial = 0,
    waiting = false,
    scanning = false,
    missing = 0,
    last = -Infinity,
    previous,
    candidate,
    count = 0,
    manual = false,
    confirm = false,
    error,
    task;
  const finish = new Promise((resolve) =>
    session.addEventListener(
      "end",
      () => {
        ended = true;
        serial++;
        resolve();
      },
      { once: true },
    ),
  );
  const hud = document.createElement("div");
  hud.className = "xrHud";
  hud.innerHTML =
    '<span role="status"></span><i></i><nav><button>退出</button><button>手动对准</button><button>固定在此</button><button>重播</button></nav>';
  const [exit, switcher, place, replay] = hud.querySelectorAll("button");
  const hint = hud.querySelector("span"),
    aim = hud.querySelector("i");
  const say = (s) => {
    if (hint.textContent !== s) hint.textContent = s;
  };
  const camera = new T.PerspectiveCamera(45, 1, 0.01, 100);
  const stop = (e) => {
    error = e;
    if (!ended) void session.end().catch(() => {});
  };
  const reset = () => {
    serial++;
    anchor?.delete();
    anchor = null;
    previous = candidate = null;
    count = 0;
    waiting = confirm = false;
    root.visible = false;
  };
  exit.onclick = () => stop();
  replay.onclick = () => item.play();
  switcher.onclick = () => {
    if (anchor) {
      reset();
      manual = !binding;
      return;
    }
    manual = !manual;
    reset();
  };
  place.onclick = () => {
    confirm = true;
  };
  function pin(frame, space, m) {
    const q = rot(m),
      p = pos(m),
      id = serial;
    waiting = true;
    frame
      .createAnchor(
        new XRRigidTransform(
          { x: p.x, y: p.y, z: p.z },
          { x: q.x, y: q.y, z: q.z, w: q.w },
        ),
        space,
      )
      .then((a) => {
        if (ended || id !== serial) {
          a.delete();
          return;
        }
        anchor = a;
        waiting = false;
      })
      .catch((e) => {
        if (id === serial && !ended) stop(e);
      });
  }
  try {
    stage.classList.add("spatialXR");
    stage.append(hud);
    say("正在启动空间定位…");
    root.visible = false;
    await ready();
    if (ended) return;
    renderer.setScissorTest(false);
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local");
    await renderer.xr.setSession(session);
    const space = renderer.xr.getReferenceSpace();
    const resetSpace = () => {
      if (!anchor) reset();
    };
    space.addEventListener("reset", resetSpace);
    try {
      const viewer = await session.requestReferenceSpace("viewer");
      source = await session.requestHitTestSource({ space: viewer });
    } catch {}
    try {
      const b =
        renderer.xr.getBinding() ||
        new XRWebGLBinding(session, renderer.getContext());
      if (b.getCameraImage) binding = b;
    } catch {}
    if (ended) return;
    const fallback = () => {
      binding = null;
      manual = true;
      reset();
      if (!source) stop(Error("设备未提供相机帧或平面检测"));
    };
    if (!binding) fallback();
    function draw(t, frame) {
      if (ended || !frame) return;
      const viewer = frame.getViewerPose(space);
      const view = viewer?.views[0];
      root.visible = false;
      const hide = (el, v) => {
        if (el.hidden !== v) el.hidden = v;
      };
      hide(aim, !manual || !!anchor || waiting);
      hide(place, aim.hidden);
      hide(replay, !anchor);
      hide(switcher, waiting || (!anchor && !(binding && source)));
      const label = anchor ? "重新定位" : manual ? "自动识别" : "手动对准";
      if (switcher.textContent !== label) switcher.textContent = label;
      if (!view || viewer.emulatedPosition) {
        confirm = false;
        if (!anchor && !waiting && (candidate || scanning)) reset();
        say("正在恢复定位，请转回之前的环境");
      } else if (anchor) {
        const a = frame.getPose(anchor.anchorSpace, space);
        if (a && !a.emulatedPosition) {
          root.matrix
            .fromArray(a.transform.matrix)
            .scale(new T.Vector3(width, width, width));
          root.matrixWorldNeedsUpdate = true;
          root.visible = true;
          say("空间已锁定 · 可以移走图卡");
        } else say("锚点暂时不可见，请缓慢转回");
      } else if (waiting) say("正在建立空间锚点…");
      else if (manual) {
        const hit = frame.getHitTestResults(source)[0]?.getPose(space);
        const m =
          hit &&
          planeCard(
            new T.Matrix4().fromArray(hit.transform.matrix),
            new T.Matrix4().fromArray(view.transform.matrix),
          );
        place.disabled = !m;
        say(
          m
            ? "准星对准图卡中心，保持手机与图卡上边平行"
            : "缓慢移动手机，寻找桌面或墙面",
        );
        if (confirm && m) pin(frame, space, m);
        confirm = false;
      } else if (count >= 3 && t - last < 500) {
        pin(frame, space, candidate);
      } else if (!scanning && t - last >= 100) {
        if (t - last >= 500) reset();
        last = t;
        say("请拍全图卡，保持稳定");
        try {
          const handle = view.camera && binding.getCameraImage(view.camera);
          if (!handle) {
            if (++missing >= 8) fallback();
            return;
          }
          missing = 0;
          reader ??= sampler(renderer, ctx);
          reader.read(view, handle);
          const captured = new T.Matrix4().fromArray(view.transform.matrix),
            id = serial;
          scanning = true;
          task = detect(previous)
            .then((r) => {
              if (id !== serial || ended) return;
              previous = r?.m;
              const m = worldCard(captured, r?.pose, width);
              count = !m ? 0 : consistent(candidate, m, width) ? count + 1 : 1;
              candidate = m;
            })
            .catch(() => {
              if (id === serial && !ended) fallback();
            })
            .finally(() => (scanning = false));
        } catch {
          fallback();
        }
      }
      advance(t);
      renderer.render(scene, camera);
      item.syncHTML?.(renderer, camera, root.visible);
    }
    renderer.setAnimationLoop((t, f) => {
      try {
        draw(t, f);
      } catch (e) {
        stop(e);
      }
    });
    await finish;
    if (error) throw error;
  } finally {
    renderer.setAnimationLoop(null);
    serial++;
    if (!ended) {
      anchor?.delete();
      source?.cancel();
      await session.end().catch(() => {});
    }
    renderer.xr.enabled = false;
    hud.remove();
    stage.classList.remove("spatialXR");
    reader?.dispose();
    await task;
  }
}
