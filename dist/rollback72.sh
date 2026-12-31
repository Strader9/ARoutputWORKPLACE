#!/bin/sh
set -eu
cd /opt/paper-ar-p7
backup=${1:-}
case "$backup" in
  */*|'') exit 1 ;;
  backup-before-p72-*) ;;
  *) exit 1 ;;
esac
files='server.js public/app.js public/editor.html public/editor.js public/view.js public/player.html public/vio-worker.js'
for f in $files; do test -s "$backup/$f"; done
for f in $files; do install -m 644 "$backup/$f" "runtime/$f"; done
docker compose restart paper-ar
