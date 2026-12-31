#!/bin/sh
set -eu
cd /opt/paper-ar-p7
test -f compose.yaml && test -f runtime/server.js && test -f data/studio.db || { echo "未找到原 P7 目录或数据库，请核对部署位置"; exit 1; }
test -d p71/public || { echo "请先解压升级包"; exit 1; }
backup="backup-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$backup/public"
cp runtime/server.js "$backup/"
cp runtime/public/editor.html runtime/public/editor.js "$backup/public/"
echo "原程序备份目录 $backup"
for f in account.js login.html auth.js; do
  install -m 644 "p71/$f" "runtime/$f"
done
docker compose exec paper-ar node account.js
install -m 644 p71/server.js runtime/server.js
for f in editor.html editor.js; do
  install -m 644 "p71/public/$f" "runtime/public/$f"
done
docker compose restart paper-ar
echo '请打开 https://ar.example.com/ar7/studio/ ，账号 admin'

