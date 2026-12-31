// These functions run inside the sandbox, in the original lesson's scope.
// No HTML script is evaluated in the editor or player.
function relay(solar) {
  const active = new Set();
  for (const name of [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "lostpointercapture",
    "wheel",
  ]) {
    addEventListener(
      name,
      (e) => {
        if (name === "pointerdown" || name === "wheel") {
          if (
            e.target.closest(
              "button,select,input,a,textarea,summary,dialog,[role=button],#card,#paperDock,[contenteditable]",
            )
          )
            return;
          if (name === "pointerdown") active.add(e.pointerId);
        } else if (!active.has(e.pointerId)) return;
        if (
          name === "lostpointercapture" ||
          name === "pointerup" ||
          name === "pointercancel"
        )
          active.delete(e.pointerId);
        parent.postMessage(
          {
            type: "lesson-pointer",
            name,
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            shift: e.shiftKey,
            dy: e.deltaY,
          },
          "*",
        );
        if (solar && name === "wheel") e.preventDefault();
      },
      { capture: true, passive: false },
    );
  }
}

function solarBridge() {
  const m = ue,
    book = m.bookPreview,
    { scene, camera, renderer } = m;
  const $ = (id) => document.getElementById(id);
  const cfg = JSON.parse($("book-placement-config").textContent).placement;
  const local = book.modelToPage
    .clone()
    .setPosition(0, 0, 0)
    .scale(m.target.clone().setScalar(1 / cfg.orbitSpanByWidth));
  local.premultiply(local.clone().makeRotationX(Math.PI / 2));
  book.page.visible = false;
  renderer.setClearColor(0, 0);
  scene.background = null;
  const stage = m.stage,
    body = document.body;
  document.querySelector("#v2-reference-model-only")?.remove();
  body.classList.add("paperAR");
  const dock = document.createElement("div"),
    tools = document.createElement("div");
  dock.id = "paperDock";
  tools.id = "paperTools";
  const picker = $("mobile-picker");
  picker.options[0].textContent = "选择天体";
  const actions = document.createElement("div");
  actions.id = "paperActions";
  actions.append(
    picker,
    $("play"),
    $("speed"),
    $("orbits"),
    $("earth-spin"),
    $("earth-reset-angle"),
    $("reset"),
  );
  const timeline = document.createElement("div");
  timeline.id = "paperTime";
  timeline.append($("clock"), $("timeline"));
  dock.append(actions, timeline);
  const original = $("play-original-opening");
  original.textContent = "翻书开场";
  tools.append(
    $("back"),
    $("book-entrance"),
    original,
    $("launchSkip"),
    $("top"),
    $("book-oblique"),
    $("side"),
  );
  body.append(dock, tools, $("card"), $("earth-readout"));
  const style = document.createElement("style");
  style.textContent = `
 html,body.paperAR,body.paperAR .app,body.paperAR #frame,body.paperAR #stage,body.paperAR #stage canvas{background:transparent!important;transform:none!important;box-shadow:none!important;touch-action:none}
 body.paperAR #stage::after,body.paperAR #stage::before,body.paperAR #arTools,body.paperAR #arCard,body.paperAR #return-book,body.paperAR #launchBar{display:none!important}
 body.paperAR #labels{pointer-events:none;position:absolute;inset:0;z-index:5}
 body.paperAR #labels .tag{font-size:11px;line-height:1.3;padding:4px 7px;background:#102522cf;border:1px solid #ffffff55;color:white;pointer-events:auto;touch-action:none}
 body.paperAR #stage[data-book-rising] #labels,body.paperAR.opening #labels{visibility:hidden}
 #paperTools,#paperDock,body.paperAR>#card{position:fixed;z-index:91;left:12px;max-width:calc(100% - 24px);font:13px system-ui;color:white;box-sizing:border-box}
 #paperTools{display:flex;gap:5px;top:var(--head);max-width:calc(100% - 36px);overflow-x:auto;scrollbar-width:none;touch-action:pan-x}
 body.hasFact #paperTools button:not(#back){display:none!important}
 #paperTools button,#paperDock button,#paperDock select{background:#0e2927de;color:white;border:1px solid #ffffff40;border-radius:18px;line-height:1.2;font:13px system-ui;padding:7px 11px;min-height:34px;flex-shrink:0;white-space:nowrap;display:block;cursor:pointer}
 #paperTools button{padding-inline:9px}
 body.paperAR>#card h3{margin-top:0}
 body.paperAR>#card [data-earth-fact]{padding:8px}
 #paperDock select{max-width:108px;padding-right:5px}
 #paperDock option{color:#102522;background:white}
 #paperDock button[hidden],#paperTools button[hidden],body:not(.opening) #paperTools #launchSkip,body.opening #paperTools button:not(#launchSkip),body.opening #paperDock,body.paperAR>#card:empty,body.paperAR:not(.hasFact)>#card{display:none!important}
 #paperDock{bottom:var(--foot);width:min(440px,calc(100% - 24px));background:#081d1ed9;padding:7px;border-radius:17px;left:50%;transform:translateX(-50%)}
 #paperActions,#paperTime{display:flex;gap:5px;align-items:center}
 #paperActions{overflow-x:auto;scrollbar-width:none;touch-action:pan-x}
 #paperActions button[aria-pressed=true],#paperActions #play{background:#a2f2d6;color:#062d27}
 #paperTime{margin:5px 7px 0;font-size:11px;white-space:nowrap}
 #paperTime input{flex:1;min-width:0;height:17px;accent-color:#95edcb}
 body.paperAR>#card{bottom:calc(var(--foot) + 80px);width:min(370px,calc(100% - 24px));max-height:min(21vh,205px);overflow:auto;touch-action:pan-y;background:#fffdf8f5;color:#203a37;border-radius:16px;padding:12px;font-size:13px}
 body.paperAR>#earth-readout:not([hidden]){display:block;z-index:50;pointer-events:none;left:12px;top:calc(var(--head) + 44px);bottom:auto;transform:none;text-align:left;color:white;background:#0e2927de;border-radius:12px;padding:8px 12px}
 body.paperAR:not(.opening) #mapSheet{display:none!important}
 body.paperAR.opening #mapSheet{display:block!important}
 body.paperAR #stage{transition:none!important}
 @media(orientation:landscape){#paperDock{left:auto;right:9px;transform:none;max-width:47vw}body.paperAR>#card{max-width:40vw;bottom:65px;max-height:39vh}}
 `;
  document.head.append(style);
  let latest,
    painted = false,
    previousDay,
    serial,
    now = 0,
    previousTime,
    size = "",
    queued = false,
    hidden = false,
    tilt = 0;
  const base = m.target.clone(),
    rotation = local.clone(),
    offset = local.clone();
  const resetCamera = () => {
    camera.matrixWorldAutoUpdate = true;
    camera.updateProjectionMatrix();
  };
  // Preserve the authored model origin for both tracking modes. Focus and
  // planet detail use local transforms, never a replacement screen anchor.
  window.paintLesson = (time) => {
    if (!latest || launchUI.active) return false;
    const { p, v } = latest;
    camera.matrixWorldAutoUpdate = false;
    camera.matrixWorldInverse.fromArray(v);
    if (tilt && !m.id)
      camera.matrixWorldInverse.multiply(rotation.makeRotationX(tilt));
    camera.matrixWorldInverse.multiply(local);
    const body = m.obj[m.id];
    if (body) {
      const magnification =
        (0.16 * 2 * m.axisA(wi.neptune)) / Math.max(0.01, body.r);
      const center = body.p;
      rotation.makeScale(magnification, magnification, magnification);
      if (m.tab === "size")
        rotation.multiply(offset.makeRotationX(-Math.PI / 2));
      camera.matrixWorldInverse
        .multiply(rotation)
        .multiply(offset.makeTranslation(-center.x, -center.y, -center.z));
    }
    const inv = camera.matrixWorldInverse.elements,
      k = Math.hypot(inv[0], inv[1], inv[2]);
    if (!k) return true;
    for (let i = 0; i < 15; i++) inv[i] /= k;
    camera.matrixWorld.copy(camera.matrixWorldInverse).invert();
    camera.matrixWorld.decompose(camera.position, camera.quaternion, base);
    if (m.tab === "size" && m.earthSize)
      m.earthSize.radius.quaternion.copy(camera.quaternion);
    camera.projectionMatrix.fromArray(p).scale(base.setScalar(k));
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    if (body || m.archiveId) book.entrance.hide();
    if (
      !body &&
      !m.archiveId &&
      book.entrance.draw(now, true, book.modelToPage, camera)
    )
      return true;
    if (m.earthSize?.root.visible)
      m.earthSize.radius.quaternion.copy(camera.quaternion);
    renderer.render(scene, camera);
    return true;
  };
  function paint(t) {
    queued = false;
    if (hidden || !latest) return;
    const dt =
      previousTime === undefined
        ? 0
        : Math.max(0, Math.min(100, t - previousTime));
    previousTime = t;
    const key = innerWidth + "x" + innerHeight;
    if (size !== key) {
      size = key;
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
      m.resize();
    }
    if (serial !== latest.replay) {
      if (serial !== undefined) {
        if (launchUI.active) endLaunch();
        if (document.body.classList.contains("demo")) $("return-book").click();
        if (m.id || m.archiveId) Mr(null);
        book.entrance.stop();
        $("book-entrance").click();
        Gi = 0;
        tilt = 0;
        Bo(true);
      }
      serial = latest.replay;
      now = 0;
      previousDay = latest.day;
    }
    if (Wo) now += dt;
    let delta = latest.day - previousDay;
    previousDay = latest.day;
    if (delta < -180) delta += 365.25;
    if (Wo && !book.raising && !launchUI.active && delta > 0) {
      Gi = (Gi + delta * bc) % gc;
    }
    resetCamera();
    if (launchUI.active) {
      launchClock(t);
      if (!launchUI.active) $("return-book").click();
    }
    m.tick(Gi, t);
    Rc();
    if (!painted && !hidden) {
      painted = true;
      parent.postMessage("lesson-painted", "*");
    }
    document.body.classList.toggle("hasFact", !!(m.id || m.archiveId));
    if (
      (book.raising && Wo) ||
      launchUI.active ||
      m.flight ||
      (m.tab === "size" && m.earthSize?.autoSpin)
    )
      request();
  }
  function request() {
    if (!queued) {
      queued = true;
      requestAnimationFrame(paint);
    }
  }
  for (const event of ["click", "change", "input", "pointerup", "keydown"])
    document.addEventListener(event, request, true);
  original.addEventListener(
    "click",
    () => {
      resetCamera();
      request();
    },
    true,
  );
  for (const [id, value] of [
    ["reset", 0],
    ["book-oblique", -0.65],
    ["top", 0],
    ["side", -1.42],
  ]) {
    $(id).addEventListener("click", () => {
      tilt = value;
      request();
    });
  }
  $("launchSkip").addEventListener("click", () => {
    if (document.body.classList.contains("demo")) $("return-book").click();
  });
  addEventListener("message", (e) => {
    if (e.source !== parent) return;
    if (e.data?.type === "paper-hide") {
      hidden = true;
      painted = false;
      previousTime = undefined;
      previousDay = undefined;
      return;
    }
    if (e.data?.type !== "paper-frame") return;
    if (!latest) {
      body.style.setProperty(
        "--head",
        e.data.editor ? "50px" : "calc(66px + env(safe-area-inset-top))",
      );
      body.style.setProperty(
        "--foot",
        e.data.editor ? "60px" : "calc(83px + env(safe-area-inset-bottom))",
      );
    }
    if (hidden) previousDay = e.data.day;
    hidden = false;
    latest = e.data;
    // A hidden cross-origin iframe may receive no animation frames until
    // visible. Draw its first positioned frame in this message task.
    if (!painted) paint(performance.now());
    else request();
  });
  parent.postMessage("lesson-ready", "*");
}

