import { Normal } from "./vio-window.js?v=95";
import { F } from "./space.js?v=94";
// Homography in normalized image coordinates, centred on the 480 x 640
// analysis frame. Marker coordinates use the same scale along x and y.
function homography(rows) {
  const eq = new Normal(8);
  for (const [x, y, u, v] of rows) {
    eq.row([0, 1, 2, 6, 7], [x, y, 1, -u * x, -u * y], u, 1 / F);
    eq.row([3, 4, 5, 6, 7], [x, y, 1, -v * x, -v * y], v, 1 / F);
  }
  return eq.solve();
}
const err = (h, [x, y, u, v]) => {
  const d = 1 + x * h[6] + y * h[7];
  return (
    F *
    Math.hypot(
      (h[0] * x + h[1] * y + h[2]) / d - u,
      (h[3] * x + h[4] * y + h[5]) / d - v,
    )
  );
};
export class CameraFit {
  frames = [];
  add({ worldCoords, screenCoords }, width) {
    if (worldCoords.length < 18) return;
    let rows = worldCoords.map(({ x, y }, i) => [
      x / width - 0.5,
      y / width - 0.5,
      (screenCoords[i].x - 240) / F,
      (screenCoords[i].y - 320) / F,
    ]);
    if (rows.some((r) => !r.every(Number.isFinite))) return;
    let h;
    for (const cut of [5, 2, 1.4]) {
      h = homography(rows);
      if (!h) return;
      rows = rows.filter((r) => err(h, r) < cut);
      if (rows.length < 16 || rows.length < worldCoords.length * 0.62) return;
    }
    h = homography(rows);
    if (!h) return;
    const range = (j) =>
      Math.max(...rows.map((r) => r[j])) - Math.min(...rows.map((r) => r[j]));
    if (range(2) * F < 125 || range(3) * F < 125) return;
    const a = [h[0], h[3], h[6]],
      b = [h[1], h[4], h[7]];
    const tilt = Math.hypot(h[6], h[7]) / Math.hypot(h[0], h[4]);
    if (tilt < 0.12 || tilt > 1.35) return;
    if (
      this.frames.some((f) => Math.hypot(f.a[2] - a[2], f.b[2] - b[2]) < 0.025)
    )
      return;
    this.frames.push({ a, b, h, rows });
  }
  fit() {
    if (this.frames.length < 8) return null;
    // Orthogonality and equal length of the two columns of K^-1 H.
    // Unknowns: cx,cy,cx²+cy²+f². Square pixels and zero skew.
    const pair = ([x, y, z], [u, v, w]) => [
      x * w + z * u,
      y * w + z * v,
      -z * w,
      x * u + y * v,
    ];
    const constraints = ({ a, b }) => [
      pair(a, b),
      pair(a, a).map((v, i) => (v - pair(b, b)[i]) / 2),
    ];
    let valid = this.frames,
      model;
    for (let it = 0; it < 3; it++) {
      const eq = new Normal(3);
      for (const { a, b } of valid) {
        const sigma = 0.009 * (a[0] ** 2 + a[1] ** 2 + b[0] ** 2 + b[1] ** 2);
        for (const [x, y, z, v] of constraints({ a, b }))
          eq.row([0, 1, 2], [x, y, z], v, sigma);
      }
      for (const j of [0, 1]) eq.row([j], [1], 0, 0.025);
      const m = eq.solve();
      if (!m) return null;
      const [x, y, d] = m;
      const f = F * Math.sqrt(d - x * x - y * y);
      if (!(f > 330 && f < 1200) || Math.hypot(x, y) > 0.05) return null;
      model = { f, x: x * F, y: y * F };
      valid = valid.filter(({ a, b }) =>
        constraints({ a, b }).every(
          ([u, v, w, r]) =>
            Math.abs(u * x + v * y + w * d - r) <
            0.026 * (a[0] ** 2 + a[1] ** 2 + b[0] ** 2 + b[1] ** 2),
        ),
      );
      if (valid.length < 7 || valid.length < this.frames.length * 0.72)
        return null;
    }
    const diverse = valid.some(({ a, b }) =>
      valid.some((t) => Math.abs(a[2] * t.b[2] - b[2] * t.a[2]) > 0.009),
    );
    return diverse ? model : null;
  }
}
export function calibratedRect(model, W, H) {
  const base = Math.max(480 / W, 640 / H);
  if (!model) return null;
  const scale = F / model.f,
    w = W * base * scale,
    h = H * base * scale;
  const x = (480 - w) / 2 - model.x * scale,
    y = (640 - h) / 2 - model.y * scale;
  if (
    ![x, y, w, h].every(Number.isFinite) ||
    scale > 2.35 ||
    x > 0.1 ||
    y > 0.1 ||
    x + w < 479.9 ||
    y + h < 639.9
  )
    return null;
  return [x, y, w, h];
}
