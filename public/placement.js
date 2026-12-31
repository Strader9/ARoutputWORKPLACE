import { Matrix4, Vector3, Quaternion, Box3, Euler } from "./lib/three.js";
const position = (m) => new Vector3().setFromMatrixPosition(m);
const rotation = (m) => new Quaternion().setFromRotationMatrix(m).normalize();
function ramp(value, low, high) {
  const x = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return x * x * (3 - 2 * x);
}
function delta(a, b) {
  const p = position(a),
    q = position(b);
  return {
    px: Math.hypot(p.x / p.z - q.x / q.z, p.y / p.z - q.y / q.z) * 773,
    depth: Math.abs(p.z / q.z - 1),
    angle: rotation(a).angleTo(rotation(b)),
  };
}
export function compatiblePose(a, b) {
  if (!a || !b) return false;
  const d = delta(a, b);
  return d.px <= 42 && d.angle <= 0.16 && d.depth <= 0.1;
}
// A partial card can refine an agreeing map but must never relocate it.
export function cardObservation(
  card,
  mapped,
  { local, cardPoints, n, rms, spatial },
) {
  const weak = !!local || (cardPoints > 0 && cardPoints < 24);
  if (!weak || !mapped || !spatial || n < 24 || !(rms < 1.5)) return card;
  const d = delta(card, mapped);
  if (d.px > 14 || d.depth > 0.07 || d.angle > 0.15) return mapped;
  const weight = Math.min(
    0.45,
    Math.max(0.15, (cardPoints || 12) / (cardPoints + n || 90)),
  );
  return new Matrix4()
    .makeRotationFromQuaternion(rotation(mapped).slerp(rotation(card), weight))
    .setPosition(position(mapped).lerp(position(card), weight));
}
// Treat video timestamps as intervals, never as absolute sensor timestamps.
// When the callback is late, don't turn that scheduling delay into motion.
export class CameraCadence {
  constructor() {
    this.reset();
  }
  reset() {
    this.last = null;
    this.period = 1000 / 30;
    this.load = 0;
    this.buffer = false;
  }
  sample(now, stamp, media) {
    const prev = this.last;
    const dt =
      prev && Number.isFinite(media) && Number.isFinite(prev.media)
        ? media - prev.media
        : NaN;
    if (prev && now - prev.at > 500) this.reset();
    if (this.last && dt >= 5 && dt <= 180) {
      this.period += 0.2 * (Math.min(dt, this.period * 2) - this.period);
      const predicted = prev.time + dt;
      // Keep camera timestamps when available. A missing or backwards
      // sample gets a bounded interpolation on the callback clock.
      if (stamp.clock === "回调" || stamp.time <= prev.time) {
        const error = now - predicted;
        if (Math.abs(error) < 100)
          stamp = {
            time: Math.min(
              now,
              predicted + Math.max(-2, Math.min(2, error * 0.08)),
            ),
            clock: "回调",
          };
      }
    }
    if (this.last && stamp.time <= prev.time) return null;
    if (
      !Number.isFinite(dt) &&
      this.last &&
      now - prev.at > 5 &&
      now - prev.at < 180
    )
      this.period += 0.2 * (now - prev.at - this.period);
    this.last = { time: stamp.time, media, at: now };
    return stamp;
  }
  solved(cost) {
    const budget = Math.max(14, Math.min(44, this.period * 0.78));
    this.load = Math.max(
      0,
      Math.min(
        8,
        this.load + (cost > budget ? 1 : cost < budget * 0.7 ? -1 : 0),
      ),
    );
    if (this.load >= 4) this.buffer = true;
    else if (!this.load) this.buffer = false;
  }
  get limit() {
    return Math.max(16, Math.min(40, this.period * 1.1));
  }
}

