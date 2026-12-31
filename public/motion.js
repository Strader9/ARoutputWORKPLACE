import { Matrix4, Quaternion, Vector3, Euler } from "./lib/three.js";

// A scalar-covariance Kalman velocity estimate in the map coordinate system.
// Only verified spatial poses update it. Never integrate a display prediction
// back into a keyframe, and never double-integrate raw acceleration indefinitely.
export class ShortMotion {
  constructor(width) {
    this.width = width;
    this.velocity = new Vector3();
    this.count = 0;
  }
  observe(pose, time, clock, rms, n) {
    const inv = pose.clone().invert(),
      center = new Vector3().setFromMatrixPosition(inv);
    const dt = (time - this.time) / 1000;
    if (!(rms < 1.5 && n >= 21 && Number.isFinite(time))) {
      this.count = 0;
      this.inv = null;
      return;
    }
    if (this.inv && clock === this.clock && dt > 0.005 && dt <= 0.15) {
      const v = center.clone().sub(this.center).divideScalar(dt);
      const diff = v.distanceTo(this.velocity);
      if (v.length() * this.width > 2.5 || diff * this.width > 0.65) {
        this.count = 0;
      }
      if (!this.count) {
        this.velocity.copy(v);
        this.variance = 0.3;
      } else {
        const noise =
          ((Math.max(0.3, rms) * Math.abs(pose.elements[14])) / (773 * dt)) **
          2;
        this.variance += (dt * 3) ** 2;
        const gain = this.variance / (this.variance + noise);
        this.velocity.lerp(v, gain);
        this.variance *= 1 - gain;
      }
      this.count++;
    } else this.count = 0;
    Object.assign(this, { inv, center, time, clock });
  }
  predict(time, clock, delta, relative) {
    const age = time - this.time;
    if (
      !this.inv ||
      clock !== this.clock ||
      this.count < 3 ||
      age <= 0 ||
      age > 200
    )
      return null;
    const turn = delta ? new Quaternion().fromArray(delta.q) : relative;
    if (!turn && age > 120) return null;
    const dt = Math.min(age, 120) / 1000 + Math.max(0, age - 120) / 2000;
    const shift = this.velocity.clone().multiplyScalar(dt);
    if (this.velocity.length() * this.width < 0.025) shift.set(0, 0, 0);
    if (delta?.linear) {
      const accel = new Vector3()
        .fromArray(delta.p)
        .clampLength(0, 0.5 * 3 * dt * dt);
      shift.add(
        accel
          .applyQuaternion(new Quaternion().setFromRotationMatrix(this.inv))
          .divideScalar(this.width),
      );
    }
    if (!turn && !shift.lengthSq()) return null;
    const estimate = this.inv.clone();
    if (turn) {
      if (
        !Number.isFinite(turn.lengthSq()) ||
        turn.angleTo(new Quaternion()) > 0.95
      )
        return null;
      estimate.multiply(new Matrix4().makeRotationFromQuaternion(turn));
    }
    estimate.setPosition(
      shift.clampLength(0, 0.12 / this.width).add(this.center),
    );
    return estimate.invert().elements;
  }
}
// One clock for browser events and frame callbacks. No arrival-time substitution for missing IMU samples.
const rad = Math.PI / 180;
export function stamp(t) {
  return t > 1e12 ? t - performance.timeOrigin : t;
}
export function frameTime(now, meta) {
  const capture = stamp(meta?.captureTime);
  if (Number.isFinite(capture) && capture <= now + 2 && capture >= now - 300)
    return { time: capture, clock: "采集" };
  return { time: now, clock: "回调" };
}
export class Sensors {
  samples = [];
  gyroPose = new Quaternion();
  gyroTime = -Infinity;
  attitude = null;
  orientations = [];
  rotations = [];
  // Interpolate observations bracketing exposure. Never pair a delayed
  // camera frame with a newer attitude just because the worker was busy.
  at(time) {
    for (const list of [this.orientations, this.rotations]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const a = list[i];
        if (a.time > time) continue;
        const b = list[i + 1];
        if (b && b.time - a.time <= 125) {
          const t = (time - a.time) / (b.time - a.time);
          return { time, kind: a.kind, q: a.q.clone().slerp(b.q, t) };
        }
        if (time - a.time <= 85) return a;
        break;
      }
    }
    return null;
  }
  onOrientation = (e) => {
    const time = stamp(e.timeStamp);
    if (
      ![time, e.alpha, e.beta, e.gamma].every(Number.isFinite) ||
      Math.abs(performance.now() - time) > 500
    )
      return;
    const angle = (screen.orientation?.angle ?? window.orientation ?? 0) * rad;
    const q = new Quaternion().setFromEuler(
      new Euler(e.beta * rad, e.gamma * rad, e.alpha * rad, "ZXY"),
    );
    q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -angle));
    if (this.attitude && time <= this.attitude.time) return;
    this.attitude = { kind: "设备姿态", time, q };
    this.orientations.push(this.attitude);
    if (this.orientations.length > 96) this.orientations.shift();
  };
  heading(now = performance.now()) {
    if (this.attitude && now - this.attitude.time < 350) return this.attitude;
    if (now - this.gyroTime < 260)
      return { kind: "陀螺仪", time: this.gyroTime, q: this.gyroPose.clone() };
    return null;
  }
  onMotion = (e) => {
    const r = e.rotationRate,
      a = e.acceleration,
      time = stamp(e.timeStamp);
    if (
      !r ||
      ![time, r.beta, r.gamma, r.alpha].every(Number.isFinite) ||
      Math.abs(performance.now() - time) > 500
    )
      return;
    const angle = (screen.orientation?.angle ?? window.orientation ?? 0) * rad,
      c = Math.cos(angle),
      s = Math.sin(angle);
    if (this.sensorAngle !== undefined && angle !== this.sensorAngle) {
      this.samples = [];
      this.gyroTime = -Infinity;
      this.gyroPose.identity();
      this.rotations = [];
      this.orientations = [];
      this.attitude = null;
    }
    this.sensorAngle = angle;
    const rotate = (x, y, z) => [x * c + y * s, y * c - x * s, z];
    const gyro = rotate(r.beta * rad, r.gamma * rad, r.alpha * rad);
    const acc =
      a && [a.x, a.y, a.z].every(Number.isFinite)
        ? rotate(a.x, a.y, a.z)
        : null;
    if (
      Math.hypot(...gyro) > 15 ||
      time <= (this.samples[this.samples.length - 1]?.time ?? -1)
    )
      return;
    const dt = (time - this.gyroTime) / 1000;
    if (dt > 0 && dt < 0.15) {
      const axis = new Vector3(...gyro),
        speed = axis.length();
      if (speed > 0.009)
        this.gyroPose
          .multiply(
            new Quaternion().setFromAxisAngle(axis.normalize(), speed * dt),
          )
          .normalize();
    }
    this.gyroTime = time;
    this.rotations.push({ time, kind: "陀螺仪", q: this.gyroPose.clone() });
    if (this.rotations.length > 96) this.rotations.shift();
    this.samples.push({
      time,
      gyro,
      acc: acc && Math.hypot(...acc) < 30 ? acc : null,
    });
    if (this.samples.length > 160) this.samples.shift();
  };
  async start() {
    // Both permissions must be initiated in the original button gesture.
    const ask = async (api, type, handler) => {
      try {
        if (!api) return;
        if (
          api.requestPermission &&
          (await api.requestPermission()) !== "granted"
        )
          return;
        if (!this.closed) addEventListener(type, handler);
      } catch {}
    };
    await Promise.all([
      ask(window.DeviceMotionEvent, "devicemotion", this.onMotion),
      ask(
        window.DeviceOrientationEvent,
        "deviceorientation",
        this.onOrientation,
      ),
    ]);
  }
  stop() {
    removeEventListener("deviceorientation", this.onOrientation);
    this.closed = true;
    removeEventListener("devicemotion", this.onMotion);
    this.samples = [];
    this.attitude = null;
    this.gyroTime = -Infinity;
    this.orientations = [];
    this.rotations = [];
  }
}
// Integrate the intersection of each sample interval with the video interval.
// Reject gaps. Endpoint hold is limited to 24ms.
export function integrate(wasm, samples, start, end, calibration) {
  if (!(end > start && end - start <= (calibration?.bridge ? 320 : 160)))
    return null;
  const i = samples.findLastIndex
    ? samples.findLastIndex((v) => v.time <= start)
    : samples.reduce((a, v, j) => (v.time <= start ? j : a), -1);
  if (i < 0 || start - samples[i].time > 45) return null;
  const spans = [];
  for (let j = i; j < samples.length && samples[j].time < end; j++) {
    const a = samples[j],
      b = samples[j + 1],
      lo = Math.max(start, a.time),
      hi = Math.min(b?.time ?? end, end);
    if (b ? b.time - a.time > 55 : hi - a.time > 24) return null;
    if (hi <= lo) continue;
    const t = b ? ((lo + hi) / 2 - a.time) / (b.time - a.time) : 0;
    const mix = (k) => a[k].map((v, l) => (b ? v + (b[k][l] - v) * t : v));
    spans.push({
      dt: (hi - lo) / 1000,
      g: mix("gyro"),
      a: a.acc && (!b || b.acc) ? mix("acc") : null,
    });
  }
  if (!spans.length) return null;
  const linear = spans.every((s) => s.a);
  wasm.reset_delta();
  for (const { dt, g, a } of spans) {
    if (calibration) {
      const { axis, bg, ba } = calibration;
      new Vector3(...g).applyQuaternion(axis).sub(bg).toArray(g);
      if (a) new Vector3(...a).applyQuaternion(axis).sub(ba).toArray(a);
    }
    const count = Math.ceil(dt / 0.01);
    for (let j = 0; j < count; j++)
      wasm.increment(dt / count, ...g, ...(linear ? a : [0, 0, 0]));
  }
  const d = new Float64Array(wasm.memory.buffer, wasm.delta(), 10);
  return {
    q: Array.from(d.slice(0, 4)),
    p: Array.from(d.slice(4, 7)),
    v: Array.from(d.slice(7, 10)),
    startRate: spans[0].g,
    endRate: spans[spans.length - 1].g,
    linear,
    dt: (end - start) / 1000,
  };
}
