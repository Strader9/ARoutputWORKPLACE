import express from "express";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
const derive = promisify(scrypt);
export function studioAuth(base, dir) {
  const router = express.Router();
  const url = new URL(base);
  const path = url.pathname.replace(/\/$/, "") + "/studio/";
  const secure = url.protocol === "https:";
  if (!secure && !["127.0.0.1", "localhost"].includes(url.hostname))
    throw Error("创作端需要 HTTPS");
  const name = secure ? "__Host-PaperStudio" : "PaperStudioLocal";
  const options = { httpOnly: true, sameSite: "lax", path: "/", secure };
  const lifetime = 7 * 86400000;
  const recent = [],
    sessions = new Map();
  let active = 0;
  router.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
    });
    if (
      !["GET", "HEAD"].includes(req.method) &&
      req.headers.origin !== url.origin
    )
      return res.sendStatus(403);
    if (req.originalUrl.split("?")[0] === path.slice(0, -1))
      return res.redirect(303, path);
    try {
      res.locals.admin = JSON.parse(readFileSync(dir + "/admin.json", "utf8"));
    } catch {
      return res
        .status(503)
        .send("创作账号尚未配置，请在服务器终端设置管理员密码。");
    }
    const raw = req.headers.cookie
      ?.split(/;\s*/)
      .find((c) => c.startsWith(name + "="));
    res.locals.id = raw?.slice(name.length + 1);
    for (const [key, s] of sessions)
      if (s.expires <= Date.now() || s.salt !== res.locals.admin.salt)
        sessions.delete(key);
    next();
  });
  router.get("/login", (_, res) =>
    res
      .type("html")
      .send(readFileSync("login.html", "utf8").replace("{{message}}", "")),
  );
  router.post(
    "/login",
    express.urlencoded({ extended: false, limit: "4kb" }),
    async (req, res) => {
      const fail = (status, msg) =>
        res
          .status(status)
          .type("html")
          .send(readFileSync("login.html", "utf8").replace("{{message}}", msg));
      const now = Date.now();
      while (recent.length && recent[0] < now - 60000) recent.shift();
      if (recent.length >= 12 || active >= 2)
        return fail(429, "尝试次数过多，请稍后再试。");
      recent.push(now);
      const { username, password } = req.body || {};
      if (typeof password !== "string" || [...password].length > 128)
        return fail(400, "请输入账号和密码。");
      const { salt, hash } = res.locals.admin;
      active++;
      try {
        const key = await derive(password, salt, 64, {
          N: 32768,
          maxmem: 67108864,
        });
        if (
          !timingSafeEqual(key, Buffer.from(hash, "hex")) ||
          username !== "admin"
        )
          return fail(401, "账号或密码不正确。");
      } finally {
        active--;
      }
      sessions.delete(res.locals.id);
      const id = randomBytes(32).toString("hex");
      if (sessions.size >= 24) sessions.delete(sessions.keys().next().value);
      sessions.set(id, { salt, expires: now + lifetime });
      res
        .cookie(name, id, { ...options, maxAge: lifetime })
        .redirect(303, path);
    },
  );
  router.post("/logout", (_, res) => {
    sessions.delete(res.locals.id);
    res.clearCookie(name, options).redirect(303, path + "login");
  });
  router.use((req, res, next) => {
    if (!sessions.has(res.locals.id))
      return req.path === "/"
        ? res.redirect(303, path + "login")
        : res.status(401).json({ error: "请重新登录" });
    next();
  });
  return router;
}