export class Placement {
  constructor(object, camera) {
    this.center = new Box3().setFromObject(object).getCenter(new Vector3());
    this.camera = camera;
    this.clear();
  }
  // The GLB is authored with its back face on the XY plane. For fixed
  // image registration use its rest centre, in marker units, as the pivot.
  // Never derive it from a moving parent or animated geometry.
  fit(object, rest, anchor, scale, factor, centered) {
    const offset = rest
      .clone()
      .multiply(scale)
      .applyQuaternion(object.quaternion);
    this.center.copy(anchor);
    if (!centered) this.center.add(offset);
    object.position.copy(this.center).addScaledVector(offset, -factor);
    object.scale.copy(scale).multiplyScalar(factor);
  }
  clear() {
    this.fixed = null;
    this.origin = null;
    this.mapFromCard = new Matrix4();
    this.resetPrediction();
    this.last = null;
    this.recenter(null);
  }
  // CameraFromCard = CameraFromMap * MapFromCard. Only a simultaneous,
  // accepted pair can move this fallback anchor. Never calibrate from a prediction.
  registerCard(map, card) {
    if (
      this.paused ||
      !map ||
      !card ||
      !map.elements.every(Number.isFinite) ||
      map.elements[14] >= -0.05 ||
      Math.abs(map.determinant() - 1) > 0.05
    )
      return;
    // Do not bake a single noisy paper measurement into the fallback.
    this.mapFromCard.copy(map).invert().multiply(this.fixed);
  }
  fromMap(map) {
    return map && map.clone().multiply(this.mapFromCard);
  }
  resetPrediction() {
    this.predicting = false;
    this.quiet = false;
    this.suspect = null;
    this.solvePeriod = 40;
    this.lastSolve = null;
    this.travel = this.rangeRun = 0;
    this.dx = this.dy = this.dz = 0;
    this.pending = null;
    this.pendingHeading = this.pendingMotion = null;
    this.pendingGap = false;
    this.pendingAt = -Infinity;
    this.coasting = false;
    this.interval = 0;
    this.last = -Infinity;
    this.velocity = null;
    this.speedSample = null;
    this.clock = null;
    this.media = null;
    this.raw = null;
    this.accel = null;
    this.lastHeading = null;
    this.referenceMotion = this.currentMotion = null;
    this.translating = false;
    this.turned = false;
    this.paused = false;
    this.bridge = false;
    this.live = null;
  }
  // Only stable, widely distributed corners count. Zero residual *after*
  // gyro compensation can also mean the phone is actively rotating.
  stationary(motion, now) {
    return !!(
      this.referenceMotion &&
      motion?.epoch === this.referenceMotion.epoch &&
      motion.stillSince <= this.last &&
      motion.verifiedAt === now &&
      now - this.last >= 0 &&
      now - this.last < 900
    );
  }
  // A bounded grace interval covers two or three missed solves on slower
  // cameras. It cannot validate a long displacement or an old anchor.
  graceMs() {
    return Math.max(240, Math.min(420, this.solvePeriod * 3.25));
  }
  coast(now, heading, clock, media) {
    if (
      !this.fixed ||
      !Number.isFinite(this.last) ||
      clock !== this.clock ||
      now <= this.last ||
      now - this.last > 85
    )
      return;
    this.live = this.fixed;
    this.live = this.forFrame({ time: now, clock }, heading, media);
    this.coasting = this.bridge = true;
  }
  recenter(heading) {
    this.zero = heading?.q.clone();
    this.sensor = heading?.kind;
    this.yaw = 0;
    this.pitch = 0;
    this.orbitYaw = 0;
    this.orbitTime = heading?.time;
    this.relative = new Quaternion();
  }
  drag(dx, dy) {
    this.pitch = Math.max(-1.15, Math.min(1.15, this.pitch - dy * 0.007));
    this.yaw += dx * 0.007;
  }
  // Some cameras quantize or reset mediaTime. A duplicate must not turn
  // into a zero-duration update (which would bypass all smoothing).
  elapsed(now, media) {
    const dt = now - this.last;
    if (!Number.isFinite(media) || !Number.isFinite(this.media)) return dt;
    const video = media - this.media;
    return video > 0 && Math.abs(dt - video) < 100 ? video : dt;
  }
  // A blurred frame may have no optical flow during a whip pan. Use a
  // larger rotation only if an actual intermediate sensor sample supports
  // the same turn. Do not interpolate a missing sample to validate itself.
  cameraHeading(heading, samples) {
    const from = this.lastHeading;
    if (!from || heading?.kind !== from.kind || !samples?.length)
      return heading;
    const dt = heading.time - from.time;
    if (dt < 25 || dt > 145) return heading;
    const angle = from.q.angleTo(heading.q);
    if (angle < 0.18 || angle > Math.min(0.65, 0.008 * dt)) return heading;
    for (let i = samples.length - 1; i >= 0; i--) {
      const mid = samples[i],
        u = (mid.time - from.time) / dt;
      if (u < 0.25) break;
      if (u > 0.75 || mid.kind !== from.kind) continue;
      if (from.q.clone().slerp(heading.q, u).angleTo(mid.q) < angle * 0.18)
        return { ...heading, turnFrom: from.time };
    }
    return heading;
  }
  // A display prediction is disposable. Never feed it back into the map.
  forFrame(stamp, heading, media, motion = this.currentMotion) {
    if (this.fixed && this.stationary(motion, stamp.time)) return this.fixed;
    if (this.coasting && !this.predicting && stamp.time > this.lastSolve)
      return this.reproject(heading, stamp.time, motion) ?? this.live;
    if (this.bridge && !this.predicting && !this.coasting)
      return this.reproject(heading, stamp.time, motion) ?? this.live;
    const age = this.elapsed(stamp.time, media);
    // A slow detection may span several preview frames. Do not extrapolate
    // translation across that delay, but keep the measured rotation current.
    if (
      this.live &&
      age > (this.predicting ? 320 : 125) &&
      stamp.clock === this.clock
    )
      return this.reproject(heading, stamp.time, motion) ?? this.live;
    if (
      !this.live ||
      this.bridge ||
      stamp.clock !== this.clock ||
      age <= 0 ||
      age > 125
    )
      return this.live;
    const result = this.live.clone();
    if (this.velocity) {
      const p = position(result);
      p.add(
        this.velocity
          .clone()
          .multiplyScalar(Math.min(age, 78))
          .clampLength(0, -p.z * 0.038),
      );
      if (this.accel && age < 90)
        p.addScaledVector(this.accel, 0.5 * age * (age + this.interval));
      result.setPosition(p);
    }
    // The worker can trail the displayed camera by several frames. Trust a
    // continuous set of well-spread, reversible matches more than velocity
    // when the user stops or reverses direction. Only correct the display.
    const measured =
      this.referenceMotion &&
      motion?.epoch === this.referenceMotion.epoch &&
      motion.strongSince <= this.last &&
      motion.verifiedAt === stamp.time;
    if (
      heading?.turnFrom !== undefined &&
      heading.turnFrom === this.lastHeading?.time
    )
      return this.reproject(heading, stamp.time, motion) ?? result;
    const q = this.turn(heading, measured ? 0.42 : 0.18);
    if (q) {
      const gain = this.quiet
        ? ramp(q.angleTo(new Quaternion()), 0.004, 0.013)
        : 1;
      if (gain)
        result.premultiply(
          new Matrix4().makeRotationFromQuaternion(
            gain === 1 ? q : new Quaternion().slerp(q, gain),
          ),
        );
    }
    if (measured && motion.lastTravel > this.last) {
      const shift = motion.offset.clone().sub(this.referenceMotion.offset);
      if (heading) shift.applyQuaternion(heading.q.clone().invert());
      const distance = shift.length();
      if (distance < 0.32 && distance > 0.003) {
        const p = position(result);
        const target = position(this.live);
        if (q) target.applyQuaternion(q);
        target.addScaledVector(shift, -this.live.elements[14]);
        // Keep independently measured range. Do not add screen velocity
        // to the displacement that was already measured in the image.
        if (target.z < -0.05 && p.z < -0.05) {
          target.multiplyScalar(p.z / target.z);
          result.setPosition(p.lerp(target, ramp(distance * 773, 2.5, 8)));
        }
      }
    }
    return result;
  }
  turn(heading, limit = 0.18) {
    const prev = this.lastHeading;
    if (
      !prev ||
      heading?.kind !== prev.kind ||
      heading.time <= prev.time ||
      heading.time - prev.time > 145
    )
      return null;
    const q = heading.q.clone().invert().multiply(prev.q);
    const angle = q.angleTo(new Quaternion());
    return angle > 0.0015 && angle < limit ? q : null;
  }
  // Camera(t) <- world <- camera(last visual) <- anchor. Rotate both
  // translation and basis, always starting at the last visual measurement.
  reproject(heading, now, motion = this.currentMotion) {
    const ref = this.lastHeading;
    if (!this.fixed) return null;
    if (this.stationary(motion, now)) return this.fixed;
    const rotationValid =
      ref &&
      heading?.kind === ref.kind &&
      heading.time >= ref.time &&
      Math.abs(now - heading.time) <= 160;
    const base = this.referenceMotion;
    const hasFlow =
      base &&
      motion?.epoch === base.epoch &&
      motion.lastTravel > this.last &&
      motion.lastGood > this.last &&
      now - motion.lastGood < 320;
    if (!rotationValid && !hasFlow) return null;
    const q = rotationValid
      ? heading.q.clone().invert().multiply(ref.q).normalize()
      : new Quaternion();
    const angle = q.angleTo(new Quaternion());
    if (!Number.isFinite(angle)) return null;
    if (angle > 0.025) this.turned = true;
    // A stationary gyro cannot establish lateral translation on a blank wall.
    if (!hasFlow && !this.turned && now - this.last > 500) return null;
    const gain = ramp(angle, 0.0015, 0.006);
    const projected = new Matrix4()
      .makeRotationFromQuaternion(
        gain === 1 ? q : new Quaternion().slerp(q, gain),
      )
      .multiply(this.fixed);
    if (base && motion?.epoch === base.epoch) {
      const delta = motion.offset.clone().sub(base.offset);
      if (heading) delta.applyQuaternion(heading.q.clone().invert());
      projected.setPosition(
        position(projected).addScaledVector(delta, -this.fixed.elements[14]),
      );
      this.translating = !!hasFlow && delta.length() > 0.003;
    }
    return projected;
  }
  // Image movement alone supplies neither distance nor a world reference.
  // Keep solving offscreen but don't display an unbounded dead-reckoning path.
  unverified(now) {
    const motion = this.currentMotion,
      base = this.referenceMotion;
    // A continuous chain of bidirectional corner matches supports a return
    // across the viewport. Edge-only shifts cannot certify that chain.
    if (this.live && this.stationary(motion, now)) return false;
    if (this.live && base && motion?.epoch === base.epoch) {
      const age = now - this.last;
      const travel = motion.offset.clone().sub(base.offset).length();
      if (
        this.turned &&
        this.lastHeading &&
        travel < 0.045 &&
        age < 8000 &&
        this.rotationFresh
      )
        return false;
      if (
        motion.chainStart <= this.last &&
        now - motion.verifiedAt < 160 &&
        (age < 2800 ||
          (motion.routeSince <= this.last && now - motion.confirmedAt < 520)) &&
        travel < 0.85
      )
        return false;
    }
    return (
      this.paused &&
      now - this.last > 480 &&
      this.currentMotion?.lastTravel > this.last
    );
  }
  // Compare two candidate observations in the SAME camera frame. A quick
  // downward pan can move a valid card by much more than 42 pixels.
  confirmCandidate(m, heading, motion) {
    if (compatiblePose(this.pending, m)) return true;
    if (!this.pending) return false;
    const expected = this.pending.clone();
    const prev = this.pendingHeading;
    if (prev && heading?.kind === prev.kind && heading.time > prev.time) {
      const q = heading.q.clone().invert().multiply(prev.q).normalize();
      expected.premultiply(new Matrix4().makeRotationFromQuaternion(q));
    }
    const base = this.pendingMotion;
    if (
      base &&
      motion?.epoch === base.epoch &&
      motion.lastGood > this.pendingAt
    ) {
      const shift = motion.offset.clone().sub(base.offset);
      if (heading) shift.applyQuaternion(heading.q.clone().invert());
      expected.setPosition(
        position(expected).addScaledVector(shift, -this.pending.elements[14]),
      );
    }
    return expected.elements[14] < -0.05 && compatiblePose(expected, m);
  }
  previewGap(predicted, now, clock, inertial = false) {
    const age = now - this.last;
    if (
      !this.fixed ||
      !this.paused ||
      this.clock !== clock ||
      !(age > 0 && age <= (inertial ? 320 : 200)) ||
      !predicted?.elements.every(Number.isFinite) ||
      predicted.elements[14] >= -0.05
    )
      return;
    if (this.stationary(this.currentMotion, now)) return;
    const d = delta(predicted, this.fixed);
    if (d.depth > 0.45 || d.angle > 0.95 || d.px > 350) return;
    this.live = predicted;
    this.bridge = this.predicting = true;
    this.coasting = age < 85;
  }
  observe(
    m,
    now,
    heading,
    tracked = false,
    clock = null,
    precise = false,
    media = null,
    allowTurn = false,
    motion = null,
  ) {
    if (
      this.lastSolve !== null &&
      now <= this.lastSolve &&
      clock === this.clock
    )
      return;
    const spacing = now - this.lastSolve;
    if (this.lastSolve !== null && spacing >= 8 && spacing <= 200)
      this.solvePeriod += 0.25 * (spacing - this.solvePeriod);
    this.lastSolve = now;
    this.currentMotion = motion;
    this.rotationFresh =
      !!heading &&
      heading.kind === this.lastHeading?.kind &&
      Math.abs(now - heading.time) < 160;
    this.translating = false;
    this.predicting = false;
    this.live = null;
    this.paused = true;
    this.bridge = false;
    this.coasting = false;
    // No clamping in image space: an anchored object may legitimately leave the frustum.
    if (!m || !m.elements.every(Number.isFinite) || m.elements[14] >= -0.05) {
      // Detection can run at a lower cadence than camera callbacks.
      if (now - this.pendingAt > 600) this.pending = null;
      if (allowTurn) this.coast(now, heading, clock, media);
      this.raw = this.velocity = this.accel = this.speedSample = null;
      if (!this.coasting && (allowTurn || now - this.last < 400)) {
        this.live = this.reproject(heading, now);
        this.bridge = !!this.live;
      }
      return;
    }
    if (!this.origin) {
      this.origin = m.clone();
      this.recenter(heading);
      this.pivot = this.center.clone().applyMatrix4(m);
    }
    if (!this.fixed) this.fixed = m.clone();
    const { px, depth, angle } = delta(m, this.fixed);
    const staticImage = this.stationary(motion, now);
    // If the camera pixels did not move, require a second consistent
    // observation before accepting a sudden change of distance or normal.
    if (
      staticImage &&
      !this.pending &&
      (px > 7 || depth > 0.04 || angle > 0.105)
    ) {
      const check =
        this.suspect &&
        now - this.suspect.time < 260 &&
        delta(m, this.suspect.pose);
      if (!check || check.px > 5 || check.depth > 0.025 || check.angle > 0.07) {
        this.suspect = { time: now, pose: m.clone() };
        this.live = this.fixed;
        this.coasting = this.bridge = true;
        this.raw = this.velocity = this.accel = this.speedSample = null;
        return;
      }
    }
    this.suspect = null;
    if (
      px > 90 ||
      depth > 0.32 ||
      angle > 0.45 ||
      (this.last !== null && now - this.last > 400)
    ) {
      const confirmed =
        now > this.pendingAt &&
        now - this.pendingAt <= (this.pendingGap ? 600 : 240) &&
        this.confirmCandidate(m, heading, motion);
      this.pending = m.clone();
      this.pendingHeading = heading;
      this.pendingMotion = motion;
      this.pendingGap = now - this.last > 400;
      this.pendingAt = now;
      if (!confirmed) {
        if (allowTurn) {
          this.coast(now, heading, clock, media);
          if (!this.coasting) {
            this.live = this.reproject(heading, now);
            this.bridge = !!this.live;
          }
        }
        this.raw = this.velocity = this.accel = this.speedSample = null;
        return;
      }
    }
    const dt = this.elapsed(now, media);
    this.media = media;
    const continuous =
      tracked &&
      this.clock === clock &&
      !this.pending &&
      dt > 5 &&
      dt < 160 &&
      px < 65 &&
      depth < 0.14;
    const old = this.raw ? this.raw.clone() : position(this.fixed),
      turn = this.turn(heading);
    if (turn) old.applyQuaternion(turn);
    const v = position(m)
      .sub(old)
      .divideScalar(dt || 1);
    const speed = (v.length() * dt * 773) / -m.elements[14];
    // Only extrapolate consistent translation. Remove measured rotation first.
    // A slow deliberate pan can be smaller than the static noise band.
    // Release that axis after three consecutive steps in the same direction.
    const lastRaw = this.raw;
    this.raw = position(m);
    if (continuous && lastRaw) {
      const dx = 773 * (this.raw.x / this.raw.z - lastRaw.x / lastRaw.z);
      const dy = 773 * (this.raw.y / this.raw.z - lastRaw.y / lastRaw.z);
      const dz = this.raw.z / lastRaw.z - 1;
      const len = Math.hypot(dx, dy);
      this.travel =
        len < 0.28
          ? 0
          : dx * this.dx + dy * this.dy >
              0.9 * len * Math.hypot(this.dx, this.dy)
            ? this.travel + 1
            : 1;
      this.rangeRun =
        Math.abs(dz) < 0.0015 ? 0 : dz * this.dz > 0 ? this.rangeRun + 1 : 1;
      this.dx = dx;
      this.dy = dy;
      this.dz = dz;
    } else this.travel = this.rangeRun = 0;
    const prev = this.speedSample;
    this.velocity =
      continuous &&
      speed > 1 &&
      prev &&
      prev.dot(v) > 0.62 * prev.length() * v.length()
        ? v.clone().lerp(prev, 0.18)
        : null;
    this.accel = null;
    if (precise && continuous && px < 1 && speed < 1.6) this.velocity = null;
    else if (precise && continuous) {
      if (
        speed > 1.6 ||
        (speed > 0.4 && prev && prev.dot(v) > 0.65 * v.length() * prev.length())
      )
        this.velocity = v.clone();
      if (prev && this.velocity && !turn && dt >= 20 && this.interval >= 20) {
        const dv = v.clone().sub(prev);
        if (
          this.interval / dt < 2 &&
          dt / this.interval < 2 &&
          (dv.length() * dt * 773) / -m.elements[14] < 2.5
        )
          this.accel = dv.multiplyScalar(1.5 / (dt + this.interval));
      }
    }
    // Depth noise can be much larger than lateral motion in camera units.
    // Do not let it trigger forward prediction on a stationary image.
    const gyroAngle = turn ? turn.angleTo(new Quaternion()) : 0;
    const steadyView =
      (staticImage &&
        px < 7 &&
        depth < 0.04 &&
        angle < 0.105 &&
        this.travel < 3 &&
        this.rangeRun < 3) ||
      (motion?.still &&
        this.travel < 3 &&
        this.rangeRun < 3 &&
        gyroAngle < 0.004 &&
        px < 9 &&
        depth < 0.045 &&
        angle < 0.16 &&
        dt > 0 &&
        dt < 200);
    // Small reversals on a near-stationary card are usually pose noise.
    // Open the filter immediately for measured turns or consistent travel.
    const still =
      !precise &&
      this.travel < 2 &&
      gyroAngle < 0.003 &&
      px < 6 &&
      depth < 0.035;
    const linear = Math.max(
      precise && this.travel >= 2 && px >= 1 ? 1 : this.travel >= 3 ? 0.82 : 0,
      still
        ? ramp(px, 2.5, 6)
        : ramp(px, precise ? 0.95 : 1.5, precise ? 1.95 : 4.5),
    );
    const zoom = Math.max(
      this.rangeRun >= 3 ? 0.78 : 0,
      still ? ramp(depth, 0.018, 0.035) : ramp(depth, 0.008, 0.029),
    );
    this.quiet =
      steadyView ||
      (px < (precise ? 1.05 : 2.3) && depth < 0.011 && gyroAngle < 0.006);
    if (steadyView || still || this.quiet || (linear === 0 && zoom === 0)) {
      this.velocity = this.accel = null;
    } else if (this.velocity && zoom < 1) {
      // Preserve projected XY velocity when damping a noisy Z component.
      const dz = this.velocity.z * (1 - zoom);
      this.velocity.x -= (dz * m.elements[12]) / m.elements[14];
      this.velocity.y -= (dz * m.elements[13]) / m.elements[14];
      this.velocity.z -= dz;
      if (this.accel) this.accel.z *= zoom;
    }
    this.interval = dt;
    this.speedSample = continuous && (precise || speed > 0.65) ? v : null;
    this.clock = clock;
    this.pending = null;
    this.last = now;
    this.lastHeading = heading;
    this.referenceMotion = motion;
    this.turned = false;
    this.paused = false;
    // Filter the image ray and range separately. Releasing the XY filter
    // during a pan must not release noisy pitch, roll or scale.
    const gap = dt <= 0 || dt > 600 || !Number.isFinite(dt);
    // Express the noise floor as a time constant. A 60 Hz phone must not
    // follow pose noise four times faster than one delivering 15 Hz.
    // Leave large, visually supported motion responsive at any cadence.
    const elapsed = Math.min(1, Math.max(8, dt) / 55);
    const gain = (floor, movement) => {
      if (gap) return 1;
      const base = 1 - Math.pow(1 - floor * (steadyView ? 0.32 : 1), elapsed);
      return steadyView ? base : base + (1 - base) * movement;
    };
    const a = gain(px < 0.22 ? 0 : 0.085, linear);
    const b = gain(depth < 0.001 ? 0 : 0.065, zoom);
    const angularGain = gain(
      angle < 0.004 ? 0 : 0.06,
      Math.max(
        still ? ramp(angle, 0.075, 0.19) : ramp(angle, 0.032, 0.102),
        ramp(gyroAngle, 0.005, 0.026) * ramp(angle, 0.008, 0.04),
      ),
    );
    const p = position(this.fixed),
      next = position(m);
    const z = p.z + (next.z - p.z) * b;
    p.set(
      z * (((1 - a) * p.x) / p.z + (a * next.x) / next.z),
      z * (((1 - a) * p.y) / p.z + (a * next.y) / next.z),
      z,
    );
    const q = rotation(this.fixed).slerp(rotation(m), angularGain);
    this.fixed.makeRotationFromQuaternion(q).setPosition(p);
    this.live = this.fixed;
  }
  pose(mode, heading) {
    if (mode !== "screen") return this.live;
    if (!this.origin) return null;
    let yawStep = 0;
    if (heading) {
      if (!this.zero || this.sensor !== heading.kind) {
        this.zero = heading.q.clone().multiply(this.relative.clone().invert());
        this.sensor = heading.kind;
      }
      // Both camera callbacks and animation frames request a pose. Consume
      // each device sample just once, independent of the display refresh rate.
      const dt = heading.time - this.orbitTime;
      if (!Number.isFinite(dt) || dt > 0) {
        yawStep = Number.isFinite(dt) ? Math.min(0.44, 0.009 * dt) : 0.22;
        const target = this.zero
          .clone()
          .invert()
          .multiply(heading.q)
          .normalize();
        const angle = this.relative.angleTo(target);
        const gain =
          !Number.isFinite(dt) || dt > 250
            ? 1
            : 1 - Math.exp(-dt / 65) * (1 - ramp(angle, 0.003, 0.038));
        if (angle > 0.0012) this.relative.slerp(target, gain).normalize();
        this.orbitTime = heading.time;
      }
    }
    // Orbit about the model's centre, not the paper origin. A positive phone
    // pitch rotates local +Y towards the viewer, exposing the upper surface.
    // Optical axis alone determines pan/elevation. Roll cannot change either.
    const axis = new Vector3(0, 0, 1).applyQuaternion(this.relative);
    const elevation = Math.asin(Math.max(-1, Math.min(1, -axis.y)));
    if (Math.abs(axis.y) < 0.975) {
      const desired = Math.atan2(axis.x, axis.z);
      const d = desired - this.orbitYaw;
      this.orbitYaw += Math.max(
        -yawStep,
        Math.min(yawStep, Math.atan2(Math.sin(d), Math.cos(d))),
      );
    }
    const pitch = Math.max(-1.13, Math.min(1.13, this.pitch + elevation));
    const q = new Quaternion().setFromEuler(
      new Euler(pitch, this.yaw + this.orbitYaw, 0, "XYZ"),
    );
    const p = this.pivot.clone().sub(this.center.clone().applyQuaternion(q));
    return new Matrix4().makeRotationFromQuaternion(q).setPosition(p);
  }
}

