import express from "express";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const server = express()
  .use(express.static("public"))
  .listen(18992, "127.0.0.1");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:18992/placement.js");
  for (const raw of [true, false]) {
    const report = await page.evaluate(async (raw) => {
      const T = await import("/lib/three.js");
      const { runSpatial } = await import("/spatial-xr.js");
      const renderer = new T.WebGLRenderer({ alpha: true });
      const scene = new T.Scene(),
        root = new T.Group(),
        stage = document.createElement("div");
      document.body.append(stage);
      root.matrixAutoUpdate = false;
      scene.add(root);
      const ctx = Object.assign(document.createElement("canvas"), {
        width: 480,
        height: 640,
      }).getContext("2d");
      const gl = renderer.getContext(),
        tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        2,
        2,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([
          0, 0, 255, 255, 0, 0, 255, 255, 255, 0, 0, 255, 255, 0, 0, 255,
        ]),
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindTexture(gl.TEXTURE_2D, null);
      renderer.resetState();
      let draw, resolve;
      const ready = new Promise((r) => (resolve = r));
      const session = Object.assign(new EventTarget(), {
        async end() {
          this.dispatchEvent(new Event("end"));
        },
        async requestReferenceSpace() {
          return new EventTarget();
        },
        async requestHitTestSource() {
          return {};
        },
      });
      const reference = new EventTarget();
      const report = { reads: 0, created: 0 };
      Object.defineProperty(navigator, "xr", {
        configurable: true,
        value: {
          async requestSession(mode, options) {
            report.required = options.requiredFeatures;
            return session;
          },
        },
      });
      window.XRRigidTransform = class {
        constructor(p, q) {
          this.matrix = new T.Matrix4()
            .makeRotationFromQuaternion(new T.Quaternion(q.x, q.y, q.z, q.w))
            .setPosition(p.x, p.y, p.z).elements;
        }
      };
      Object.assign(renderer.xr, {
        setSession: async () => {},
        getReferenceSpace: () => reference,
        getBinding: () => (raw ? { getCameraImage: () => tex } : {}),
      });
      renderer.setAnimationLoop = (cb) => {
        draw = cb;
        resolve();
      };
      const render = renderer.render.bind(renderer);
      renderer.render = (s, c) => {
        if (s !== scene) render(s, c);
      };
      let pose,
        lost = false,
        x = 0;
      const frame = {
        getViewerPose() {
          return {
            views: [
              {
                camera: {},
                projectionMatrix: new T.PerspectiveCamera(45, 0.75, 0.01, 100)
                  .projectionMatrix.elements,
                transform: {
                  matrix: new T.Matrix4().makeTranslation(x, 0, 0).elements,
                },
              },
            ],
          };
        },
        getHitTestResults: () => [
          {
            getPose: () => ({
              transform: {
                matrix: new T.Matrix4()
                  .makeRotationX(Math.PI / 2)
                  .setPosition(0, 0, -0.54).elements,
              },
            }),
          },
        ],
        async createAnchor(transform) {
          pose = transform;
          report.created++;
          return { anchorSpace: {}, delete() {} };
        },
        getPose() {
          return lost ? null : { transform: pose };
        },
      };
      const run = runSpatial({
        renderer,
        scene,
        root,
        stage,
        ctx,
        width: 0.18,
        item: {},
        advance() {},
        ready: async () => {},
        detect: async () => {
          report.reads++;
          report.colors = [
            ctx.getImageData(40, 20, 1, 1).data[0],
            ctx.getImageData(40, 610, 1, 1).data[2],
          ];
          return {
            m: true,
            pose: new T.Matrix4().makeTranslation(-x / 0.18, 0, -3),
          };
        },
      });
      await ready;
      const step = async (i) => {
        x = i * 0.03;
        draw(i * 120, frame);
        await new Promise((r) => setTimeout(r, 0));
      };
      await step(0);
      if (!raw) stage.querySelectorAll("button")[2].click();
      for (let i = 1; i < 6; i++) await step(i);
      report.locked = root.visible;
      report.matrix = root.matrix.elements.slice();
      lost = true;
      await step(6);
      report.lost = !root.visible;
      lost = false;
      await step(7);
      report.restored = root.visible;
      stage.querySelector("button").click();
      await run;
      report.closed = !stage.children.length && !renderer.xr.enabled;
      renderer.dispose();
      return report;
    }, raw);
    console.log(raw ? "auto" : "manual", report);
    assert(report.required.includes("anchors"));
    assert.equal(report.created, 1);
    assert(report.locked && report.lost && report.restored && report.closed);
    assert(
      Math.abs(report.matrix[12]) < 1e-6 &&
        Math.abs(report.matrix[14] + 0.54) < 1e-6 &&
        Math.abs(report.matrix[0] - 0.18) < 1e-6,
    );
    assert.equal(report.reads, raw ? 3 : 0);
    if (raw) assert.deepEqual(report.colors, [255, 255]);
  }
} finally {
  await browser.close();
  server.close();
}
