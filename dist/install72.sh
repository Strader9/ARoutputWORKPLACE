#!/bin/sh
set -eu
cd /opt/paper-ar-p7
test -f compose.yaml && test -f data/studio.db && test -f data/admin.json && test -f runtime/auth.js || { echo "请先核对 P7.1 单账号安装目录"; exit 1; }
files='server.js public/app.js public/editor.html public/editor.js public/view.js public/player.html public/vio-worker.js'
backup="backup-before-p72-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$backup/public"
for f in $files; do
  test -s "p72/$f"
  cp -p "runtime/$f" "$backup/$f"
done
echo "Backup /opt/paper-ar-p7/$backup"
for f in $files; do
  install -m 644 "p72/$f" "runtime/$f"
done
docker compose restart paper-ar
i=0
until curl -fsS --max-time 3 http://127.0.0.1:8871/ar7/studio/login -o /dev/null; do
  i=$((i+1))
  if [ "$i" -ge 12 ]; then
    echo "Check docker compose logs --tail 60 paper-ar"
    echo "Rollback: sh p72/rollback.sh $backup"
    exit 1
  fi
  sleep 1
done
echo "P7.2 ready: https://ar.example.com/ar7/studio/"