// A display-only fallback while the map or image detector is reacquiring.
// Measure scene motion on the camera stream, never on the composited AR view.
const W = 120,
  H = 160,
  focal = 80 / Math.tan(Math.PI / 8);
const median = (values) => values.sort((a, b) => a - b)[values.length >> 1];

function match(a, b, x, y, cx, cy, radius) {
  const src = y * W + x;
  let best = Infinity,
    bx,
    by;
  for (
    let v = Math.max(4, cy - radius);
    v <= Math.min(H - 5, cy + radius);
    v++
  ) {
    for (
      let u = Math.max(4, cx - radius);
      u <= Math.min(W - 5, cx + radius);
      u++
    ) {
      const dst = v * W + u;
      let error = 0;
      for (let j = -4 * W; j <= 4 * W && error < best; j += 2 * W) {
        for (let i = -4; i <= 4; i += 2)
          error += Math.abs(a[src + j + i] - b[dst + j + i]);
      }
      if (error < best) {
        best = error;
        bx = u;
        by = v;
      }
    }
  }
  if (best > 25 * 23) return null;
  return [bx, by, best];
}

// A monitor bezel has strong edges but few corners. Correlate signed
// gradients in independent strips, rejecting one-off and ambiguous matches.
function edgeTravel(a, b, horizontal) {
  const width = horizontal ? W : H,
    height = horizontal ? H : W;
  const step = horizontal ? 1 : W,
    row = horizontal ? W : 1;
  const votes = [];
  for (let y = 6; y < height - 6; y += 12) {
    const left = new Float32Array(width),
      right = new Float32Array(width);
    let energy = 0;
    for (let i = 2; i < width - 2; i++) {
      const k = y * row + i * step;
      for (let j = -4; j <= 4; j += 2) {
        const u = k + j * row;
        left[i] += (a[u + 2 * step] - a[u - 2 * step]) / 5;
        right[i] += (b[u + 2 * step] - b[u - 2 * step]) / 5;
      }
      energy += left[i] ** 2;
    }
    if (energy < 3000) continue;
    let peak = 0,
      shift = 0;
    const scores = [];
    for (let d = -28; d <= 28; d++) {
      let dot = 0,
        n = 0;
      for (
        let x = Math.max(2, 2 - d);
        x < Math.min(width - 2, width - 2 - d);
        x++
      ) {
        dot += left[x] * right[x + d];
        n += right[x + d] ** 2;
      }
      const score = (2 * dot) / (energy + n);
      scores.push(score);
      if (score > peak) {
        peak = score;
        shift = d;
      }
    }
    if (
      peak > 0.58 &&
      !scores.some((s, i) => Math.abs(i - 28 - shift) > 3 && s > peak - 0.08)
    )
      votes.push(shift);
  }
  if (votes.length < 3) return null;
  const center = median(votes);
  return votes.filter((v) => Math.abs(v - center) <= 2).length >=
    Math.max(3, votes.length * 0.55)
    ? center
    : null;
}
// One symmetric Lucas-Kanade refinement over a verified pair. Removing
// the local mean suppresses camera exposure changes. Reject edge-only fits.
function refine(a, b, p) {
  const [, , x, y, , u, v] = p;
  const i = y * W + x,
    j = v * W + u;
  let xx = 0,
    xy = 0,
    yy = 0,
    xe = 0,
    ye = 0,
    sx = 0,
    sy = 0,
    se = 0;
  for (let r = -3; r <= 3; r++)
    for (let c = -3; c <= 3; c++) {
      const k = i + r * W + c,
        l = j + r * W + c;
      const gx = (a[k + 1] - a[k - 1] + b[l + 1] - b[l - 1]) * 0.25;
      const gy = (a[k + W] - a[k - W] + b[l + W] - b[l - W]) * 0.25;
      const e = a[k] - b[l];
      xx += gx * gx;
      xy += gx * gy;
      yy += gy * gy;
      xe += gx * e;
      ye += gy * e;
      sx += gx;
      sy += gy;
      se += e;
    }
  xx -= (sx * sx) / 49;
  yy -= (sy * sy) / 49;
  xy -= (sx * sy) / 49;
  xe -= (sx * se) / 49;
  ye -= (sy * se) / 49;
  const det = xx * yy - xy * xy;
  if (det < 100 * (xx + yy) || det <= 0) return;
  const dx = (yy * xe - xy * ye) / det,
    dy = (xx * ye - xy * xe) / det;
  if (Math.abs(dx) <= 0.8 && Math.abs(dy) <= 0.8) {
    p[0] += dx;
    p[1] += dy;
  }
}
// Once a pan exceeds the small patch search radius, propose a displacement
// from two 30 x 40 images. A peak alone is never accepted as motion.
function wideShift(a, b, minimum = 0.48) {
  const small = (src) => {
    const dst = new Uint8Array(1200);
    let lo = 255,
      hi = 0;
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 30; x++) {
        let s = 0;
        const start = 4 * (y * W + x);
        for (let r = 0; r < 4; r++) {
          const i = start + r * W;
          s += src[i] + src[i + 1] + src[i + 2] + src[i + 3];
        }
        const v = s >> 4;
        dst[y * 30 + x] = v;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    return hi - lo >= 24 ? dst : null;
  };
  const ref = small(a);
  if (!ref) return null;
  const cur = small(b);
  if (!cur) return null;
  let best = minimum,
    bx,
    by;
  const scores = new Float32Array(25 * 33);
  for (let dy = -16; dy <= 16; dy++)
    for (let dx = -12; dx <= 12; dx++) {
      const x0 = Math.max(1, 1 - dx),
        x1 = Math.min(29, 29 - dx);
      const y0 = Math.max(1, 1 - dy),
        y1 = Math.min(39, 39 - dy);
      let n = 0,
        s = 0,
        t = 0,
        ss = 0,
        tt = 0,
        st = 0;
      for (let y = y0; y < y1; y += 2)
        for (let x = x0; x < x1; x += 2) {
          const i = y * 30 + x,
            u = ref[i],
            v = cur[i + dy * 30 + dx];
          // A specular highlight can move independently of the scene.
          if (u > 232 || v > 232) continue;
          s += u;
          t += v;
          ss += u * u;
          tt += v * v;
          st += u * v;
          n++;
        }
      if (n < 64) continue;
      const corr =
        (n * st - s * t) / Math.sqrt((n * ss - s * s) * (n * tt - t * t) + 1);
      scores[(dy + 16) * 25 + dx + 12] = corr;
      if (corr > best) {
        best = corr;
        bx = dx;
        by = dy;
      }
    }
  if (bx === undefined) return null;
  for (let i = 0; i < scores.length; i++)
    if (
      scores[i] > best - 0.08 &&
      (Math.abs((i % 25) - 12 - bx) > 1 ||
        Math.abs(Math.floor(i / 25) - 16 - by) > 1)
    )
      return null;
  return [bx * 4, by * 4];
}
// Background re-entry must not be certified by similar artwork or a
// common footer. Exclude the whole projected print plus a patch margin.
function printBounds(pose, ratio) {
  if (!pose || !(ratio > 0)) return null;
  let left = W,
    top = H,
    right = 0,
    bottom = 0;
  for (const x of [-0.5, 0.5])
    for (const y of [-ratio / 2, ratio / 2]) {
      const p = new Vector3(x, y, 0).applyMatrix4(pose);
      if (p.z >= -0.05) return [0, 0, W, H];
      const u = W / 2 - (focal * p.x) / p.z,
        v = H / 2 + (focal * p.y) / p.z;
      left = Math.min(left, u - 5);
      top = Math.min(top, v - 5);
      right = Math.max(right, u + 5);
      bottom = Math.max(bottom, v + 5);
    }
  return [left, top, right, bottom];
}
function cornerShift(a, b, turn, hint = null, radius = 16, exclude = null) {
  const candidates = [];
  // Pick one textured corner per tile, so fine print cannot dominate.
  for (let y = 6; y < H - 13; y += 16)
    for (let x = 6; x < W - 13; x += 16) {
      let score = 0,
        X,
        Y;
      for (let j = y; j < Math.min(y + 16, H - 5); j += 2)
        for (let i = x; i < Math.min(x + 16, W - 5); i += 2) {
          if (
            exclude &&
            i >= exclude[0] &&
            i <= exclude[2] &&
            j >= exclude[1] &&
            j <= exclude[3]
          )
            continue;
          const k = j * W + i;
          const gx = Math.abs(a[k - 2] - a[k + 2]),
            gy = Math.abs(a[k - 2 * W] - a[k + 2 * W]);
          const s = Math.min(gx, gy) + 0.15 * Math.max(gx, gy);
          if (s > score) {
            score = s;
            X = i;
            Y = j;
          }
        }
      if (score > 18) candidates.push([X, Y, score]);
    }
  const shifts = [];
  for (const [x, y] of candidates.sort((a, b) => b[2] - a[2]).slice(0, 36)) {
    const ray = new Vector3(x - W / 2, H / 2 - y, -focal).applyQuaternion(turn);
    if (ray.z >= -1) continue;
    const u = W / 2 - (focal * ray.x) / ray.z,
      v = H / 2 + (focal * ray.y) / ray.z;
    const m = hint
      ? match(a, b, x, y, x + hint[0], y + hint[1], 5)
      : match(a, b, x, y, Math.round(u), Math.round(v), radius);
    if (!m) continue;
    const back = match(b, a, m[0], m[1], x, y, 5);
    if (!back || Math.hypot(back[0] - x, back[1] - y) > 1.5) continue;
    shifts.push([
      m[0] - u,
      m[1] - v,
      x,
      y,
      m[0] === x && m[1] === y,
      m[0],
      m[1],
    ]);
  }
  if (shifts.length < 5) return null;
  let best = [];
  for (const [dx, dy] of shifts) {
    const group = shifts.filter(
      ([x, y]) => (dx - x) ** 2 + (dy - y) ** 2 <= 2.5 ** 2,
    );
    if (group.length > best.length) best = group;
  }
  if (best.length < Math.max(5, shifts.length * 0.46)) return null;
  const span = (i) =>
    Math.max(...best.map((p) => p[i])) - Math.min(...best.map((p) => p[i]));
  if (span(2) < 22 || span(3) < 22) return null;
  for (const p of best) refine(a, b, p);
  const dx = median(best.map((p) => p[0])),
    dy = median(best.map((p) => p[1]));
  const shift = new Vector3(dx / focal, -dy / focal, 0);
  shift.support = best.length;
  shift.strong =
    best.length >= Math.max(8, shifts.length * 0.65) &&
    span(2) >= 35 &&
    span(3) >= 35;
  shift.stationary =
    best.length >= 8 && best.filter((p) => p[4]).length >= 0.75 * best.length;
  return shift;
}

