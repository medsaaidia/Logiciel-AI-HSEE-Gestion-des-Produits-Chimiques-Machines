#!/bin/sh
# (Re)démarrer le serveur sur le build courant, proprement.
# Supporte PORT (défaut 3000) et HSEE_LOG_DIR (défaut ./.next/logs, évite les fichiers /tmp prévisibles).
set -eu

cd "$(dirname "$0")/.."
PORT="${PORT:-3000}"
LOG_DIR="${HSEE_LOG_DIR:-.next/logs}"
mkdir -p "$LOG_DIR"
BUILD_LOG="$LOG_DIR/build.log"
SERVER_LOG="$LOG_DIR/server.log"

find_pid() {
  if command -v ss >/dev/null 2>&1; then
    ss -ltnp 2>/dev/null | grep -m1 ":${PORT} " | sed -n 's/.*pid=\([0-9]*\).*/\1/p' || true
  elif command -v lsof >/dev/null 2>&1; then
    lsof -tiTCP:"${PORT}" -sTCP:LISTEN 2>/dev/null | head -n1 || true
  fi
}

PID="$(find_pid)"
if [ -n "$PID" ]; then
  kill "$PID" 2>/dev/null || true
  for _ in 1 2 3 4 5; do
    kill -0 "$PID" 2>/dev/null || break
    sleep 1
  done
  kill -0 "$PID" 2>/dev/null && kill -9 "$PID" 2>/dev/null || true
fi

if [ "${1:-}" = "--build" ]; then
  npm run --silent build >"$BUILD_LOG" 2>&1 || { tail -20 "$BUILD_LOG"; exit 1; }
fi

nohup npx --no-install next start -H 0.0.0.0 -p "$PORT" >"$SERVER_LOG" 2>&1 &
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/login" || true)"
  if [ "$code" = "200" ]; then
    echo "serveur prêt sur :${PORT} (build $(date -r .next/BUILD_ID 2>/dev/null +%H:%M:%S || echo ok))"
    exit 0
  fi
  sleep 1
done

echo "serveur pas prêt sur :${PORT}"
tail -10 "$SERVER_LOG"
exit 1
