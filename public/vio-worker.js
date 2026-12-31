// Classic Worker for the OpenCV UMD bundle. Only gray frames and bounded
// motion history cross this boundary. One request in flight per session.
let Space,
  WindowVIO,
  vio,
  ShortMotion,
  motionTrack,
  space,
  detached = false,
  tries = 0,
  paper,
  paperViews = [],
  paperCycle = 0,
  recoveryAttempts = 0,
  table,
  wasm,
  T,
  sensorAngle,
  target,
  ratio,
  map,
  prev,
  clock,
  lastTime,
  misses = 0;
async function init(options) {
  importScripts("./lib/opencv.js");
  if (!self.cv.Mat)
    await new Promise((resolve) => (self.cv.onRuntimeInitialized = resolve));
  const [{ Table }, spaceModule, three, motion, bytes, windowModule] =
    await Promise.all([
      import("./table.js?v=118"),
      import("./space.js?v=94"),
      import("./lib/three.js"),
      import("./motion.js?v=95"),
      fetch("./lib/vio.wasm").then((r) => r.arrayBuffer()),
      import("./vio-window.js?v=95"),
    ]);
  WindowVIO = windowModule.WindowVIO;
  Space = spaceModule.Space;
  ShortMotion = motion.ShortMotion;
  T = three;
  wasm = (await WebAssembly.instantiate(bytes)).instance.exports;
  const { w, h, f } = options;
  target = options.target;
  ratio = options.ratio;
  table = new Table(wasm, w, h, f);
  const { Atlas } = await import("./atlas.js?v=95");
  table.atlas = new Atlas();
  if (options.atlasId) void table.atlas.enable(options.atlasId);
  paper = new Table(wasm, w, h, f);
  paper.searchCard = true;
}

// Keep the original card for absolute corrections. An oblique view can
// retain overlapping features with a recent view but not the initial one.
// Only measured, well-distributed card features may seed a new reference.
// Each reference maps pixels to the same card coordinates. Transfer the
// last verified homography across views so a return can start mid-card.
function trackPlane(gray, allowRecovery = true) {
  if (!paper.ref) return null;
  let ref = paper,
    result = paper.track(gray);
  if (!result && paperViews.length) {
    const i = paperViews.length - 1;
    ref = paperViews[i];
    result = ref.track(gray);
    if (!result && i) {
      ref = paperViews[paperCycle++ % i];
      result = ref.track(gray);
    }
  }
  // A healthy world map already tracks the camera without the page.
  // Count only eligible misses, so a new loss gets an immediate attempt.
  if (!allowRecovery) recoveryAttempts = 0;
  if (!result && allowRecovery && recoveryAttempts++ % 4 === 0) {
    ref = paper;
    result = ref.recoverPlane(gray);
  }
  if (!result) return null;
  recoveryAttempts = 0;
  const current = ref.last.clone().multiply(ref.base);
  const pose = result.pose;
  const score = (view) => {
    const a = view.firstPose.elements,
      b = pose.elements;
    return Math.max(
      Math.hypot(a[12] / a[14] - b[12] / b[14], a[13] / a[14] - b[13] / b[14]) /
        0.14,
      new T.Quaternion()
        .setFromRotationMatrix(view.firstPose)
        .angleTo(new T.Quaternion().setFromRotationMatrix(pose)) / 0.18,
      Math.abs(Math.log(a[14] / b[14])) / 0.14,
    );
  };
  for (const view of [paper, ...paperViews]) {
    if (view !== ref) {
      view.last = current.clone().multiply(view.base.clone().invert());
      view.lastPose = pose.clone();
    }
  }
  if (ref !== paper) {
    paperViews.splice(paperViews.indexOf(ref), 1);
    paperViews.push(ref);
  }
  if (
    !result.local &&
    result.points.length >= 20 &&
    (ref.depthSteps || 0) < 14 &&
    score(paper) > 1 &&
    paperViews.every((v) => score(v) > 1)
  ) {
    const next = new paper.constructor(wasm, paper.w, paper.h, paper.f);
    if (next.lock(gray, pose, target, ratio, true)) {
      next.depthSteps = (ref.depthSteps || 0) + 1;
      paperViews.push(next);
      if (paperViews.length > 6) paperViews.shift().clear();
    }
  }
  return result;
}
function predict(delta) {
  // Camera motion is inverse scene motion. Device coordinates match the
  // portrait rear camera in GL space. No long-term integration of acceleration.
  const rotation = new T.Quaternion().fromArray(delta.q).invert();
  const p = new T.Vector3().fromArray(delta.p).divideScalar(target.width);
  const pred = new T.Matrix4().makeRotationFromQuaternion(rotation);
  pred
    .multiply(new T.Matrix4().makeTranslation(-p.x, -p.y, -p.z))
    .multiply(prev);
  const e = pred.elements;
  const plane = new T.Matrix3().set(
    e[0],
    e[4],
    e[12],
    e[1],
    e[5],
    e[13],
    -e[2],
    -e[6],
    -e[14],
  );
  const H = table.Kinv.clone()
    .invert()
    .multiply(plane)
    .multiply(table.base.clone().invert());
  return { H, pred };
}
let gap = 0;
let scratch, lastHeading, lastGood;
function noDetail(gray) {
  // Reject only almost uniform frames. Sample away from the camera border.
  let lo = 255,
    hi = 0;
  for (let y = 12; y < 628; y += 7)
    for (let x = 12; x < 468; x += 7) {
      const c = gray[y * 480 + x];
      lo = Math.min(lo, c);
      hi = Math.max(hi, c);
      if (hi - lo > 5) return false;
    }
  return true;
}

