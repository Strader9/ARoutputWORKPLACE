import { project, Space, triangulate, F } from "./space.js?v=94";
import { LoopGraph } from "./loop-graph.js?v=95";
import { occlusion } from "./occlusion.js";
import { Quaternion, Matrix3, Matrix4, Vector3 } from "./lib/three.js";
const V = Vector3;
// A cheap retrieval hint only. Camera poses still require checked 3D inliers.
function thumbnail(data, w, h) {
  const a = new Float32Array(40 * 53);
  let mean = 0,
    ss = 0;
  for (let j = 0; j < 53; j++)
    for (let i = 0; i < 40; i++) {
      let n = 0;
      for (let y = 1; y < 12; y += 3)
        for (let x = 1; x < 12; x += 3)
          n += data[(j * 12 + y) * w + i * 12 + x];
      mean += a[j * 40 + i] = n / 16;
    }
  mean /= a.length;
  for (let i = 0; i < a.length; i++) {
    a[i] -= mean;
    ss += a[i] * a[i];
  }
  if (ss < a.length * 4) return null;
  const norm = 1 / Math.sqrt(ss);
  for (let i = 0; i < a.length; i++) a[i] *= norm;
  return a;
}
function retrieve(data, refs) {
  const { w, h } = refs[0];
  if (w !== 480 || h !== 640) return null;
  const live = thumbnail(data, w, h);
  if (!live) return null;
  let score = 0.19,
    best = null;
  for (const ref of refs) {
    if (ref.signature === undefined)
      ref.signature = thumbnail(ref.ref.data, w, h);
    if (!ref.signature) continue;
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -6; dx <= 6; dx++) {
        let dot = 0;
        const shift = dy * 40 + dx;
        for (let y = 4; y < 49; y++)
          for (let i = y * 40 + 6; i < y * 40 + 34; i++)
            dot += live[i + shift] * ref.signature[i];
        if (dot > score) {
          score = dot;
          best = { ref, dx: dx * 12, dy: dy * 12 };
        }
      }
  }
  return best;
}
function gray(frame, w, h) {
  return cv.matFromArray(h, w, cv.CV_8UC1, frame);
}
// Auto-exposure changes the brightness of the whole print when a bright
// background enters the camera. Compare the same visible portion in both
// views. Sampling the page on a grid keeps text and QR corners from
// dominating the estimate. Never modify the source frame or stored pixels.
function compensateExposure(view, cur, transform, projected) {
  const { w, h } = view;
  const { reference, live } = (view.histograms ??= {
    reference: new Uint16Array(256),
    live: new Uint16Array(256),
  });
  reference.fill(0);
  live.fill(0);
  const data = cur.data;
  let n = 0;
  function samplePlane(ceiling = null) {
    const grid = view.exposureGrid,
      m = transform.elements;
    for (let i = 0; i < grid.length; i += 3) {
      const x = grid[i],
        y = grid[i + 1];
      const d = x * m[2] + y * m[5] + m[8];
      const u = Math.round((x * m[0] + y * m[3] + m[6]) / d);
      const v = Math.round((x * m[1] + y * m[4] + m[7]) / d);
      if (!(u >= 2 && u < w - 2 && v >= 2 && v < h - 2)) continue;
      if (ceiling !== null) {
        if (
          !(u >= 5 && u < w - 5 && v >= 5 && v < h - 5) ||
          clippedPatch(data, w, u, v, ceiling)
        )
          continue;
      } else
        // Do not let a new specular highlight darken the unsaturated pixels.
        if (
          data[v * w + u] > grid[i + 2] + 28 &&
          u >= 5 &&
          u < w - 5 &&
          v >= 5 &&
          v < h - 5 &&
          clippedPatch(data, w, u, v)
        )
          continue;
      reference[grid[i + 2]]++;
      live[data[v * w + u]]++;
      n++;
    }
  }
  if (projected) {
    // A triangulated scene has no single page warp. Only sample around
    // projected landmarks, and leave geometric inlier checks unchanged.
    const pixels = view.ref.data;
    for (let i = 0; i < view.seeds.length; i++) {
      const [x, y] = view.seeds[i],
        u = Math.round(projected[2 * i]),
        v = Math.round(projected[2 * i + 1]);
      if (!(
        x >= 5 &&
        y >= 5 &&
        x < w - 5 &&
        y < h - 5 &&
        u >= 5 &&
        v >= 5 &&
        u < w - 5 &&
        v < h - 5
      ))
        continue;
      const a = Math.round(y) * w + Math.round(x),
        b = v * w + u;
      for (let row = -4; row <= 4; row += 4)
        for (let col = -4; col <= 4; col += 4) {
          const k = row * w + col;
          reference[pixels[a + k]]++;
          live[data[b + k]]++;
          n++;
        }
    }
  } else samplePlane();
  if (n < (projected ? 144 : 48)) return;
  const level = (hist, fraction) => {
    let remaining = n * fraction;
    for (let i = 0; i < 256; i++) if ((remaining -= hist[i]) <= 0) return i;
    return 255;
  };
  let a = level(reference, 0.78),
    b = level(live, 0.78);
  // An underexposed, blown-out patch can be mid-grey. If the upper tail
  // has collapsed, re-estimate from textured areas below the clipping level.
  if (
    !projected &&
    level(live, 0.98) - b < 9 &&
    level(reference, 0.98) - a > 19
  ) {
    reference.fill(0);
    live.fill(0);
    n = 0;
    samplePlane(b - 7);
    if (n < 48) return;
    a = level(reference, 0.78);
    b = level(live, 0.78);
  }
  if (Math.abs(a - b) < 17 || Math.min(a, b) < 54 || b - level(live, 0.08) < 10)
    return;
  const gain = (a - 10) / (b - 10);
  if (gain < 0.43 || gain > 2.35) return;
  cur.convertTo(cur, cv.CV_8U, gain, 10 * (1 - gain));
}
// Clipped highlights have a flat, bright centre even when auto-exposure
// makes them grey. A missing feature is not evidence of another print.
function clippedPatch(data, w, x, y, floor = 184) {
  const i = Math.round(y) * w + Math.round(x);
  const level = data[i];
  if (level < floor) return false;
  for (let j = -4 * w; j <= 4 * w; j += 4 * w)
    for (let k = -4; k <= 4; k += 4)
      if (Math.abs(data[i + j + k] - level) > 10) return false;
  return true;
}
// A local luminance residual keeps faint corners visible across exposure changes.
// Only run on sparse scenes; never enhance the displayed camera image.
let integral, stride;
function contrast(src, w, h) {
  const a = src.data,
    row = w + 1;
  if (stride !== row || integral.length !== row * (h + 1)) {
    integral = new Int32Array(row * (h + 1));
    stride = row;
  }
  // First row and first column stay zero. All other entries are overwritten.
  const sum = integral;
  for (let y = 0; y < h; y++) {
    let total = 0;
    for (let x = 0, i = y * w, j = y * row + 1; x < w; x++, i++, j++) {
      total += a[i];
      sum[j + row] = sum[j] + total;
    }
  }
  for (let y = 0; y < h; y++) {
    const top = Math.max(0, y - 9),
      bottom = Math.min(h, y + 10);
    for (let x = 0, i = y * w; x < w; x++, i++) {
      const left = Math.max(0, x - 9),
        right = Math.min(w, x + 10);
      const mean =
        (sum[bottom * row + right] -
          sum[bottom * row + left] -
          sum[top * row + right] +
          sum[top * row + left]) /
        ((bottom - top) * (right - left));
      const r = a[i] - mean;
      a[i] = Math.min(
        255,
        Math.max(
          0,
          128 +
            0.28 * (a[i] - 128) +
            4 * Math.sign(r) * Math.max(0, Math.abs(r) - 1.5),
        ),
      );
    }
  }
}
function spread(points, w, h, paper = false, weak = false) {
  if (paper) {
    if (points.length < 16) return false;
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const left = Math.min(...xs),
      right = Math.max(...xs),
      top = Math.min(...ys),
      bottom = Math.max(...ys);
    if (right - left < 58 || bottom - top < 58) return false;
    // A visible card need not straddle the optical centre.
    w = left + right;
    h = top + bottom;
  }
  const zones = new Set(
    points.map(([x, y]) => Number(x > w / 2) + 2 * Number(y > h / 2)),
  );
  if (weak && points.length < 16) {
    if (points.length < 8 || zones.size !== 4) return false;
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    return (
      Math.max(...xs) - Math.min(...xs) > w * 0.48 &&
      Math.max(...ys) - Math.min(...ys) > h * 0.42
    );
  }
  return points.length >= 16 && zones.size >= 3;
}
// Recovery only: match normalised patches anywhere in the incoming frame.
// Votes generate initial guesses, never an output pose. The usual forward /
// reverse flow, reprojection, spread and occlusion tests must still pass.
function corners(image, max, spacing) {
  const pts = new cv.Mat(),
    mask = new cv.Mat();
  try {
    cv.goodFeaturesToTrack(image, pts, max, 0.005, spacing, mask, 5);
    const a = pts.data32F;
    return Array.from({ length: pts.rows }, (_, i) => [a[2 * i], a[2 * i + 1]]);
  } finally {
    pts.delete();
    mask.delete();
  }
}
function patch(a, w, h, x, y) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 11 || y < 11 || x >= w - 11 || y >= h - 11) return null;
  const d = new Float32Array(49);
  let mean = 0,
    n = 0,
    ss = 0;
  for (let j = -9; j <= 9; j += 3)
    for (let i = -9; i <= 9; i += 3) {
      const t = (y + j) * w + x + i;
      const v = (a[t] + a[t + 1] + a[t + w] + a[t + w + 1]) * 0.25;
      mean += v;
      d[n++] = v;
    }
  mean /= 49;
  for (let i = 0; i < 49; i++) {
    d[i] -= mean;
    ss += d[i] * d[i];
  }
  if (ss < 49 * 4) return null;
  const k = 1 / Math.sqrt(ss);
  for (let i = 0; i < 49; i++) d[i] *= k;
  return d;
}
function globalGuess(ref, cur, map) {
  const { w, h, seeds, ids } = ref;
  const spatial = map?.ready;
  const pts = corners(cur, spatial ? 550 : 220, spatial ? 7 : 10);
  if (pts.length < 8) return null;
  // Very sparse, nearly identical corners can foil a descriptor ratio test.
  // Vote for a shared displacement, then verify it with bidirectional LK.
  if (ref.weak && !spatial && seeds.length < 48) {
    const offsets = [];
    for (const [x, y] of seeds) {
      let best = 72 * 72,
        shift = null;
      for (const [u, v] of pts) {
        const d = (u - x) ** 2 + (v - y) ** 2;
        if (d < best) {
          shift = [u - x, v - y];
          best = d;
        }
      }
      if (shift) offsets.push(shift);
    }
    let votes = 0,
      guess = null;
    for (const [x, y] of offsets) {
      const near = offsets.filter(([u, v]) => (u - x) ** 2 + (v - y) ** 2 < 49);
      if (near.length > votes) {
        votes = near.length;
        const median = (i) =>
          near.map((a) => a[i]).sort((a, b) => a - b)[votes >> 1];
        guess = new Matrix3().set(1, 0, median(0), 0, 1, median(1), 0, 0, 1);
      }
    }
    if (votes >= 6) return guess;
  }
  if (!ref.descriptors)
    ref.descriptors = seeds.map(([x, y]) => patch(ref.ref.data, w, h, x, y));
  const data = cur.data;
  const ds = pts.map(([x, y]) => patch(data, w, h, x, y));
  const matches = [],
    chosen = new Map();
  for (let i = 0; i < seeds.length; i++) {
    const d = ref.descriptors[i],
      [x, y] = seeds[i],
      p = spatial && map.cloud.get(ids?.[i] ?? i);
    if (!d || (spatial && !p)) continue;
    let best = 0.68,
      second = -1,
      index = -1;
    for (let j = 0; j < pts.length; j++) {
      const b = ds[j];
      if (!b) continue;
      const [u, v] = pts[j];
      if (
        !ref.paper &&
        !spatial &&
        (Math.abs(u - x) > 95 || Math.abs(v - y) > 95)
      )
        continue;
      let score = 0;
      for (let k = 0; k < 49; k++) score += b[k] * d[k];
      if (score > best) {
        second = best;
        best = score;
        index = j;
      } else if (score > second) second = score;
    }
    if (index < 0 || best - second < 0.025 || chosen.get(index)?.score >= best)
      continue;
    const [u, v] = pts[index];
    chosen.set(index, { x, y, u, v, p, score: best });
  }
  matches.push(...chosen.values());
  if (matches.length < 6) return null;
  if (!spatial) {
    const src = new Float64Array(
      ref.wasm.memory.buffer,
      ref.wasm.input(),
      256 * 4,
    );
    matches.forEach(({ x, y, u, v }, i) => src.set([x, y, u, v], i * 4));
    if (ref.wasm.fit(matches.length, 3) < 8) return null;
    return new Matrix3()
      .fromArray(new Float64Array(ref.wasm.memory.buffer, ref.wasm.output(), 9))
      .transpose();
  }
  // Account for depth-dependent parallax. Compare camera translations
  // rather than requiring every feature to move the same pixel distance.
  let best = 0,
    guess = null;
  for (let k = -6; k <= 6; k++) {
    const m = new Matrix4().makeRotationZ(k * 0.035).multiply(map.first);
    const shifts = matches.map(({ p, u, v }) => {
      const q = p.clone().applyMatrix4(m);
      return [(-(u - 240) * q.z) / F - q.x, ((v - 320) * q.z) / F - q.y];
    });
    for (const [x, y] of shifts) {
      let n = 0,
        sx = 0,
        sy = 0;
      for (const [a, b] of shifts) {
        if ((x - a) ** 2 + (y - b) ** 2 > 0.0016) continue;
        n++;
        sx += a;
        sy += b;
      }
      if (n > best) {
        best = n;
        guess = m.clone();
        guess.elements[12] += sx / n;
        guess.elements[13] += sy / n;
      }
    }
  }
  return best >= 6 ? guess : null;
}
// Used only for reacquisition. The ORB matches propose a warp, never a
// camera pose. Keep the original card pixels as the source of identity.
function orbFeatures(detector, frame, mask) {
  const keys = new cv.KeyPointVector(),
    descriptors = new cv.Mat();
  try {
    detector.detectAndCompute(frame, mask, keys, descriptors);
    return {
      keys: Array.from({ length: keys.size() }, (_, i) => keys.get(i)),
      descriptors,
    };
  } catch (error) {
    descriptors.delete();
    throw error;
  } finally {
    keys.delete();
  }
}
function cardWarp(ref, grayFrame) {
  const detector = new cv.ORB(),
    mask = new cv.Mat(),
    matches = new cv.DMatchVectorVector(),
    matcher = new cv.BFMatcher(cv.NORM_HAMMING, false);
  let live;
  try {
    detector.setMaxFeatures(620);
    detector.setFastThreshold(11);
    detector.setEdgeThreshold(17);
    if (!ref.features) {
      const region = gray(ref.cardMask, ref.w, ref.h);
      try {
        ref.features = orbFeatures(detector, ref.ref, region);
      } finally {
        region.delete();
      }
    }
    const template = ref.features;
    if (template.keys.length < 12) return null;
    live = orbFeatures(detector, grayFrame, mask);
    if (live.keys.length < 12) return null;
    matcher.knnMatch(template.descriptors, live.descriptors, matches, 2);
    const unique = new Map();
    for (let i = 0; i < matches.size(); i++) {
      const pair = matches.get(i);
      try {
        if (pair.size() < 2) continue;
        const { queryIdx, trainIdx, distance } = pair.get(0);
        if (
          distance > 65 ||
          distance >= 0.79 * pair.get(1).distance ||
          unique.get(trainIdx)?.distance <= distance
        )
          continue;
        const a = template.keys[queryIdx],
          b = live.keys[trainIdx];
        unique.set(trainIdx, {
          x: a.pt.x,
          y: a.pt.y,
          u: b.pt.x,
          v: b.pt.y,
          rotation: (b.angle - a.angle + 360) % 360,
          distance,
        });
      } finally {
        pair.delete();
      }
    }
    if (unique.size < 10) return null;
    // A single printed page has one dominant in-plane turn. Keep angular
    // neighbours across the 0/360 boundary, then enforce spatial coverage.
    const votes = new Int32Array(24);
    for (const m of unique.values()) votes[Math.round(m.rotation / 15) % 24]++;
    let mode = 0,
      peak = 0;
    for (let i = 0; i < votes.length; i++) {
      const weight = votes[(i + 23) % 24] + 2 * votes[i] + votes[(i + 1) % 24];
      if (weight > peak) {
        mode = 15 * i;
        peak = weight;
      }
    }
    const rows = [...unique.values()]
      .filter((m) => Math.abs(((m.rotation - mode + 540) % 360) - 180) < 35)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 200);
    if (rows.length < 9) return null;
    const src = new Float64Array(
      ref.wasm.memory.buffer,
      ref.wasm.input(),
      256 * 4,
    );
    rows.forEach(({ x, y, u, v }, i) => src.set([x, y, u, v], 4 * i));
    const n = ref.wasm.fit(rows.length, 3.5);
    if (n < 9 || n < rows.length * 0.45) return null;
    const valid = new Uint8Array(
      ref.wasm.memory.buffer,
      ref.wasm.mask(),
      rows.length,
    );
    const kept = rows.filter((_, i) => valid[i]);
    const span = (k) =>
      Math.max(...kept.map((p) => p[k])) - Math.min(...kept.map((p) => p[k]));
    if (
      Math.min(span("x"), span("y")) < 32 ||
      Math.min(span("u"), span("v")) < 32
    )
      return null;
    const H = new Matrix3()
      .fromArray(new Float64Array(ref.wasm.memory.buffer, ref.wasm.output(), 9))
      .transpose();
    if (!H.elements.every(Number.isFinite) || Math.abs(H.determinant()) < 1e-6)
      return null;
    return H;
  } finally {
    live?.descriptors.delete();
    matcher.delete();
    matches.delete();
    mask.delete();
    detector.delete();
  }
}
export class Table {
  constructor(wasm, w, h, f) {
    Object.assign(this, { wasm, w, h, f });
  }
  clear() {
    this.graph = new LoopGraph();
    this.views?.forEach((k) => k.clear());
    this.views = [];
    this.failures = 0;
    this.cycle = 0;
    this.ref?.delete();
    this.pts?.delete();
    this.ref = this.pts = null;
    this.ids = null;
    this.weak = false;
    this.descriptors = null;
    this.signature = undefined;
    this.lastPose = null;
    this.aligned = false;
    this.exposureGrid = null;
    this.features?.descriptors.delete();
    this.features = this.cardMask = null;
  }
  lock(canvas, pose, t, ratio, paper = false) {
    const mm = t.width * 1000;
    this.clear();
    this.paper = paper;
    this.firstPose = pose.clone();
    this.pageHalfHeight = ratio / 2 + 0.08;
    const { w, h, f } = this,
      e = pose.elements;
    // Plane coordinates in paper widths -> reference pixels.
    const K = new Matrix3().set(f, 0, w / 2, 0, -f, h / 2, 0, 0, 1);
    this.Kinv = K.clone().invert();
    this.base = K.multiply(
      new Matrix3().set(
        e[0],
        e[4],
        e[12],
        e[1],
        e[5],
        e[13],
        -e[2],
        -e[6],
        -e[14],
      ),
    );
    const inv = this.base.clone().invert();
    this.ref = gray(canvas, w, h);
    const mask = cv.Mat.zeros(h, w, cv.CV_8UC1),
      p = new V();
    for (let y = 12; y < h - 12; y++)
      for (let x = 12; x < w - 12; x++) {
        p.set(x, y, 1).applyMatrix3(inv);
        if (paper) {
          if (
            p.z > 0 &&
            Math.abs(p.x / p.z) < 0.47 &&
            Math.abs(p.y / p.z) < ratio / 2 - 0.03
          )
            mask.data[y * w + x] = 255;
          continue;
        }
        if (
          p.z > 0 &&
          (p.x / p.z < -0.59 - t.left / mm ||
            p.x / p.z > 0.59 + t.right / mm ||
            p.y / p.z > ratio / 2 + 0.09 + t.top / mm ||
            p.y / p.z < -ratio / 2 - 0.09 - t.bottom / mm)
        )
          mask.data[y * w + x] = 255;
      }
    if (paper && this.searchCard) this.cardMask = mask.data.slice();
    {
      const grid = [],
        data = this.ref.data,
        region = mask.data;
      for (let y = 12; y < h - 12; y += 10)
        for (let x = 12; x < w - 12; x += 10)
          if (region[y * w + x]) grid.push(x, y, data[y * w + x]);
      this.exposureGrid = new Uint16Array(grid);
    }
    this.pts = new cv.Mat();
    try {
      cv.goodFeaturesToTrack(
        this.ref,
        this.pts,
        paper ? 600 : 220,
        0.012,
        paper ? 6 : 10,
        mask,
        5,
      );
      if (!paper && this.pts.rows < 45) {
        this.weak = true;
        contrast(this.ref, w, h);
        cv.goodFeaturesToTrack(this.ref, this.pts, 160, 0.003, 12, mask, 5);
      }
    } finally {
      mask.delete();
    }
    // A dense QR or caption can consume the whole corner budget and
    // leave nothing near the centre when the camera moves closer.
    if (paper && this.pts.rows > 200) {
      const corners = this.pts.data32F,
        bins = new Map();
      const candidates = [];
      for (let i = 0; i < corners.length; i += 2) {
        const x = corners[i],
          y = corners[i + 1];
        const cell = (x >> 5) + (y >> 5) * Math.ceil(w / 32);
        const rank = bins.get(cell) || 0;
        bins.set(cell, rank + 1);
        candidates.push({ x, y, rank });
      }
      candidates.sort((a, b) => a.rank - b.rank);
      const chosen = candidates.slice(0, 200).flatMap(({ x, y }) => [x, y]);
      this.pts.delete();
      this.pts = cv.matFromArray(200, 1, cv.CV_32FC2, chosen);
    }
    const points = this.pts.data32F;
    this.seeds = Array.from({ length: this.pts.rows }, (_, i) => [
      points[i * 2],
      points[i * 2 + 1],
    ]);
    this.last = new Matrix3();
    this.lastPose = pose.clone();
    if (paper) {
      this.interior = this.seeds.filter(([x, y]) => {
        p.set(x, y, 1).applyMatrix3(inv);
        return Math.abs(p.x / p.z) < 0.42 && Math.abs(p.y / p.z) < ratio * 0.31;
      });
    }
    if (!spread(this.seeds, w, h, paper, this.weak)) {
      this.clear();
      return false;
    }
    return true;
  }

