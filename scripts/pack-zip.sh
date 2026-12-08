#!/usr/bin/env bash
# Archive reproductible sans suppression des données ni arrêt du serveur.
# Une sauvegarde SQLite cohérente est créée avant le ZIP. Exclure les dépôts
# temporaires et les sorties ne les supprime jamais du poste de l'utilisateur.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PARENT="$(dirname "$ROOT")"; NAME="$(basename "$ROOT")"
OUT="${1:-$PARENT/hsee-platform.zip}"
OUT="$(node -e 'console.log(require("path").resolve(process.argv[1]))' "$OUT")"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/$NAME/data"
cd "$ROOT"
node - "$TMP/$NAME/data/hsee.db" <<'NODE'
const Database=require('better-sqlite3');
const db=new Database('data/hsee.db',{readonly:true});
db.backup(process.argv[2]).then(()=>{db.close();console.log('  sauvegarde SQLite cohérente créée');}).catch(e=>{console.error(e);process.exit(1)});
NODE
cd "$PARENT"
zip -rq "$TMP/archive.zip" "$NAME" \
  -x "$NAME/node_modules/*" -x "$NAME/.next/*" -x "$NAME/.git/*" -x "$NAME/.env.local" \
  -x "$NAME/*.tsbuildinfo" -x "$NAME/exports/*" -x "$NAME/data/exports/*" \
  -x "$NAME/out-fds/*" -x "$NAME/out-machines/*" -x "$NAME/out-report/*" \
  -x "$NAME/data/hsee.db" -x "$NAME/data/hsee.db-wal" -x "$NAME/data/hsee.db-shm" \
  -x "$NAME/data/uploads/pending/*" -x "$NAME/data/imports/*" -x "$NAME/**/__pycache__/*"
(cd "$TMP" && zip -q "$TMP/archive.zip" "$NAME/data/hsee.db")
mkdir -p "$(dirname "$OUT")"
mv "$TMP/archive.zip" "$OUT"
echo "  archive : $OUT ($(stat -c%s "$OUT") octets)"
cd "$ROOT"
npm run --silent verify:zip -- --archive "$OUT"
