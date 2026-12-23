#!/usr/bin/env bash
# Archive reproductible sans suppression des données ni arrêt du serveur.
# Par défaut, les secrets (.env*) et la base SQLite (data/hsee.db*) sont exclus.
# Passez --with-db (ou HSEE_PACK_WITH_DB=1) pour inclure une sauvegarde cohérente de data/hsee.db
# et les pièces jointes de data/uploads/, puis exécuter verify:zip.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PARENT="$(dirname "$ROOT")"; NAME="$(basename "$ROOT")"

WITH_DB="${HSEE_PACK_WITH_DB:-0}"
OUT=""
for arg in "$@"; do
  if [[ "$arg" == "--with-db" ]]; then
    WITH_DB=1
  elif [[ -z "$OUT" ]]; then
    OUT="$arg"
  fi
done
OUT="${OUT:-$PARENT/hsee-platform.zip}"
OUT="$(node -e 'console.log(require("path").resolve(process.argv[1]))' "$OUT")"

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
cd "$PARENT"

EXCLUDES=(
  -x "$NAME/node_modules/*" -x "$NAME/.next/*" -x "$NAME/.git/*"
  -x "$NAME/.env" -x "$NAME/.env.*"
  -x "$NAME/*.tsbuildinfo" -x "$NAME/*.zip"
  -x "$NAME/exports/*" -x "$NAME/data/exports/*"
  -x "$NAME/out-fds/*" -x "$NAME/out-machines/*" -x "$NAME/out-report/*" -x "$NAME/out-*/"
  -x "$NAME/data/hsee.db" -x "$NAME/data/hsee.db-wal" -x "$NAME/data/hsee.db-shm" -x "$NAME/data/hsee.db-journal"
  -x "$NAME/data/uploads/pending/*" -x "$NAME/data/imports/*" -x "$NAME/**/__pycache__/*"
)
if [[ "$WITH_DB" != "1" ]]; then
  EXCLUDES+=(-x "$NAME/data/uploads/*")
fi

zip -rq "$TMP/archive.zip" "$NAME" "${EXCLUDES[@]}"

# Conserve explicitement .env.example (seul modèle public non secret)
if [[ -f "$ROOT/.env.example" ]]; then
  zip -q "$TMP/archive.zip" "$NAME/.env.example"
fi

if [[ "$WITH_DB" == "1" ]]; then
  mkdir -p "$TMP/$NAME/data"
  cd "$ROOT"
  node - "$TMP/$NAME/data/hsee.db" <<'NODE'
const Database = require('better-sqlite3');
const db = new Database('data/hsee.db', { readonly: true });
db.backup(process.argv[2]).then(() => { db.close(); console.log('  sauvegarde SQLite cohérente créée'); }).catch(e => { console.error(e); process.exit(1); });
NODE
  (cd "$TMP" && zip -q "$TMP/archive.zip" "$NAME/data/hsee.db")
fi

mkdir -p "$(dirname "$OUT")"
mv "$TMP/archive.zip" "$OUT"
echo "  archive : $OUT ($(stat -c%s "$OUT") octets)"
if [[ "$WITH_DB" == "1" ]]; then
  cd "$ROOT"
  npm run --silent verify:zip -- --archive "$OUT"
else
  echo "  note : base SQLite et uploads exclus (utilisez --with-db pour une archive complète)."
fi
