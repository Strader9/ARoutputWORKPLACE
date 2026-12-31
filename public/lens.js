import { Normal } from "./vio-window.js?v=95";
import { Vector3 as V, Quaternion as Q, Matrix4 as M } from "./lib/three.js";
import { F } from "./space.js?v=94";
export function distort(x, y, [fx, fy, cx, cy, k1, k2, k3, p1, p2]) {
  const r = x * x + y * y,
    g = 1 + r * (k1 + r * (k2 + r * k3));
  return [
    cx + fx * (x * g + 2 * p1 * x * y + p2 * (r + 2 * x * x)),
    cy + fy * (y * g + 2 * p2 * x * y + p1 * (r + 2 * y * y)),
  ];
}
function seed(h, m) {
  const col = (i) =>
    new V(
      (h[i] * F - m.x * h[i + 6]) / m.f,
      (h[i + 3] * F - m.y * h[i + 6]) / m.f,
      h[i + 6],
    );
  const a = col(0),
    b = col(1),
    scale = 2 / (a.length() + b.length());
  a.normalize();
  b.addScaledVector(a, -a.dot(b)).normalize();
  return {
    q: new Q().setFromRotationMatrix(
      new M().makeBasis(a, b, a.clone().cross(b)),
    ),
    t: new V((h[2] * F - m.x) / m.f, (h[5] * F - m.y) / m.f, 1).multiplyScalar(
      scale,
    ),
  };
}
function uv(a, c) {
  return distort(a.x / a.z, a.y / a.z, c);
}
// Joint bundle adjustment of planar target poses and nine Brown-Conrady
// parameters. Eliminate the independent pose blocks before the intrinsics.
export function fitLens(frames, model) {
  if (!model || frames.length < 10) return null;
  const pose = frames.map((f) => seed(f.h, model)),
    B = 6 * frames.length;
  const initial = [model.f, model.f, model.x, model.y, 0, 0, 0, 0, 0],
    c = initial.slice();
  const prior = [180, 180, 22, 22, 0.45, 0.55, 0.65, 0.035, 0.035];
  let residual = 0,
    original = 0,
    n = 0;
  const zones = new Set();
  for (let it = 0; it <= 9; it++) {
    const eq = new Normal(B + 9);
    for (let j = 0; j < 9; j++)
      eq.row([B + j], [1], initial[j] - c[j], prior[j]);
    eq.row([B, B + 1], [1, -1], c[1] - c[0], 5);
    for (let i = 0; i < frames.length; i++) {
      const { q, t } = pose[i],
        idx = Array.from({ length: 15 }, (_, k) =>
          k < 6 ? 6 * i + k : B + k - 6,
        );
      const rows = frames[i].rows;
      for (let l = 0; l < rows.length; l++) {
        const [X, Y, u, v] = rows[l],
          p = new V(X, Y, 0).applyQuaternion(q),
          a = p.clone().add(t);
        if (a.z <= 0.1) return null;
        const [s, h] = uv(a, c),
          dx = u * F - s,
          dy = v * F - h;
        if (l % 5 === 0) {
          if (!it) {
            original += dx * dx + dy * dy;
            n++;
            if (Math.hypot(u * F, v * F) > 180)
              zones.add((u > 0 ? 2 : 0) + (v > 0 ? 1 : 0));
          }
          if (it === 9) residual += dx * dx + dy * dy;
          continue;
        }
        if (it === 9) continue;
        const x = a.x / a.z,
          y = a.y / a.z,
          r = x * x + y * y;
        const jx = [],
          jy = [];
        for (const key of ["x", "y", "z"]) {
          a[key] += 1e-6;
          const [xx, yy] = uv(a, c);
          a[key] -= 1e-6;
          jx.push((xx - s) * 1e6);
          jy.push((yy - h) * 1e6);
        }
        for (const j of [jx, jy])
          j.push(
            p.y * j[2] - p.z * j[1],
            p.z * j[0] - p.x * j[2],
            p.x * j[1] - p.y * j[0],
          );
        const fx = c[0],
          fy = c[1];
        jx.push(
          (s - c[2]) / fx,
          0,
          1,
          0,
          fx * x * r,
          fx * x * r * r,
          fx * x * r * r * r,
          2 * fx * x * y,
          fx * (r + 2 * x * x),
        );
        jy.push(
          0,
          (h - c[3]) / fy,
          0,
          1,
          fy * y * r,
          fy * y * r * r,
          fy * y * r * r * r,
          fy * (r + 2 * y * y),
          2 * fy * x * y,
        );
        const sigma = Math.max(0.6, Math.hypot(dx, dy) / 2);
        eq.row(idx, jx, dx, sigma);
        eq.row(idx, jy, dy, sigma);
      }
    }
    if (it === 9) break;
    const d = eq.solve();
    if (!d) return null;
    for (let i = 0; i < pose.length; i++) {
      const v = new V().fromArray(d, i * 6 + 3),
        angle = v.length();
      if (angle > 0.35) return null;
      pose[i].t.add(new V().fromArray(d, i * 6));
      if (angle)
        pose[i].q
          .premultiply(new Q().setFromAxisAngle(v.normalize(), angle))
          .normalize();
    }
    for (let j = 0; j < 9; j++) c[j] += d[B + j];
  }
  if (
    zones.size < 3 ||
    n < 45 ||
    residual > n * 2.25 ||
    residual > original + 0.03 * n ||
    Math.min(c[0], c[1]) < 320 ||
    Math.max(c[0], c[1]) > 1150 ||
    Math.hypot(c[2], c[3]) > 45 ||
    c
      .slice(4)
      .some((v, i) => !Number.isFinite(v) || Math.abs(v) > prior[i + 4] * 2)
  )
    return null;
  for (let i = -6; i <= 6; i++)
    for (let j = -8; j <= 8; j++) {
      const x = (i * 40) / F,
        y = (j * 40) / F,
        [u, v] = distort(x, y, c);
      const [a, b] = distort(x + 0.001, y, c),
        [d, e] = distort(x, y + 0.001, c);
      if (
        Math.abs(u) > 240 ||
        Math.abs(v) > 320 ||
        (a - u) * (e - v) - (b - v) * (d - u) < 0.05
      )
        return null;
    }
  return { c, rms: Math.sqrt(residual / n) };
}
// Render the same rectified image for display and tracking, with no JS
// per-pixel loop. Source texture coordinates use a top-left origin.
export function makeWarp({ c }, W, H) {
  const el = document.createElement("canvas");
  el.width = 480;
  el.height = 640;
  const gl = el.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
  });
  if (!gl) return null;
  const program = gl.createProgram();
  function shader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
    gl.deleteShader(s);
  }
  shader(
    gl.VERTEX_SHADER,
    "attribute vec2 p;varying vec2 a;void main(){a=p*vec2(240.,-320.);gl_Position=vec4(p,0.,1.);}",
  );
  shader(
    gl.FRAGMENT_SHADER,
    `precision highp float;varying vec2 a;uniform sampler2D tex;uniform vec4 K;uniform vec3 k;uniform vec2 t,size;
 void main(){vec2 p=a/${F.toFixed(7)};float r=dot(p,p);vec2 d=p*(1.+r*(k.x+r*(k.y+r*k.z)))+2.*p*dot(p,t)+t*r;
 gl_FragColor=texture2D(tex,vec2(.5)+(K.xy*d+K.zw)/size);}`,
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error("warp");
  gl.useProgram(program);
  const loc = (s) => gl.getUniformLocation(program, s),
    k = Math.max(480 / W, 640 / H);
  gl.uniform4fv(loc("K"), c.slice(0, 4));
  gl.uniform3fv(loc("k"), c.slice(4, 7));
  gl.uniform2f(loc("t"), c[8], c[7]);
  gl.uniform2f(loc("size"), W * k, H * k);
  const b = gl.createBuffer(),
    i = gl.getAttribLocation(program, "p");
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(i);
  gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return {
    draw(video, target) {
      if (gl.isContextLost()) throw Error("warp context");
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        video,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      target.drawImage(el, 0, 0);
    },
    dispose() {
      gl.deleteTexture(tex);
      gl.deleteBuffer(b);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