// Published camera lessons already have a renderer and a message listener.
// The legacy loop at the end of those files is a compatibility stub, not
// the animation loop. Adapt the live listener only, inside the sandbox.
function cameraLesson(source) {
  const start = source.indexOf("function createCameraAR(model)");
  const end = source.indexOf("function portraitDraw(", start);
  if (start < 0 || end < 0 || !source.includes("function cameraLessonTick("))
    return null;
  const body = source.slice(start, end);
  if (
    !body.includes("addEventListener('message',receive);") ||
    !body.includes("model.renderer.render(model.scene,camera);")
  )
    return null;
  const adapted = body
    .replace(
      /if\(!data\.editor&&\(!position\.toArray\(\)\.every\(Number\.isFinite\)\|\|Math\.abs\(position\.x\).*?return;/,
      "if(!position.toArray().every(Number.isFinite)) return;",
    )
    .replace(
      "let scale=overviewScale*fit;",
      "let scale=overviewScale*(mode==='fixed'?1:fit);",
    )
    .replace(
      /(if\(data\?\.type==='paper-hide'\)\s*\{\s*)if\(active\) finish\(\);/,
      "$1pausedAt ??= performance.now();",
    )
    .replace(
      "cameraView.fromArray(data.v);",
      `if(pausedAt!=null){
      if(active) active.at+=performance.now()-pausedAt;
      pausedAt=null;
    }
    cameraView.fromArray(data.v);`,
    )
    .replace(
      "addEventListener('message',receive);",
      `let pausedAt=null, painted=false;
    addEventListener('message',event=>{
      if(event.source!==parent)return;
      if(event.data?.type==='paper-hide') painted=false;
      receive(event);
      if(!painted && paperFrame && pausedAt==null && event.data?.type==='paper-frame'){
        model.tick(Gi,performance.now());
      }
    });`,
    )
    .replace(
      "function draw(freeCamera,now) {",
      "function draw(freeCamera,now) { if(pausedAt!=null)return true;",
    )
    .replace(
      "model.renderer.render(model.scene,camera);",
      `model.renderer.render(model.scene,camera);
      if(!painted){painted=true; parent.postMessage('lesson-painted','*');}`,
    );
  return source.slice(0, start) + adapted + source.slice(end);
}

export function lessonSource(source, solar) {
  const relayCode = `(${relay.toString()})(${solar});`;
  if (!solar) return source + `<script>${relayCode}<\/script>`;
  const native = cameraLesson(source);
  if (native)
    return native
      .replace(/<script type="importmap">[\s\S]*?<\/script>/, "")
      .replace(/<link rel="stylesheet" href="\.\/runtime.css">/, "");
  const begin = source.lastIndexOf(
    "let n=performance.now(),t=0;requestAnimationFrame(function e(i)",
  );
  const end = source.indexOf("}catch(n){console.error(n),endLaunch()", begin);
  if (begin < 0 || end < 0)
    throw Error("该课件的动画接口已改变，无法接入三维模式");
  return (
    (
      source.slice(0, begin) +
      relayCode +
      "(" +
      solarBridge.toString() +
      ")();" +
      source.slice(end)
    )
      .replace(/<script type="importmap">[\s\S]*?<\/script>/, "")
      // The AR scene never displays the preview page. Its optional cover
      // texture must not cancel a running lift if the sandbox rejects it.
      .replace(
        /Zt\('book-image-error'\)\.hidden=false;\s*entrance\.stop\(\);/,
        "coverReady=true;",
      )
      .replace(/<link rel="stylesheet" href="\.\/runtime.css">/, "")
      .replace(
        "model.bookPreview={",
        "model.bookPreview={entrance,modelToPage,page,",
      )
      .replace(
        "function portraitDraw(m,now){",
        "function portraitDraw(m,now){if(window.paintLesson?.(now))return;",
      )
      .replace(
        "const reservedBottom=n.height-(n.width>n.height?Math.round(.23*n.height):55);",
        "const reservedBottom=n.height-150;",
      )
      .replace("y<(r?40:48)", "y<104")
  );
}