  // Local references all use the same world coordinates. The original map
  // remains immutable and is preferred on returning to the initial view.
  recall(canvas, initial) {
    const img = gray(canvas, this.w, this.h);
    try {
      return this.atlas.search(canvas, corners(img, 510, 7), initial);
    } finally {
      img.delete();
    }
  }
  recoverPlane(canvas) {
    if (!this.cardMask || !cv.ORB || this.orbUnavailable) return null;
    const img = gray(canvas, this.w, this.h);
    try {
      const H = cardWarp(this, img);
      if (!H) return null;
      const result = this.matchAligned(canvas, H);
      if (result) this.failures = 0;
      return result;
    } catch (error) {
      this.orbUnavailable = true;
      console.warn("Card recovery unavailable", error);
      return null;
    } finally {
      img.delete();
    }
  }
  matchAligned(canvas, warp) {
    return this.match(canvas, warp, null, null, null, false, false, true);
  }
  track(canvas, prediction, space, prior, measured) {
    if (!space?.ready) {
      if (
        space &&
        measured &&
        this.atlas?.archive.length &&
        this.restoreChecks++ < 4
      ) {
        const restored = this.recall(canvas, measured);
        if (restored && restored.landmarks.length >= 24) {
          // Re-seed reference pixels in the newly verified camera frame.
          const seeds = restored.landmarks.map(([x, y]) => [x, y]);
          this.ref.delete();
          this.pts.delete();
          this.ref = gray(canvas, this.w, this.h);
          this.seeds = seeds;
          this.pts = cv.matFromArray(
            seeds.length,
            1,
            cv.CV_32FC2,
            seeds.flat(),
          );
          this.ids = seeds.map((_, i) => i);
          this.descriptors = null;
          this.weak = false;
          space.first = space.last = restored.pose.clone();
          this.firstPose = space.first;
          space.frames = 2;
          space.cloud = new Map(restored.landmarks.map((r, i) => [i, r[2]]));
          return restored;
        }
      }
      // The camera-facing component of the page normal drops as the
      // view tilts. Rectify before the original patches become too narrow.
      const oblique = this.lastPose?.elements[10] < 0.8;
      let result =
        this.paper && !space && (this.aligned || oblique)
          ? this.matchAligned(canvas, this.last)
          : null;
      if (!result)
        result = this.match(canvas, prediction, space, prior, measured);
      // Coarse pyramid levels include the occluding hand or page edge.
      // Retry locally at short range, preserving the original reference pixels.
      if (
        !result &&
        this.paper &&
        (this.failures < 3 || this.failures % 4 === 0)
      ) {
        result = this.match(canvas, this.last, null, null, null, true);
      }
      if (
        !result &&
        (!this.paper || this.searchCard) &&
        !space?.ready &&
        this.failures % 3 === 0
      ) {
        const img = gray(canvas, this.w, this.h);
        try {
          if (this.weak) contrast(img, this.w, this.h);
          const H = globalGuess(this, img, null);
          if (H) result = this.match(canvas, H, space, prior, measured);
        } finally {
          img.delete();
        }
      }
      this.failures = result ? 0 : this.failures + 1;
      return result;
    }
    const started = performance.now();
    const estimate = prior || space.last;
    const distance = (a, b) => {
      const p = project(new V(), a),
        q = project(new V(), b);
      if (!p || !q) return Infinity;
      return Math.hypot(
        p[0] - q[0],
        p[1] - q[1],
        200 * Math.log(a.elements[14] / b.elements[14]),
        240 *
          new Quaternion()
            .setFromRotationMatrix(a)
            .angleTo(new Quaternion().setFromRotationMatrix(b)),
      );
    };
    const refs = [this, ...this.views];
    for (const view of this.views) view.map.gyro = space.gyro;
    const refPose = (k) => (k === this ? space.first : k.map.first);
    const score = (k) => distance(refPose(k), estimate) - (k === this ? 30 : 0);
    refs.sort((a, b) => score(a) - score(b));
    const hint = this.failures || this.lost ? retrieve(canvas, refs) : null;
    this.lost = false;
    const recalled = hint?.ref;
    if (recalled && refs[0] !== recalled) {
      refs.splice(refs.indexOf(recalled), 1);
      refs.unshift(recalled);
    }
    let result;
    for (let i = 0; i < Math.min(2, refs.length); i++) {
      const ref = refs[i === 0 ? 0 : 1 + (this.failures % (refs.length - 1))];
      const local = ref.map || space;
      let guess = i && this.failures >= 2 ? local.first : estimate;
      if (ref === recalled) {
        guess = local.first.clone();
        const d = -guess.elements[14] / F;
        guess.elements[12] += hint.dx * d;
        guess.elements[13] -= hint.dy * d;
      }
      result = ref.match(canvas, prediction, local, guess, measured);
      if (result) {
        this.graph.check(
          this,
          space,
          ref,
          result,
          canvas,
          performance.now() - started,
        );
        space.last = result.pose.clone();
        this.failures = 0;
        const nearest = Math.min(
          ...refs.map((k) => distance(refPose(k), result.pose)),
        );
        if (
          nearest > 54 &&
          result.landmarks.length >= 27 &&
          result.rms < 1.1 &&
          !this.cycle
        ) {
          this.addView(canvas, result, measured);
          this.cycle = 4;
        } else if (this.cycle) this.cycle--;
        return result;
      }
    }
    this.failures++;
    if (
      this.atlas?.frames.length > 2 &&
      (this.atlas.pending || this.failures % 5 === 2)
    ) {
      const restored = this.recall(canvas, null);
      if (restored && restored.landmarks.length >= 24) {
        this.failures = 0;
        space.last = restored.pose.clone();
        this.addView(canvas, restored, measured);
        return restored;
      }
    }
    if (this.failures % 3 === 0) {
      const ref = [this, ...this.views][(this.failures / 3 - 1) % refs.length],
        local = ref.map || space;
      const img = gray(canvas, this.w, this.h);
      try {
        if (ref.weak) contrast(img, this.w, this.h);
        const guess = globalGuess(ref, img, local);
        if (guess) {
          const r = ref.match(canvas, prediction, local, guess, null);
          if (r && r.rms < 1.5 && r.points.length >= 20) {
            space.last = r.pose.clone();
            this.failures = 0;
            return { ...r, restored: true };
          }
        }
      } finally {
        img.delete();
      }
    }
    return null;
  }
  addView(canvas, { pose, landmarks }, card) {
    const { w, h, f, wasm } = this;
    const k = new Table(wasm, w, h, f);
    k.map = new Space(pose);
    k.map.frames = 2;
    k.ref = gray(canvas, w, h);
    k.seeds = [];
    k.pending = new Map();
    for (const [u, v, p] of landmarks.slice(0, 135)) {
      k.map.cloud.set(k.seeds.length, p);
      k.seeds.push([u, v]);
    }
    // Add distributed candidates, but do not use any until two further
    // baselines agree in depth and reprojection against verified poses.
    const extra = new cv.Mat(),
      mask = new cv.Mat();
    try {
      // Do not attach points on the movable print to a background keyframe.
      const page = card?.elements;
      const inverse =
        page &&
        new Matrix3()
          .set(
            page[0],
            page[4],
            page[12],
            page[1],
            page[5],
            page[13],
            -page[2],
            -page[6],
            -page[14],
          )
          .invert()
          .multiply(this.Kinv);
      cv.goodFeaturesToTrack(k.ref, extra, 135, 0.016, 20, mask, 5);
      const a = extra.data32F;
      for (let i = 0; i < extra.rows && k.seeds.length < 220; i++) {
        const x = a[i * 2],
          y = a[i * 2 + 1];
        if (inverse) {
          const q = new V(x, y, 1).applyMatrix3(inverse);
          if (
            q.z > 0 &&
            Math.abs(q.x / q.z) < 0.58 &&
            Math.abs(q.y / q.z) < this.pageHalfHeight
          )
            continue;
        }
        if (
          x < 14 ||
          x > w - 14 ||
          y < 14 ||
          y > h - 14 ||
          k.seeds.some(([u, v]) => (u - x) ** 2 + (v - y) ** 2 < 144)
        )
          continue;
        k.seeds.push([x, y]);
      }
      k.ids = k.seeds.map((_, i) => i);
      k.pts = cv.matFromArray(k.ids.length, 1, cv.CV_32FC2, k.seeds.flat());
      this.views.push(k);
      this.atlas?.add(canvas, pose, landmarks, k.map);
      // Retain broad coverage instead of evicting the oldest intermediate
      // viewpoint on a long pan. The first and newest views are protected.
      if (this.views.length > 8) {
        const all = [this, ...this.views];
        const point = (k) =>
          new V().setFromMatrixPosition(
            (k.map?.first || this.firstPose).clone().invert(),
          );
        const centers = all.map(point);
        let remove = 0,
          best = Infinity;
        for (let j = 1; j < all.length - 1; j++) {
          const cost =
            centers[j].distanceTo(centers[j - 1]) +
            centers[j].distanceTo(centers[j + 1]);
          if (cost < best) {
            best = cost;
            remove = j - 1;
          }
        }
        this.views.splice(remove, 1)[0].clear();
      }
    } catch (e) {
      k.clear();
      throw e;
    } finally {
      extra.delete();
      mask.delete();
    }
  }
  grow(matches, pose) {
    const first = this.map.first;
    const base = new V()
      .setFromMatrixPosition(first.clone().invert())
      .distanceTo(new V().setFromMatrixPosition(pose.clone().invert()));
    if (base < 0.09 || base > 0.45 || this.map.cloud.size >= 170) return;
    for (const r of triangulate(
      first,
      pose,
      matches.filter((m) => !this.map.cloud.has(m[4])),
    )) {
      const old = this.pending.get(r.id);
      if (old && Math.abs(base - old.base) < 0.024) continue;
      const uv = old && project(old.p, pose);
      if (
        uv &&
        Math.abs(old.t - r.t) < 0.06 * r.t &&
        Math.hypot(uv[0] - r.u, uv[1] - r.v) < 1.1
      ) {
        this.map.cloud.set(r.id, r.p.lerp(old.p, 0.4));
        this.pending.delete(r.id);
      } else this.pending.set(r.id, { ...r, base });
    }
  }
  match(
    canvas,
    prediction = this.last,
    space = null,
    prior = null,
    measured = null,
    local = false,
    verifyOnly = false,
    align = false,
  ) {
    // After triangulation, solve() ignores every point outside this frozen cloud.
    // Preserve original seed IDs for projection and PnP.
    if (space?.ready && !this.ids) {
      const ids = this.seeds.map((_, i) => i).filter((i) => space.cloud.has(i));
      const seeds = ids.map((i) => this.seeds[i]);
      const compact = cv.matFromArray(ids.length, 1, cv.CV_32FC2, seeds.flat());
      this.pts.delete();
      this.pts = compact;
      this.descriptors = null;
      this.ids = ids;
      this.seeds = seeds;
    }
    this.blocked = 0;
    const { ref, pts, seeds, w, h, wasm } = this;
    const cur = gray(canvas, w, h),
      out = pts.clone(),
      back = pts.clone(),
      ok = new cv.Mat(),
      rev = new cv.Mat(),
      err = new cv.Mat(),
      err2 = new cv.Mat();
    let warped;
    try {
      if (this.exposureGrid && !space?.ready && !this.weak)
        compensateExposure(this, cur, prediction);
      if (this.weak) contrast(cur, w, h);
      const win = new cv.Size(17, 17),
        term = new cv.TermCriteria(3, 15, 0.03);
      const q = new V(),
        pred = out.data32F;
      const inv = this.map?.first.clone().invert(),
        depth = this.map ? -this.map.first.elements[14] : 0;
      // Match in the locked view, then map the measured points back to
      // this frame before the same inlier, occlusion and pose checks.
      if (align) {
        const transform = cv.matFromArray(
          3,
          3,
          cv.CV_64F,
          prediction.clone().transpose().elements,
        );
        try {
          warped = new cv.Mat();
          cv.warpPerspective(
            cur,
            warped,
            transform,
            new cv.Size(w, h),
            cv.INTER_LINEAR | cv.WARP_INVERSE_MAP,
          );
        } finally {
          transform.delete();
        }
      } else
        seeds.forEach(([x, y], i) => {
          if (space?.ready) {
            const p = space.cloud.get(this.ids?.[i] ?? i);
            const uv = p
              ? project(p, prior || space.last)
              : inv &&
                project(
                  new V(
                    ((x - 240) * depth) / F,
                    ((320 - y) * depth) / F,
                    -depth,
                  ).applyMatrix4(inv),
                  prior || space.last,
                );
            if (uv) {
              pred[2 * i] = uv[0];
              pred[2 * i + 1] = uv[1];
              return;
            }
          }
          q.set(x, y, 1).applyMatrix3(prediction);
          pred[2 * i] = q.x / q.z;
          pred[2 * i + 1] = q.y / q.z;
        });
      if (space?.ready && !this.weak) compensateExposure(this, cur, null, pred);
      // Always match against the locked view to avoid accumulating inter-frame drift.
      cv.calcOpticalFlowPyrLK(
        ref,
        warped || cur,
        pts,
        out,
        ok,
        err,
        win,
        this.weak || local || align ? 1 : 3,
        term,
        4,
      );
      cv.calcOpticalFlowPyrLK(
        warped || cur,
        ref,
        out,
        back,
        rev,
        err2,
        win,
        this.weak || local || align ? 1 : 3,
        term,
        4,
      );
      const buf = wasm.memory.buffer,
        src = new Float64Array(buf, wasm.input(), 256 * 4);
      const matches = [],
        pairs = [],
        a = out.data32F,
        b = back.data32F;
      for (let i = 0; i < seeds.length; i++) {
        const [x, y] = seeds[i];
        let u = a[2 * i],
          v = a[2 * i + 1];
        if (align) {
          q.set(u, v, 1).applyMatrix3(prediction);
          if (!Number.isFinite(q.z) || Math.abs(q.z) < 1e-6) continue;
          u = q.x / q.z;
          v = q.y / q.z;
          if (!(u >= 8 && u < w - 8 && v >= 8 && v < h - 8)) continue;
        }
        if (
          !ok.data[i] ||
          !rev.data[i] ||
          err.data32F[i] > (local ? 34 : 24) ||
          Math.hypot(b[2 * i] - x, b[2 * i + 1] - y) > 1.6 ||
          u < 4 ||
          v < 4 ||
          u > w - 4 ||
          v > h - 4
        )
          continue;
        if (this.ids) {
          matches.push([x, y, u, v, this.ids[i]]);
          continue;
        }
        src.set([x, y, u, v], 4 * pairs.length);
        pairs.push([u, v]);
        if (space) matches.push([x, y, u, v, this.ids?.[i] ?? i]);
      }
      if (space) {
        if (!space.ready && measured) space.learn(measured, matches);
        else if (!space.ready) space.learnWithoutPrint(matches);
        if (space.ready) {
          const result = space.solve(matches, prior);
          if (result) {
            const landmarks = [];
            for (const [, , u, v, id] of matches) {
              const p = space.cloud.get(id),
                uv = p && project(p, result.pose);
              if (uv && Math.hypot(uv[0] - u, uv[1] - v) < 1.6)
                landmarks.push([u, v, p]);
            }
            if (
              !verifyOnly &&
              this.map &&
              result.rms < 1.1 &&
              landmarks.length >= 24
            )
              this.grow(matches, result.pose);
            return { ...result, landmarks, spatial: true };
          }
          // Mixing homographies from different depths causes visible anchor jumps.
          return null;
        }
      }
      const readH = () =>
        new Matrix3()
          .fromArray(new Float64Array(buf, wasm.output(), 9))
          .transpose();
      const min = this.weak ? 8 : local ? 12 : 16;
      const initial = wasm.fit(pairs.length, this.weak ? 1.5 : 2.5);
      if (initial < min || initial < pairs.length * 0.45) return null;
      const mask = occlusion(ref.data, cur.data, readH(), w, h, seeds);
      this.blocked = mask.count;
      // Verify the visible illustration independently of matching points.
      // Page borders and footers can be identical across different works.
      if (this.paper) {
        const guess = readH();
        const data = cur.data;
        let visible = 0,
          clipped = 0,
          agreed = 0;
        for (const [x, y] of this.interior) {
          q.set(x, y, 1).applyMatrix3(guess);
          const u = q.x / q.z,
            v = q.y / q.z;
          if (!(u >= 8 && v >= 8 && u < w - 8 && v < h - 8)) continue;
          visible++;
          if (!mask.blocked(x, y)) agreed++;
          else if (clippedPatch(data, w, u, v)) clipped++;
        }
        if (
          visible >= 12 &&
          agreed < visible * 0.52 &&
          (agreed < 12 || agreed < (visible - clipped) * 0.52)
        )
          return null;
      }
      let valid = 0;
      for (let i = 0; i < pairs.length; i++) {
        if (mask.blocked(src[i * 4], src[i * 4 + 1])) continue;
        src.copyWithin(valid * 4, i * 4, i * 4 + 4);
        pairs[valid++] = pairs[i];
      }
      const n = wasm.fit(valid, this.weak ? 1.5 : 2.5);
      if (n < min || n < valid * (this.weak ? 0.78 : 0.6)) return null;
      const inliers = new Uint8Array(buf, wasm.mask(), valid);
      const points = pairs.slice(0, valid).filter((_, i) => inliers[i]);
      if (!spread(points, w, h, this.paper, this.weak)) {
        if (!local || points.length < 12) return null;
        const xs = points.map((p) => p[0]),
          ys = points.map((p) => p[1]);
        const dx = Math.max(...xs) - Math.min(...xs),
          dy = Math.max(...ys) - Math.min(...ys);
        if (Math.min(dx, dy) < 32 || dx * dy < 5500) return null;
      }
      const H = readH();
      const m = this.Kinv.clone().multiply(H).multiply(this.base);
      const axis = (i) => {
        const v = new V().fromArray(m.elements, 3 * i);
        v.z *= -1;
        return v;
      };
      const x = axis(0),
        y = axis(1),
        t = axis(2);
      const s = (x.length() + y.length()) / 2;
      if (
        !(s > 0) ||
        Math.abs(x.length() - y.length()) > 0.18 * s ||
        Math.abs(x.dot(y)) > 0.16 * s * s
      )
        return null;
      const k = (t.z > 0 ? -1 : 1) / s;
      t.multiplyScalar(k);
      x.multiplyScalar(k).normalize();
      y.multiplyScalar(k);
      y.addScaledVector(x, -x.dot(y)).normalize();
      const z = new V().crossVectors(x, y);
      if (!(t.z < -0.25 && t.z > -30 && z.dot(t) < 0)) return null;
      const pose = new Matrix4().makeBasis(x, y, z).setPosition(t);
      if (local) {
        const p = project(new V(), pose),
          q = project(new V(), this.lastPose);
        if (
          !p ||
          !q ||
          Math.hypot(p[0] - q[0], p[1] - q[1]) > 35 ||
          Math.abs(t.z / this.lastPose.elements[14] - 1) > 0.075 ||
          new Quaternion()
            .setFromRotationMatrix(pose)
            .angleTo(new Quaternion().setFromRotationMatrix(this.lastPose)) >
            0.16
        )
          return null;
      }
      this.aligned = align;
      this.last = H;
      this.lastPose = pose.clone();
      return { pose, points, local };
    } finally {
      warped?.delete();
      for (const mat of [cur, out, back, ok, rev, err, err2]) mat.delete();
    }
  }
}
