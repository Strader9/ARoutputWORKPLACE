import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { chromium } from "playwright-core";

const dir = fs.mkdtempSync(os.tmpdir() + "/test-studio-"),
  salt = randomBytes(16).toString("hex"),
  password = randomBytes(16).toString("hex");
fs.writeFileSync(
  dir + "/admin.json",
  JSON.stringify({
    salt,
    hash: scryptSync(password, salt, 64, {
      N: 32768,
      maxmem: 67108864,
    }).toString("hex"),
  }),
);
const port = 20000 + Math.floor(Math.random() * 10000),
  base = "http://127.0.0.1:" + (port + 1) + "/ar7",
  studio = base + "/studio/";
const svc = spawn(process.execPath, ["server.js"], {
  windowsHide: true,
  cwd: process.argv[2] || ".",
  env: {
    ...process.env,
    EMPTY_STUDIO: "0",
    DATA_DIR: dir,
    PORT: port,
    PUBLIC_ORIGIN: base,
    NODE_ENV: "production",
  },
});
svc.stderr.pipe(process.stderr);
let b;
try {
  b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    args: ["--enable-unsafe-swiftshader"],
  });
  const p = await b.newPage({
      viewport: { width: 1366, height: 768 },
      hasTouch: true,
    }),
    errors = [];
  p.setDefaultTimeout(12000);
  p.on("pageerror", (e) => errors.push(e.message));
  for (let i = 0; i < 30; i++) {
    try {
      if ((await fetch(studio)).ok) break;
    } catch {}
    await p.waitForTimeout(120);
  }
  await p.goto(studio);
  await p.fill("[name=password]", password);
  await p.click("button");
  await p.waitForSelector("#viewport canvas");
  const api = async (path, data) =>
    p.evaluate(
      async ([path, data]) => {
        const r = await fetch(
          "./api/" + path,
          data
            ? {
                headers: {
                  "content-type": "application/json",
                  "X-Studio": "1",
                },
                method: "POST",
                body: JSON.stringify(data),
              }
            : {},
        );
        if (!r.ok) throw Error(await r.text());
        return r.json();
      },
      [path, data],
    );
  const x = () => p.inputValue("#x"),
    click = (id) => p.click("#" + id);

  const key = (k) => p.keyboard.press(k),
    val = async (id) => +(await p.inputValue("#" + id));
  const wait = () =>
    p.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  const center = async () => {
    const r = await p.locator("#viewport").boundingBox();
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  const input = async (k, v, done = "Enter") => {
    const field = p.locator('[data-field="' + k + '"]');
    await field.fill(String(v));
    await field.press(done);
  };
  async function drag(x, y, u, v, cancel = false) {
    const [a, b] = await center();
    await p.mouse.move(a + x, b + y);
    await p.mouse.down();
    await p.mouse.move(a + x + u, b + y + v, { steps: 8 });
    const changed = await val("x");
    if (cancel) await key("Escape");
    await p.mouse.up();
    await wait();
    return changed;
  }
  const scene = await p.inputValue("#scenes"),
    initial = await api("scenes/" + scene);
  await key("w");
  await wait();
  assert(await p.isVisible("#editDock"));
  assert.notEqual(await drag(55, 0, 38, 0, true), 0);
  assert.equal(await x(), "0");
  assert(await p.isDisabled("#undo"));
  await drag(55, 0, 40, 0);
  assert((await val("x")) > 10);
  await click("undo");
  assert.equal(await x(), "0");
  assert(await p.isDisabled("#undo"));
  assert.notEqual(await drag(85, 38, -30, 24, true), 0);
  assert(await p.isEnabled("#redo"));
  await click("redo");
  assert((await val("x")) > 10);
  await click("undo");
  console.log("PASS handle and body cancel, grouped undo, retained redo");
  await input("x", 3.25);
  await input("z", 4.56, "Escape");
  assert.equal(await val("z"), 0);
  await key("ArrowRight");
  await key("ArrowRight");
  await key("Shift+ArrowRight");
  assert.equal(await val("x"), 5.35);
  await key("Control+z");
  assert.equal(await val("x"), 3.25);
  await key("PageUp");
  assert.equal(await val("z"), 1);
  await click("settingsBtn");
  await p.selectOption("#linearStep", "10");
  await p.selectOption("#angleStep", "45");
  await click("settingsBtn");
  await click("snapTool");
  await key("ArrowRight");
  assert.equal(await val("x"), 10);
  await key("e");
  await key("PageDown");
  assert.equal(await val("rz"), -45);
  await key("r");
  await key("ArrowUp");
  assert.equal(await val("width"), 160);
  await click("snapTool");
  await input("width", 156);
  await click("resetModel");
  await key("w");
  await input("z", 7.25);
  await click("lockModel");
  await key("ArrowRight");
  assert.equal(await val("x"), 0);
  assert(!(await p.isVisible("#editDock")));
  await click("lockModel");
  await click("toggleModel");
  await key("PageDown");
  assert.equal(await val("z"), 7.25);
  await click("toggleModel");
  console.log(
    "PASS keyboard, field commit and cancel, custom snap, lock and visibility",
  );
  await p.click('[data-view=".58,.45"]');
  await wait();
  for (const perspective of [false, true]) {
    if (perspective) {
      await click("settingsBtn");
      await p.check("#perspective");
      await click("settingsBtn");
      await wait();
    }
    await drag(-82, -36, 36, 15);
    console.log("oblique", perspective, await x(), await val("z"));
    assert(Math.abs(await val("x")) > 2);
    assert.equal(await val("z"), 7.25);
    await click("undo");
    await wait();
    assert.equal(await val("x"), 0);
  }
  await click("settingsBtn");
  await p.uncheck("#perspective");
  await click("settingsBtn");
  await click("reset");
  await wait();
  await p.keyboard.down("Alt");
  await drag(55, 0, 20, 24);
  await p.keyboard.up("Alt");
  assert.equal(await val("x"), 0);
  await click("reset");
  console.log("PASS orthographic and perspective drag on card plane, Alt pan");
  await key("e");
  await input("rz", 22);
  await key("r");
  await input("width", 80);
  await key("w");
  const align = async (i) => {
    await click("alignToggle");
    await p.locator("#alignGrid button").nth(i).click();
    await wait();
  };
  await click("alignToggle");
  await p.fill("#inset", "110");
  assert(await p.locator("#alignGrid button").first().isDisabled());
  await p.fill("#inset", "0");
  await click("alignClose");
  await align(0);
  const left = await val("x"),
    top = await val("y");
  assert(left < 0 && top > 0);
  await click("alignToggle");
  await p.fill("#inset", "6");
  await click("alignClose");
  await align(0);
  assert(Math.abs((await val("x")) - left - 6) < 0.02);
  assert(Math.abs((await val("y")) - top + 6) < 0.02);
  const xs = [],
    ys = [];
  for (let i = 0; i < 9; i++) {
    await align(i);
    xs.push(await val("x"));
    ys.push(await val("y"));
    assert.equal(await val("z"), 7.25);
  }
  for (let i = 0; i < 9; i++) {
    assert.equal(xs[i], xs[i % 3]);
    assert.equal(ys[i], ys[i - (i % 3)]);
  }
  assert(xs[0] < xs[1] && xs[1] < xs[2] && ys[0] > ys[3] && ys[3] > ys[6]);
  await click("undo");
  assert.equal(await val("x"), xs[7]);
  await click("redo");
  await click("save");
  const saved = await api("scenes/" + scene);
  assert.equal(saved.doc.node.x, xs[8]);
  assert.equal(saved.rev, initial.rev + 1);
  assert.equal(saved.live, null);
  console.log(
    "PASS rotated bounds, inset, all nine positions, persisted draft",
  );
  await click("full");
  await p.setViewportSize({ width: 390, height: 844 });
  await wait();
  await click("alignToggle");
  for (const width of [320, 390, 768, 1366]) {
    await p.setViewportSize({ width, height: 800 });
    for (const id of ["alignSheet", "editDock"]) {
      const box = await p.locator("#" + id).boundingBox();
      assert(
        box && box.x >= 0 && box.x + box.width <= width + 1 && box.y >= 0,
        "outside " + width + " " + id,
      );
    }
  }
  await click("alignClose");
  await p.setViewportSize({ width: 390, height: 844 });
  await wait();
  await key("q");
  await key("w");
  const session = await p.context().newCDPSession(p);
  const touch = (type, ...points) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  const [a, b0] = await center();
  await touch("touchStart", [a - 40, b0]);
  await touch("touchStart", [a - 40, b0], [a + 40, b0]);
  await touch("touchMove", [a - 74, b0], [a + 74, b0]);
  await touch("touchEnd");
  await wait();
  assert(parseInt(await p.innerText("#reset")) > 120);
  assert.equal(await val("x"), saved.doc.node.x);
  assert.equal(await val("z"), saved.doc.node.z);

  await click("full");
  await p.setViewportSize({ width: 1366, height: 768 });
  const upload = async (kind, path) => {
    const response = await p.request.post(studio + "api/assets/" + kind, {
      headers: {
        Origin: new URL(studio).origin,
        "X-Studio": "1",
        "content-type": "application/octet-stream",
      },
      data: fs.readFileSync(path),
    });
    assert(response.ok(), path + " " + response.status());
    return (await response.json()).id;
  };
  for (const name of ["dog", "heart", "flow", "sky", "long", "solar"]) {
    const solar = name === "solar";
    const config = solar
      ? { rx: 0, ry: 0 }
      : JSON.parse(fs.readFileSync("cards/" + name + ".json", "utf8"));
    const target = solar
      ? initial.doc.target
      : {
          ...initial.doc.target,
          image: await upload("image", "cards/" + name + ".jpg"),
          mind: await upload("mind", "cards/" + name + ".mind"),
        };
    const model = await upload(
      "model",
      solar ? "dist/Solar-System-AR.glb" : "kit/" + name + ".glb",
    );
    const created = await api("scenes", {
      ...initial.doc,
      title: name,
      target,
      node: {
        ...initial.doc.node,
        model,
        clip: "",
        tracks: [],
        effects: [],
        rx: config.rx,
        ry: config.ry,
        z: 5,
      },
    });
    await p.goto(studio + "?work=" + created.id);
    await p.waitForSelector("#openAlign:enabled", {
      state: "attached",
      timeout: 25000,
    });
    await click("openAlign");
    await p.click('[data-adjust="fitModel"]');
    await wait();
    const fitted = await val("width"),
      z = await val("z");
    assert(fitted > 0 && Number.isFinite(z));
    await align(0);
    const x1 = await val("x"),
      y1 = await val("y");
    await align(8);
    assert((await val("x")) > x1);
    assert((await val("y")) < y1);
    assert.equal(await val("width"), fitted);
    assert.equal(await val("z"), z);
    await click("undo");
    assert.equal(await val("x"), x1);
    assert.equal(await val("y"), y1);
    console.log("PASS fit, align and undo", name);
  }
  assert.deepEqual(errors, []);
  console.log("PASS narrow and focus layouts, pinch without changing draft");
} finally {
  await b?.close();
  svc.kill();
}
