#!/usr/bin/env bash
# Produit les exemples du catalogue réellement servi — trois documents, dix fichiers — dans /home/user :
#   · la fiche sécurité au poste : page A4 + grille Excel, en français et en anglais ;
#   · la FDS simplifiée : page A4 + classeur, en français et en anglais ;
#   · les rapports d'inventaire : classeur d'inventaire HSEE + registre du parc machines.
# La machine d'exemple est montée pour l'occasion puis retirée du registre. Le manuel de travail est
# l'annexe 5 elle-même : c'est le document que l'établissement a fourni, et c'est lui qui alimente la
# génération — rien n'est simulé. Les fichiers d'une édition précédente sont effacés d'abord : le dossier
# d'exemples ne peut pas continuer à montrer un document que l'application ne produit plus (fiche
# d'analyse, checklist, fiche chimique — retirés le 2026-11-25).
set -euo pipefail
cd "$(dirname "$0")/.."
BASE=${HSEE_BASE:-http://127.0.0.1:3000}
ANNEXE="/home/user/uploads/Annexe 5 Fiches_sécurité Labo.pdf"
JAR=$(mktemp)
OUT=/home/user
# on ne laisse aucun exemple orphelin du catalogue : tout ce qui porte le préfixe est réécrit ici
rm -f "$OUT"/exemple-*.pdf "$OUT"/exemple-*.xlsx

curl -s -c "$JAR" -X POST "$BASE/api/auth/login" -H 'content-type: application/json' \
  -d '{"email":"hsee@leoni.tn","password":"Hsee@2026!"}' >/dev/null

BODY=$(mktemp)
cat > "$BODY" <<'JSON'
{
  "name": "Presse hydraulique PH-40 — exemple",
  "family": "presses",
  "site_code": "WTNSB",
  "status": "active",
  "criticality": "high",
  "position": "nef 1, ligne A, entre le convoyeur et la table de reprise",
  "manufacturer": "HYDROTEST",
  "model": "F4-400",
  "year_installed": 2019,
  "safety_functions": ["e-stop", "interlock", "two_hand", "guard"],
  "hazard_sources": ["électrique BT", "hydraulique sous pression", "cinématique (organes en rotation)"],
  "notes": "Exemple de sortie de la plateforme : la page au poste se relit dans la langue du compte.",
  "poste_description": "Emboutissage de tôles inox 8/10e, cycle semi-automatique à deux opérateurs.",
  "products_handled": "Huile de coupe soluble HSC-20, nettoyant solvanté NS-4",
  "required_quals": "B1V/BC à jour, formation à la conduite d'un équipement de levage",
  "purge_note": "Purger l'accumulateur et attendre 2 minutes après l'arrêt, contre-bloquer le bélier.",
  "rated_voltage": "400 V · 3 ph · 50 Hz",
  "rated_pressure": "180 bar",
  "rated_power": "11 kW",
  "noise_level": "78 dB(A)",
  "machine_mass": "2 400 kg",
  "field_sources": {
    "rated_voltage": { "from": "manuel", "page": 2, "line": "Tension d'alimentation : 400 V · 3 ph · 50 Hz" },
    "rated_pressure": { "from": "manuel", "page": 2, "line": "Pression de service : 180 bar" },
    "noise_level": { "from": "plaque", "line": "plaque signalétique côté pupitre" }
  }
}
JSON
MID=$(curl -s -b "$JAR" -X POST "$BASE/api/machines" -H 'content-type: application/json' --data-binary @"$BODY" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
rm -f "$BODY"
echo "  machine $MID"
# un pas qui échoue ne doit pas laisser d'exemple au registre : le piège retire la machine, ses
# documents et ses fichiers, comme le ferait la fin normale du script
# le piège court aussi sur EXIT : un `exit 1` explicite (contrôle de signature, par exemple) ne
# déclenche pas ERR, et sans lui la machine d'exemple resterait au registre
cleanup() { [ -f "$JAR" ] || return 0; [ -n "${MID:-}" ] && curl -s -b "$JAR" -o /dev/null -X DELETE "$BASE/api/machines/$MID" >/dev/null 2>&1; rm -f /tmp/figure-manuel-exemple.png /tmp/manuel-exemple-avec-figure.pdf; }
trap cleanup ERR EXIT

curl -s -b "$JAR" -X POST "$BASE/api/machines/$MID/documents" -F "kind=manual" \
  -F "title=Annexe 5 — Fiches sécurité (manuel de travail)" -F "version=08.2023" -F "issuer=LEONI HSEE" \
  -F "file=@$ANNEXE;type=application/pdf" >/dev/null
echo "  manuel joint (l'annexe 5, telle que fournie)"

# — la photo du poste, reprise d'un « manuel » : on monte un PDF d'exemple qui contient une figure,
# et c'est cette figure qui devient la photo de la page au poste (la voie que l'annexe laisse ouverte).
python3 - <<'FIG'
import struct, zlib, pathlib
W, H = 300, 200
def px(x, y):
    if y > H - 26: return (18, 22, 28)                      # sol
    if 60 <= x < 220 and 40 <= y < H - 26: return (86, 96, 110)   # corps de machine
    if 150 <= x < 186 and 66 <= y < 100: return (249, 168, 0)     # pupitre, bouton d'arrêt
    if 20 <= x < 40 and 40 <= y < H - 26: return (32, 40, 52)     # convoyeur
    return (236, 239, 243)
raw = bytearray()
for y in range(H):
    raw.append(0)
    for x in range(W):
        raw += bytes(px(x, y))
def chunk(t, b): return struct.pack(">I", len(b)) + t + b + struct.pack(">I", zlib.crc32(t + b) & 0xffffffff)
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b"")
pathlib.Path("/tmp/figure-manuel-exemple.png").write_bytes(png)
FIG
node_modules/.bin/tsx -e "(async () => {
const fs = require('node:fs');
const { PDFDocument } = require('pdf-lib');
const doc = await PDFDocument.create();
const font = await doc.embedFont('Helvetica');
const png = await doc.embedPng(fs.readFileSync('/tmp/figure-manuel-exemple.png'));
const page = doc.addPage([595, 842]);
page.drawText('HYDROTEST PH-40 — vue du poste et commandes (extrait de la notice)', { x: 46, y: 786, size: 10, font });
page.drawText('Le bouton rouge d’arrêt d’urgence est coté opérateur, sur le pupitre.', { x: 46, y: 770, size: 8.5, font });
page.drawImage(png, { x: 60, y: 520, width: 300, height: 200 });
fs.writeFileSync('/tmp/manuel-exemple-avec-figure.pdf', Buffer.from(await doc.save()));
})().catch(e => { console.error(String(e && e.message || e)); process.exit(1); });"
curl -s -b "$JAR" -X POST "$BASE/api/machines/$MID/documents" -F "kind=manual" \
  -F "title=Notice HYDROTEST PH-40 — pages de sécurité (exemple)" -F "version=1.0" -F "issuer=HYDROTEST" \
  -F "file=@/tmp/manuel-exemple-avec-figure.pdf;type=application/pdf" >/dev/null