function gapPose(d) {
  if (
    !space?.ready ||
    !motionTrack?.inv ||
    motionTrack.clock !== d.clock ||
    d.map !== map
  )
    return null;
  const bridged = vio.bridge(d.samples, d.time, d.clock);
  if (bridged) return bridged;
  const delta = vio.delta(d.samples, motionTrack.time, d.time);
  const turn =
    d.heading && lastHeading?.kind === d.heading.kind
      ? new T.Quaternion()
          .fromArray(lastHeading.q)
          .invert()
          .multiply(new T.Quaternion().fromArray(d.heading.q))
      : null;
  return motionTrack.predict(d.time, d.clock, delta, turn);
}
function processFrame(d) {
  const { time, rgba } = d;
  if (!d.paper && sensorAngle !== d.sensorAngle) {
    sensorAngle = d.sensorAngle;
    if (vio && motionTrack && space) {
      vio = new WindowVIO(wasm, target.width);
      motionTrack.inv = null;
      lastHeading = null;
      space.originHeading = null;
    }
  }
  if (rgba && scratch?.length !== rgba.length / 4)
    scratch = new Uint8Array(rgba.length / 4);
  const gray = rgba ? scratch : d.gray;
  if (rgba)
    for (let i = 0, j = 0; i < gray.length; i++, j += 4)
      gray[i] = (77 * rgba[j] + 150 * rgba[j + 1] + 29 * rgba[j + 2]) >> 8;
  if (!d.lock && !d.seed && gray.length === 480 * 640 && noDetail(gray)) {
    if (!d.paper) {
      misses++;
      table.lost = true;
    }
    return {
      ok: false,
      flat: true,
      prediction: d.paper ? null : gapPose(d),
      n: 0,
      weak: table.weak,
      cloud: space?.cloud.size || 0,
    };
  }
  if (d.paper) {
    if (d.seed) {
      for (const ref of paperViews) ref.clear();
      paperViews = [];
      paperCycle = 0;
      recoveryAttempts = 0;
      const ok = paper.lock(
        gray,
        new T.Matrix4().fromArray(d.seed),
        target,
        ratio,
        true,
      );
      if (ok) {
        gap = 0;
        tries = 0;
      }
      return { ok };
    }
    const r = trackPlane(gray);
    return {
      ok: !!r,
      pose: r?.pose?.elements,
      local: r?.local,
      n: r?.points?.length || 0,
    };
  }
  if (d.lock) {
    map = d.map;
    prev = new T.Matrix4().fromArray(d.lock);
    clock = d.clock;
    lastTime = time;
    misses = 0;
    lastHeading = d.heading;
    lastGood = time;
    space = new Space(prev);
    space.aspect = ratio;
    detached = false;
    space.originHeading = d.heading;
    space.originTime = time;
    space.originClock = clock;
    motionTrack = new ShortMotion(target.width);
    vio = new WindowVIO(wasm, target.width);
    tries = 0;
    gap = 0;

    const ok = table.lock(gray, prev, target, ratio);
    table.restoreChecks = 0;
    table.atlas.begin();
    return { ok, weak: !ok || table.weak, n: ok ? table.seeds.length : 0 };
  }
  if (map !== d.map || !table.ref) throw Error("请重新锁定桌面");
  if (clock !== d.clock || time <= lastTime || time - lastTime > 500)
    vio = new WindowVIO(wasm, target.width);
  const delta =
    !misses && clock === d.clock && vio.delta(d.samples, lastTime, time);
  const sameClock = clock === d.clock;
  clock = d.clock;
  lastTime = time;
  const prediction = delta ? predict(delta) : null;
  // Keep the outside-scene map independent of paper motion. Only use
  // trusted live target poses for the short initialization baseline.
  let measured = d.measured ? new T.Matrix4().fromArray(d.measured) : null;
  // Continue observing the card after mapping. Never feed its motion into a ready map.
  const verify = misses > 0 || gap < 3 || ++tries % 6 === 0;
  let cardTrack;
  if (!measured && paper.ref && verify) {
    cardTrack = trackPlane(gray, !space.ready || misses > 0);
    measured = cardTrack?.pose || null;
    if (!measured) {
      gap++;
      if (gap >= 3) detached = true;
    } else gap = 0;
  }
  // After initialization the print may move. Its observations only mask
  // the print and provide an initial triangulation baseline.
  space.gyro = null;
  space.turn = null;
  const origin = space.originHeading;
  if (
    !space.ready &&
    d.learn &&
    (!measured || detached) &&
    origin &&
    d.heading?.kind === origin.kind &&
    d.clock === space.originClock &&
    time > space.originTime &&
    time - space.originTime < 6000 &&
    Math.abs(origin.time - space.originTime) < 35 &&
    Math.abs(d.heading.time - time) < 35
  ) {
    const turn = new T.Quaternion()
      .fromArray(d.heading.q)
      .invert()
      .multiply(new T.Quaternion().fromArray(origin.q));
    if (turn.angleTo(new T.Quaternion()) < 0.5) space.turn = turn;
  }
  const dt = time - lastGood;
  if (
    sameClock &&
    !misses &&
    dt > 0 &&
    dt <= 125 &&
    lastHeading?.kind === d.heading?.kind &&
    d.heading &&
    d.heading.time > lastHeading.time &&
    Math.abs(d.heading.time - time) < 35 &&
    Math.abs(lastHeading.time - lastGood) < 35 &&
    !prediction
  ) {
    const q = new T.Quaternion()
      .fromArray(d.heading.q)
      .invert()
      .multiply(new T.Quaternion().fromArray(lastHeading.q));
    if (q.angleTo(new T.Quaternion()) < 0.32)
      space.gyro = {
        q: q
          .multiply(new T.Quaternion().setFromRotationMatrix(prev))
          .normalize(),
        sigma: 0.012,
      };
  }
  if (prediction && dt <= 125)
    space.gyro = {
      q: new T.Quaternion().setFromRotationMatrix(prediction.pred).normalize(),
      sigma: d.clock === "采集" ? 0.004 : 0.008,
    };
  let guess = prediction;
  if (
    misses &&
    misses % 2 &&
    d.heading &&
    d.heading.kind === lastHeading?.kind &&
    time - lastGood < 10000
  ) {
    const q = new T.Quaternion()
      .fromArray(lastHeading.q)
      .invert()
      .multiply(new T.Quaternion().fromArray(d.heading.q));
    if (q.angleTo(new T.Quaternion()) < 1.25)
      guess = predict({ q: q.toArray(), p: [0, 0, 0] });
  }
  const result = table.track(
    gray,
    guess?.H,
    space,
    guess?.pred,
    space.ready || ((d.measured || (d.learn && !detached)) && !cardTrack?.local)
      ? measured
      : null,
  );
  if (!result) {
    if (measured && !space.ready) gap = 0;
    if (misses % 4 === 3) {
      table.last.identity();
      // Alternate the lock view and the last verified viewpoint on loss.
      space.last = misses % 8 === 3 ? space.first.clone() : prev.clone();
    }

    misses++;
    return {
      ok: false,
      prediction: gapPose(d),
      local: cardTrack?.local,
      cardPoints: cardTrack?.points.length || 0,
      n: 0,
      paperMiss: !!paper.ref && verify && !measured,
      blocked: table.blocked,
      cloud: space.cloud.size,
      measured: measured?.elements,
    };
  }
  const { pose, points } = result;
  if (
    result.spatial &&
    !table.atlas.frames.length &&
    result.landmarks.length >= 32
  ) {
    const ref = [];
    for (const [id, p] of space.cloud) {
      const xy = table.seeds[table.ids ? table.ids.indexOf(id) : id];
      if (xy) ref.push([...xy, p]);
    }
    table.atlas.add(table.ref.data, space.first, ref, space);
  }
  if (measured) gap = 0;
  if (result.loop || result.restored || misses || !result.spatial) {
    vio.clear();
    motionTrack.inv = null;
  }
  const joint = result.spatial && vio.observe(result, d, delta);
  if (joint) space.last = pose.clone();
  const mode = joint ? "滑窗 VIO" : result.fused ? "视觉+惯性联合求解" : "视觉";
  lastHeading = d.heading;
  if (result.spatial)
    motionTrack.observe(pose, time, d.clock, result.rms, points.length);
  else motionTrack.inv = null;
  if (joint && vio.nodes.length >= 4) {
    const v = vio.nodes.at(-1).v;
    if (v.length() < 2.2)
      motionTrack.velocity.lerp(v.clone().divideScalar(target.width), 0.7);
  }
  lastGood = time;
  prev = pose;
  misses = 0;
  return {
    ok: true,
    fused: !!(joint || result.fused),
    vio: vio.stats(),
    loops: table.graph.count,
    estimatedScale: !!space.estimatedScale,
    local: cardTrack?.local,
    cardPoints: cardTrack?.points.length,
    views: table.views.length + 1,
    paperMiss: !!paper.ref && verify && !measured,
    pose: pose.elements,
    weak: table.weak,
    spatial: !!result.spatial,
    cloud: space.cloud.size,
    rms: result.rms,
    measured: measured?.elements,
    n: points.length,
    mode,
    blocked: table.blocked,
  };
}
let readback;
self.onmessage = async ({ data: d }) => {
  const tag = { id: d.id, map: d.map, time: d.time, clock: d.clock };
  try {
    if (d.lens) {
      const { fitLens } = await import("./lens.js?v=95");
      self.postMessage({ ...tag, lens: fitLens(d.lens.frames, d.lens.model) });
      return;
    }
    if (d.archiveControl) {
      if (d.archiveControl.id) void table.atlas.enable(d.archiveControl.id);
      else {
        table.atlas.stop();
        table.atlas.status = "内存";
        table.atlas.archive = [];
      }
      return;
    }
    if (d.init) {
      await init(d.init);
      try {
        readback = new OffscreenCanvas(d.init.w, d.init.h).getContext("2d", {
          willReadFrequently: true,
        });
      } catch {}
      self.postMessage({ ...tag, ready: true, bitmapSupport: !!readback });
      return;
    }
    if (d.image) {
      try {
        readback.drawImage(d.image, 0, 0);
        d.rgba = readback.getImageData(
          0,
          0,
          d.image.width,
          d.image.height,
        ).data;
      } catch {
        self.postMessage({ ...tag, retry: true });
        return;
      } finally {
        d.image.close();
      }
    }
    self.postMessage({
      ...tag,
      ...processFrame(d),
      atlas: {
        count: table.atlas.frames.length,
        status: table.atlas.status,
        recoveries: table.atlas.recoveries,
      },
    });
  } catch (e) {
    self.postMessage({ ...tag, error: String(e.message || e) });
  }
};
