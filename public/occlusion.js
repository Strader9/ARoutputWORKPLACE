// Reference-grid mask. After compensating camera motion, tiles without
// matching texture are unsafe. Neither the paper nor hands enter the map.
export function occlusion(ref, cur, H, w, h, seeds) {
  const side = 20,
    cols = Math.ceil(w / side),
    rows = Math.ceil(h / side);
  const mask = new Uint8Array(cols * rows),
    used = new Set();
  const tile = (x, y) => Math.floor(x / side) + Math.floor(y / side) * cols;
  for (const [x, y] of seeds) used.add(tile(x, y));
  const m = H.elements;
  let count = 0;
  for (const index of used) {
    const x0 = (index % cols) * side,
      y0 = Math.floor(index / cols) * side;
    let a = 0,
      b = 0,
      aa = 0,
      bb = 0,
      ab = 0,
      n = 0;
    for (let y = y0 + 1; y < y0 + side && y < h; y += 2)
      for (let x = x0 + 1; x < x0 + side && x < w; x += 2) {
        const z = x * m[2] + y * m[5] + m[8],
          u = Math.round((x * m[0] + y * m[3] + m[6]) / z),
          v = Math.round((x * m[1] + y * m[4] + m[7]) / z);
        if (u < 0 || v < 0 || u >= w || v >= h) continue;
        const r = ref[y * w + x],
          s = cur[v * w + u];
        a += r;
        b += s;
        aa += r * r;
        bb += s * s;
        ab += r * s;
        n++;
      }
    const va = n * aa - a * a,
      vb = n * bb - b * b,
      cov = n * ab - a * b;
    if (
      n < 30 ||
      Math.abs(a - b) > n * 38 ||
      (va > n * n * 25 && cov < 0.38 * Math.sqrt(va * vb + 1))
    ) {
      mask[index] = 1;
      count++;
    }
  }
  return { count, blocked: (x, y) => mask[tile(x, y)] === 1 };
}