FIGDOC=$(curl -s -b "$JAR" "$BASE/api/machines/$MID/documents" | python3 -c 'import json,sys; d=json.load(sys.stdin)["items"]; print([x["id"] for x in d if "Notice HYDROTEST" in x["title"]][0])')
FIGID=$(curl -s -b "$JAR" -X POST "$BASE/api/machines/$MID/documents/$FIGDOC/figure" \
  -H 'content-type: application/json' -d '{"page":1}' | python3 -c 'import json,sys; print(json.load(sys.stdin)["item"]["document_id"])')
echo "  figure reprise du manuel d'exemple → photo du poste (document $FIGID)"

curl -s -b "$JAR" -X POST "$BASE/api/machines/$MID/generate" -H 'content-type: application/json' -d '{"ai":false}' >/dev/null
FID=$(curl -s -b "$JAR" "$BASE/api/machines/$MID" | python3 -c 'import json,sys; print(json.load(sys.stdin)["fiches"][0]["id"])')
echo "  fiche $FID générée à partir du manuel"

for lang in fr en; do
  curl -s -b "$JAR" "$BASE/api/machines/$MID/fiches/$FID/export?fmt=pdf&gabarit=poste&lang=$lang" \
    -o "$OUT/exemple-fiche-au-poste_${lang}.pdf"
  curl -s -b "$JAR" "$BASE/api/machines/$MID/fiches/$FID/export?fmt=xlsx&gabarit=poste&lang=$lang" \
    -o "$OUT/exemple-grille-au-poste_${lang}.xlsx"
done
echo "  quatre fichiers écrits (A4 et grille, fr et en)"

# — la chimie : la FDS simplifiée dans ses deux formats, en les tirant du même produit (le classeur est
#   relu sur la page : ce ne sont pas deux saisies) —
CID=$(curl -s -b "$JAR" "$BASE/api/chemicals?limit=1" | python3 -c 'import json,sys; print(json.load(sys.stdin)["items"][0]["id"])')
for lang in fr en; do
  curl -s -b "$JAR" "$BASE/api/chemicals/$CID/fds?fmt=pdf&lang=$lang"  -o "$OUT/exemple-fds-simplifiee_${lang}.pdf"
  curl -s -b "$JAR" "$BASE/api/chemicals/$CID/fds?fmt=xlsx&lang=$lang" -o "$OUT/exemple-fds-simplifiee-classeur_${lang}.xlsx"
done
echo "  FDS simplifiée : deux formats, deux langues (produit $CID)"

# — les rapports d'inventaire (classeur HSEE + registre du parc) —
curl -s -b "$JAR" "$BASE/api/reports/export"  -o "$OUT/exemple-rapport-inventaire.xlsx"
curl -s -b "$JAR" "$BASE/api/reports/machines" -o "$OUT/exemple-parc-machines.xlsx"
for f in "$OUT"/exemple-rapport-inventaire.xlsx "$OUT"/exemple-parc-machines.xlsx; do
  head -c 2 "$f" | grep -q PK || { echo "  ÉCART : $f n'est pas un classeur OOXML"; exit 1; }
done
echo "  deux classeurs d'inventaire écrits et relus (signature ZIP)"

cleanup
echo "  machine d'exemple retirée du registre"
rm -f "$JAR"
ls -l "$OUT"/exemple-*.pdf "$OUT"/exemple-*.xlsx | awk '{printf "  %9d o  %s\n",$5,$9}'
