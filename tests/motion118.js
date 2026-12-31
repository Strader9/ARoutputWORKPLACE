import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const app = express();
if (process.argv[2]) app.use(express.static(process.argv[2]));
const server = app.use(express.static("public")).listen(0, "127.0.0.1");
const b = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try {
  const page = await b.newPage();
  await page.goto(
    "http://127.0.0.1:" + server.address().port + "/placement.js",
  );
  const result = await page.evaluate(
    async (textureSeed) => {
      const { PreviewMotion, Placement } = await import("/placement.js");
      const { Group, Quaternion, Matrix4 } = await import("/lib/three.js");
      const cam = document.createElement("canvas");
      cam.width = 480;
      cam.height = 640;
      const c = cam.getContext("2d", { willReadFrequently: true });
      const capture = new PreviewMotion(),
        p = new Placement(new Group());
      const f = 320 / Math.tan(Math.PI / 8);
      const backdrop = document.createElement("canvas");
      backdrop.width = 1600;
      backdrop.height = 1600;
      const g = backdrop.getContext("2d");
      let seed = textureSeed;
      const random = () =>
        (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      for (let i = 0; i < 18000; i++) {
        g.fillStyle = "hsl(0 0% " + random() * 100 + "%)";
        g.fillRect(
          random() * 1600,
          random() * 1600,
          random() * 24,
          random() * 24,
        );
      }
      // Exclude first-time camera readback setup from motion timings.
      c.drawImage(backdrop, -540, -465);
      capture.capture(cam, 0, null);
      const results = [];
      for (const kind of ["slow", "pan", "drops", "hold", "combined"]) {
        p.clear();
        capture.reset();
        let t = 0,
          peak = 0,
          end = 0,
          hidden = 0,
          unverified = 0,
          visible = 0,
          frames = 0;
        const costs = [];
        function step(x, y, dt, first = false) {
          t += dt;
          c.fillStyle = "#101010";
          c.fillRect(0, 0, 480, 640);
          c.globalAlpha =
            kind === "combined" && t > 960 && t < 11100 ? 0.64 : 1;
          c.drawImage(backdrop, -540 + x, -465 + y);
          c.globalAlpha = 1;
          if (kind === "combined" && t > 0) {
            const u = 240 + 93 * Math.sin(t / 840);
            const halo = c.createRadialGradient(u, 305, 0, u, 305, 125);
            halo.addColorStop(0, "white");
            halo.addColorStop(0.71, "white");
            halo.addColorStop(1, "rgba(255,255,255,0)");
            c.fillStyle = halo;
            c.fillRect(u - 125, 180, 250, 250);
          }
          const start = performance.now();
          const motion = capture.capture(
            cam,
            t,
            null,
            p.referenceMotion,
            p.fixed,
            0.75,
          );
          costs.push(performance.now() - start);
          p.observe(
            first ? new Matrix4().makeTranslation(0, 0, -3) : null,
            t,
            null,
            true,
            "cam",
            false,
            t,
            true,
            motion,
          );
          const e = p.live?.elements;
          const err = e
            ? Math.hypot((-f * e[12]) / e[14] - x, (f * e[13]) / e[14] - y)
            : 999;
          const lost = !e || p.unverified(t);
          frames++;
          if (lost) unverified++;
          if (Math.abs(x) < 240 && Math.abs(y) < 320) {
            visible++;
            if (lost) hidden++;
          }
          peak = Math.max(peak, err);
          end = err;
        }
        step(0, 0, 0, true);
        if (kind === "slow") {
          for (let i = 1; i <= 120; i++)
            step(32 * Math.sin(i * 0.15), 36 * Math.sin(i * 0.09), 66);
        } else if (kind === "hold" || kind === "combined") {
          const n = kind === "hold" ? 20 : 4;
          const dt = kind === "hold" ? 50 : 145;
          for (let i = 1; i <= n; i++) step((404 * i) / n, (36 * i) / n, dt);
          for (let i = 1; i <= 120; i++)
            step(
              404 + 25 * Math.sin(i * 0.26),
              36 + 14 * Math.sin(i * 0.17),
              i % 17 === 0 && kind === "combined" ? 312 : 100,
            );
          for (let i = n; i >= 0; i--) step((404 * i) / n, (36 * i) / n, dt);
        } else {
          const dx = kind === "pan" ? 118 : 45,
            dy = kind === "pan" ? 33 : -15;
          for (let i = 1; i <= 8; i++) {
            const n = Math.min(i, 8 - i);
            step(n * dx, n * dy, kind === "pan" ? 66 : i % 2 ? 280 : 165);
          }
        }
        costs.sort((a, b) => a - b);
        results.push({
          kind,
          frames,
          unverified,
          visible,
          hidden,
          peak: +peak.toFixed(2),
          end: +end.toFixed(2),
          median: costs[Math.floor(costs.length * 0.5)],
          p95: costs[Math.floor(costs.length * 0.95)],
        });
      }
      // A blank interval longer than ten seconds and a different textured
      // scene must break the motion chain. Reconnect only on a real return.
      p.clear();
      capture.reset();
      let stamp = 0;
      function observe(x, y, dt, seed = false) {
        stamp += dt;
        c.fillStyle = "#101010";
        c.fillRect(0, 0, 480, 640);
        if (x !== null) c.drawImage(backdrop, -540 + x, -465 + y);
        const obs = capture.capture(
          cam,
          stamp,
          null,
          p.referenceMotion,
          p.fixed,
          0.75,
        );
        p.observe(
          seed ? new Matrix4().makeTranslation(0, 0, -3) : null,
          stamp,
          null,
          true,
          "cam",
          false,
          stamp,
          true,
          obs,
        );
        return p.live && !p.unverified(stamp) ? p.live.elements : null;
      }
      observe(0, 0, 0, true);
      const anchor = p.fixed.clone();
      for (let i = 1; i <= 6; i++) observe(i * 69, 0, 100);
      for (let i = 0; i < 20; i++)
        if (observe(null, 0, 600)) throw Error("blank scene accepted");
      for (let i = 0; i < 16; i++)
        if (observe(-510, 430 + i, 104))
          throw Error("unrelated scene accepted");
      if (observe(-62, 0, 200))
        throw Error("single frame recovered the anchor");
      let end = 999;
      for (let i = 1; i <= 6; i++) {
        const x = -62 + 6 * i;
        const e = observe(x, 0, 100);
        if (e) end = Math.hypot((-f * e[12]) / e[14] - x, (f * e[13]) / e[14]);
      }
      if (!p.fixed.equals(anchor))
        throw Error("background moved the world anchor");
      results.push({ kind: "gap", hidden: end >= 5 ? 1 : 0, end });
      // First 66 ms of a rapid yaw, before the next visual solution.
      if (p.cameraHeading) {
        const h = (t, a) => ({
          time: t,
          kind: "imu",
          q: new Quaternion(0, Math.sin(a / 2), 0, Math.cos(a / 2)),
        });
        p.clear();
        p.observe(
          new Matrix4().makeTranslation(0, 0, -3),
          0,
          h(0, 0),
          true,
          "cam",
          false,
          0,
          true,
        );
        const abrupt = h(66, 0.29);
        if (p.cameraHeading(abrupt, [h(33, 0)]).turnFrom !== undefined)
          throw Error("unsupported rotation");
        const heading = p.cameraHeading(abrupt, [h(33, 0.143)]);
        const pose = p.forFrame({ time: 66, clock: "cam" }, heading, 66);
        if (
          Math.abs(-pose.elements[12] / pose.elements[14] - Math.tan(0.29)) >
          0.001
        )
          throw Error("rotation delay");
      }
      return results;
    },
    Number(process.env.TEXTURE_SEED || 47),
  );
  console.table(result);
  if (!process.env.REPORT_ONLY)
    for (const r of result)
      assert(
        !r.hidden && !r.unverified && r.end < 5 && (r.peak ?? 0) < 12,
        r.kind,
      );
} finally {
  await b.close();
  server.close();
}
