#!/bin/sh
# (Re)démarrer le serveur sur le build courant, proprement : un `next start` périmé fait échouer les
# recettes pour les mauvaises raisons, et `pkill -f "next start"` tue le shell qui le prononce.
set -e
cd "$(dirname "$0")/.."
PID=$(ss -ltnp 2>/dev/null | grep -m1 ':3000 ' | sed -n 's/.*pid=\([0-9]*\).*/\1/p' || true)
if [ -n "$PID" ]; then kill "$PID" 2>/dev/null || true; sleep 1; fi
if [ "${1:-}" = "--build" ]; then npm run --silent build >/tmp/hsee-build.log 2>&1 || { tail -20 /tmp/hsee-build.log; exit 1; }; fi
nohup npx --no-install next start -H 0.0.0.0 -p 3000 >/tmp/hsee-server.log 2>&1 &
for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/login || true)
  [ "$code" = "200" ] && { echo "serveur prêt (build $(date -r .next/BUILD_ID 2>/dev/null +%H:%M:%S))"; exit 0; }
  sleep 1
done
echo "serveur pas prêt"; tail -5 /tmp/hsee-server.log; exit 1
