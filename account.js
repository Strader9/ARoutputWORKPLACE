import { randomBytes, scryptSync } from "node:crypto";
import { existsSync, writeFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
const path = resolve(process.env.DATA_DIR || "data", "admin.json");
if (existsSync(path) && !process.argv.includes("--reset")) {
  console.log("admin 已配置，原密码保持不变。");
  process.exit(0);
}
if (!process.stdin.isTTY) throw Error("请在交互式终端执行");
const silent = new Writable({
  write(chunk, encoding, done) {
    done();
  },
});
const rl = createInterface({
  input: process.stdin,
  output: silent,
  terminal: true,
});
const ask = (msg) =>
  new Promise((ok) => {
    process.stdout.write(msg);
    rl.question("", (v) => {
      process.stdout.write("\n");
      ok(v);
    });
  });
try {
  const password = await ask("为 admin 设置密码（12–128 个字符，输入不显示） ");
  if (
    [...password].length < 12 ||
    [...password].length > 128 ||
    !password.trim()
  )
    throw Error("密码长度不符合要求");
  if (password !== (await ask("再次输入密码 ")))
    throw Error("两次密码不一致，未修改");
  const salt = randomBytes(24).toString("hex");
  const hash = scryptSync(password, salt, 64, {
    N: 32768,
    maxmem: 67108864,
  }).toString("hex");
  const temp = path + "." + salt;
  writeFileSync(temp, JSON.stringify({ salt, hash }), {
    mode: 0o600,
    flag: "wx",
  });
  renameSync(temp, path);
  console.log("admin 密码已设置。");
} finally {
  rl.close();
}