// Match short exposure steps on the motion pyramid before checking
// forward/backward consistency. Keep the original for the next pair.
function matchExposure(a, b, buffer) {
  let sa = 0,
    sb = 0,
    count = 0;
  for (let i = 0; i < a.length; i += 13) {
    if (a[i] > 244 || b[i] > 244) continue;
    sa += a[i];
    sb += b[i];
    count++;
  }
  if (
    count < 64 ||
    Math.abs(sa - sb) < count * 14 ||
    Math.min(sa, sb) < count * 32
  )
    return null;
  const darker = sa < sb ? a : b;
  const gain =
    (Math.max(sa, sb) - 10 * count) / (Math.min(sa, sb) - 10 * count);
  if (gain > 2.35) return null;
  const out = buffer ?? new Uint8ClampedArray(a.length);
  for (let i = 0; i < a.length; i++) out[i] = (darker[i] - 10) * gain + 10;
  return sa < sb ? [out, b] : [a, out];
}
export function imageShift(a, b, turn, buffer, slow = false) {
  // Use a smaller window only after verified slow movement. Retry with
  // the full range if the narrow search has poor support or hits its edge.
  let local = slow ? cornerShift(a, b, turn, null, 5) : null;
  if (!local?.strong || local.length() * focal > 4)
    local = cornerShift(a, b, turn);
  if (!local) {
    const pair = matchExposure(a, b, buffer);
    if (pair) local = cornerShift(pair[0], pair[1], turn);
    if (!local) {
      const hint = wideShift(a, b, 0.4);
      if (hint) {
        let next = cornerShift(a, b, turn, hint);
        if (!next?.strong && pair)
          next = cornerShift(pair[0], pair[1], turn, hint);
        if (next?.strong && next.support >= 12) local = next;
      }
    }
  }
  if (local) local.verified = true;
  if (local?.strong || (local && local.length() * focal > 1.5)) return local;
  let changes = 0;
  for (let i = 0; i < a.length; i += 7)
    if (Math.abs(a[i] - b[i]) > 15) changes++;
  if (changes < 55) return local;
  const ray = new Vector3(0, 0, -1).applyQuaternion(turn);
  if (ray.z > -0.96) return local;
  const x = edgeTravel(a, b, true),
    y = edgeTravel(a, b, false);
  const result = local?.clone() ?? new Vector3();
  if (x !== null && Math.abs(x) >= 2) result.x = x / focal + ray.x / ray.z;
  if (y !== null && Math.abs(y) >= 2) result.y = -y / focal + ray.y / ray.z;
  if (local && result.distanceTo(local) * focal < 1.5) return local;
  return result.lengthSq() ? result : null;
}

export class PreviewMotion {
  constructor() {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    this.ctx = canvas.getContext("2d", { willReadFrequently: true });
    // Two bilinear 2x reductions preserve the whole 4x4 footprint instead
    // of sampling just the middle pixels of fine print on some browsers.
    const half = document.createElement("canvas");
    half.width = W * 2;
    half.height = H * 2;
    this.half = half.getContext("2d", { willReadFrequently: true });
    this.reset();
  }
  reset() {
    this.previous = null;
    this.stillSince = Infinity;
    this.strongSince = Infinity;
    this.chainStart = Infinity;
    this.verifiedAt = -Infinity;
    this.keys = [];
    this.confirmedAt = this.lastCheck = -Infinity;
    this.routeSince = Infinity;
    this.lastSearch = -Infinity;
    this.candidate = null;
    this.offset = new Vector3();
    this.lastGood = -Infinity;
    this.lastTravel = -Infinity;
    this.epoch = (this.epoch || 0) + 1;
  }
  // Keep a bounded trail of overlapping background views. On the way
  // back, measure against an older view rather than adding small errors
  // forever. These corrections affect preview motion only.
  revisit(gray, q, time, shift) {
    const keys = this.keys;
    if (!shift?.verified || this.chainStart > this.routeSince) {
      keys.length = 0;
      this.routeSince = time;
      this.confirmedAt = this.lastCheck = -Infinity;
    }
    let nearest = null,
      distance = Infinity;
    for (const key of keys) {
      const d = this.offset.distanceTo(key.offset) + q.angleTo(key.q);
      if (d < distance) {
        nearest = key;
        distance = d;
      }
    }
    if (!nearest || (distance > 0.115 && shift.strong && keys.length < 9)) {
      keys.push({ gray, q: q.clone(), offset: this.offset.clone(), time });
      return;
    }
    if (distance > 0.15 || time - nearest.time < 540 || !shift.strong) return;
    if (
      time - this.lastCheck < 190 &&
      (distance > 0.035 || shift.length() * focal < 3)
    )
      return;
    this.lastCheck = time;
    const turn = q.clone().invert().multiply(nearest.q);
    const expected = this.offset
      .clone()
      .sub(nearest.offset)
      .applyQuaternion(q.clone().invert());
    const ray = new Vector3(0, 0, -1).applyQuaternion(turn);
    const hint = [
      Math.round((expected.x - ray.x / ray.z) * focal),
      Math.round((-expected.y + ray.y / ray.z) * focal),
    ];
    const pair = matchExposure(nearest.gray, gray, this.exposure);
    const direct = cornerShift(
      pair?.[0] ?? nearest.gray,
      pair?.[1] ?? gray,
      turn,
      hint,
    );
    if (!direct?.strong || direct.distanceTo(expected) * focal > 4) return;
    const corrected = direct.clone().applyQuaternion(q).add(nearest.offset);
    if (this.offset.distanceTo(corrected) * focal > 0.14) {
      this.offset.copy(corrected);
      this.lastTravel = time;
    }
    this.confirmedAt = time;
  }
  // After losing overlap, only reconnect to the last accepted camera
  // observation. A second independent match must agree with the intervening
  // motion. Do not transfer this preview correction into the world map.
  reconnect(ref, gray, time, q, kind, shift, pose, ratio) {
    if (
      !ref?.view ||
      ref.epoch !== this.epoch ||
      ref.view.kind !== kind ||
      time - ref.view.time < 500 ||
      this.routeSince <= ref.view.time ||
      q.angleTo(ref.view.q) > 0.1
    )
      return;
    const candidate = this.candidate;
    if (!candidate && time - this.lastSearch < 200) return;
    this.lastSearch = time;
    this.candidate = null;
    const hint = wideShift(ref.view.gray, gray);
    if (!hint) return;
    const turn = q.clone().invert().multiply(ref.view.q);
    const pair = matchExposure(ref.view.gray, gray, this.exposure);
    const direct = cornerShift(
      pair?.[0] ?? ref.view.gray,
      pair?.[1] ?? gray,
      turn,
      hint,
      5,
      printBounds(pose, ratio),
    );
    if (!direct?.strong || direct.support < 12) return;
    const target = direct.applyQuaternion(q).add(ref.offset);
    const correction = target.clone().sub(this.offset);
    if (
      candidate?.ref !== ref ||
      !shift?.strong ||
      time - candidate.time > 380 ||
      correction.distanceTo(candidate.correction) * focal > 2
    ) {
      this.candidate = { ref, time, correction };
      return;
    }
    this.offset.copy(target);
    this.keys = [{ ...ref.view, offset: ref.offset.clone() }];
    this.routeSince = this.chainStart = ref.view.time;
    this.confirmedAt = this.lastTravel = this.lastGood = this.verifiedAt = time;
  }
  capture(canvas, time, heading, reference = null, pose = null, ratio = 0) {
    if (!this.ctx) return null;
    let pixels;
    try {
      if (this.half) this.half.drawImage(canvas, 0, 0, W * 2, H * 2);
      this.ctx.drawImage(this.half?.canvas ?? canvas, 0, 0, W, H);
      pixels = this.ctx.getImageData(0, 0, W, H).data;
    } catch (error) {
      // A failed optional readback must not stop the camera or map worker.
      console.warn("Preview motion unavailable", error);
      this.ctx = null;
      return null;
    }
    const gray = new Uint8Array(W * H);
    for (let i = 0; i < gray.length; i++)
      gray[i] =
        (pixels[i * 4] + 2 * pixels[i * 4 + 1] + pixels[i * 4 + 2]) >> 2;
    // Smooth only the small motion pyramid. Full-resolution tracking and
    // camera output remain untouched.
    const row = (this.filtered ??= new Uint8Array(W * H));
    for (let k = 1; k < gray.length - 1; k++)
      row[k] = (gray[k - 1] + 2 * gray[k] + gray[k + 1] + 2) >> 2;
    for (let k = W; k < gray.length - W; k++)
      gray[k] = (row[k - W] + 2 * row[k] + row[k + W] + 2) >> 2;
    const prev = this.previous;
    const q = heading?.q ?? new Quaternion();
    let shift = null;
    if (
      prev &&
      time > prev.time &&
      time - prev.time < 380 &&
      prev.kind === heading?.kind
    ) {
      const turn = q.clone().invert().multiply(prev.q);
      shift = imageShift(
        prev.gray,
        gray,
        turn,
        (this.exposure ??= new Uint8ClampedArray(W * H)),
        prev.slow,
      );
      if (time - prev.time >= 220 && !shift?.strong) shift = null;
      if (shift) {
        this.lastGood = time;
        // Express translation in a common orientation, in units of anchor depth.
        if (shift.length() * focal > 0.55) {
          this.lastTravel = time;
          this.offset.add(shift.clone().applyQuaternion(q));
        }
      }
    }
    this.strongSince =
      shift?.verified && shift.strong
        ? Math.min(prev.time, this.strongSince)
        : Infinity;
    this.stillSince =
      shift?.verified && shift.stationary
        ? Math.min(prev.time, this.stillSince)
        : Infinity;
    if (shift?.verified) {
      if (
        this.verifiedAt !== prev.time ||
        (time - this.verifiedAt > 180 && !shift.strong)
      )
        this.chainStart = prev.time;
      this.verifiedAt = time;
    }
    this.revisit(gray, q, time, shift);
    this.reconnect(reference, gray, time, q, heading?.kind, shift, pose, ratio);
    this.previous = {
      gray,
      q,
      time,
      kind: heading?.kind,
      slow: !!shift?.strong && shift.length() * focal < 3,
    };
    return {
      view: this.previous,
      confirmedAt: this.confirmedAt,
      routeSince: this.routeSince,
      chainStart: this.chainStart,
      stillSince: this.stillSince,
      strongSince: this.strongSince,
      verifiedAt: this.verifiedAt,
      epoch: this.epoch,
      offset: this.offset.clone(),
      lastGood: this.lastGood,
      lastTravel: this.lastTravel,
      still: !!shift?.stationary,
    };
  }
}
