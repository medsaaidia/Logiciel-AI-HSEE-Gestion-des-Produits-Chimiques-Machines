/*
 * Recette « écrans » — chaque page de l'application doit répondre, et aucune ne doit mélanger un hook
 * client dans un composant serveur.
 *
 * Deux moitiés, parce que les deux pannes ne se voient pas au même endroit :
 *  · la moitié **statique** (sans serveur, `npm run test:pages:offline`) lit chaque `page.tsx` : un
 *    composant serveur qui appelle `useLang()`, `useToast()` ou `useState()` plante à la première
 *    requête en production — `next dev` est plus permissif que `next start`, et un test qui ne
 *    parcourt que les API ne le verra jamais. C'est exactement la panne trouvée le 2026-11-28 sur
 *    « /sds » et « /compliance » : 2 des 23 écrans rendaient une erreur 500 pour tous les comptes ;
 *  · la moitié **HTTP** demande chaque route au serveur et vérifie qu'elle rend une page (200), avec un
 *    `<title>`, une langue posée sur `<html>`, et ni marqueur d'erreur React ni page blanche. Une route
 *    volontairement retirée doit répondre une redirection motivée, pas un 404 muet.
 *
 * Le nombre de pages n'est pas codé en dur : la liste se construit depuis `src/app`, donc une page
 * ajoutée sans écran de contrôle est vue par ce test.
 */
import fs from "fs";
import path from "path";

const ROOT = path.join(__dirname, "..");
const BASE = process.env.HSEE_BASE ?? "http://127.0.0.1:3000";
const OFFLINE = process.argv.includes("--offline");

let pass = 0, fails = 0;
function check(cond: boolean, label: string, extra = "") {
  if (cond) { pass++; console.log(`  PASS  ${label}${extra ? `   ${extra}` : ""}`); }
  else { fails++; console.log(`  FAIL  ${label}${extra ? `   ${extra}` : ""}`); }
}
const section = (t: string) => console.log(`\n── ${t} ──`);

/** Toutes les pages déclarées, en chemins d'URL (`(app)` est un groupe de route, pas un segment). */
function pageRoutes(): string[] {
  const out: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        const name = e.name;
        if (name.startsWith("(") || name.startsWith("[")) { walk(path.join(dir, name), name.startsWith("(") ? prefix : `${prefix}/[${name.slice(1, -1)}]`); continue; }
        walk(path.join(dir, name), `${prefix}/${name}`);
      } else if (e.name === "page.tsx") {
        out.push(prefix || "/");
      }
    }
  };
  walk(path.join(ROOT, "src/app"), "");
  return out.sort();
}

const CLIENT_HOOKS = /\b(useLang|useToast|useSite|useMachineAreas|usePathname|useSearchParams|useState|useEffect|useRef|useMemo)\s*\(/g;

function isClientFile(src: string) {
  const first = src.replace(/^\uFEFF/, "").split("\n").find(l => l.trim());
  return /^['"](use client|use server)['"]/.test(String(first ?? "").trim());
}

/* ------------------------------------------------------------------ A · le statique */

function sectionStatic(pages: string[]) {
  section("A · aucun hook client dans un composant serveur (la panne du 2026-11-28)");
  const offenders: string[] = [];
  const declared: string[] = [];
  for (const file of (function collect(dir: string): string[] {
    const out: string[] = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...collect(p));
      else if (/page\.tsx$/.test(e.name)) out.push(p);
    }
    return out;
  })(path.join(ROOT, "src/app"))) {
    const src = fs.readFileSync(file, "utf-8");
    declared.push(file);
    if (isClientFile(src)) continue;                       // un écran client a le droit à ses hooks
    const used = [...src.matchAll(CLIENT_HOOKS)].map(m => m[1]);
    if (used.length) offenders.push(`${path.relative(ROOT, file)} → ${[...new Set(used)].join(", ")}`);
  }
  check(offenders.length === 0,
    "chaque page rendue côté serveur se passe des hooks du client",
    offenders.slice(0, 4).join(" · ") || `${declared.length} pages contrôlées`);

  const dynamic = declared.filter(f => /export const dynamic = ['"]force-dynamic['"]/.test(fs.readFileSync(f, "utf-8")));
  check(dynamic.length > 0,
    "les écrans qui lisent la base se déclarent dynamiques (jamais figés au build)",
    `${dynamic.length}/${declared.length} pages en force-dynamic`);
  // une page qui lit la base sans se déclarer dynamique et sans toucher une API dynamique (le cookie de
  // session en est une) serait capturée au build et servirait un parc périmé à tous les comptes.
  // Le contrôle est syntaxique : il ne remplace pas la moitié HTTP, qui relit la page réellement rendue
  const suspects: string[] = [];
  for (const f of declared) {
    const src = fs.readFileSync(f, "utf-8");
    if (isClientFile(src)) continue;
    if (/force-dynamic/.test(src)) continue;
    const readsDb = /from ['"]@\/lib\/db['"]|listMachines|dashboardParc/.test(src);
    const dynamicApi = /getSessionUser|cookies\(|headers\(/.test(src);
    if (readsDb && !dynamicApi) suspects.push(path.relative(ROOT, f));
  }
  check(suspects.length === 0, "aucune page serveur lisant la base sans se déclarer dynamique ni lire la session", suspects.slice(0, 3).join(" · ") || "aucun suspect");
  check(pages.length >= 20, `la liste des routes est complète (${pages.length} pages)`, pages.length ? "" : "aucune page trouvée");

  // les trois écrans de secours du groupe : sans eux, une page qui lève rend une réponse 500 nue —
  // c'est comme ça que « /sds » est resté hors service sans qu'aucun test ne bronche (revue du 2026-11-28)
  const SECOURS: [string, RegExp[], string][] = [
    // des motifs séparés, pas une fenêtre de N caractères : un commentaire ajouté dans le fichier ne
    // doit pas faire croire qu'un écran de secours a disparu
    ["src/app/(app)/error.tsx", [/'use client'/, /onClick=\{reset\}/], "un filet d'écran, client, qui propose de réessayer"],
    ["src/app/(app)/loading.tsx", [/export default function/], "un état de chargement pendant que la page est rendue"],
    ["src/app/(app)/not-found.tsx", [/export default function/], "une page « adresse inconnue » qui renvoie au tableau de bord"],
    ["src/app/not-found.tsx", [/export \{ default \} from '\.\/\(app\)\/not-found'/], "une adresse hors application reprise par le même écran"],
  ];
  for (const [file, shapes, label] of SECOURS) {
    const f = path.join(ROOT, file);
    const src = fs.existsSync(f) ? fs.readFileSync(f, "utf-8") : "";
    const okFile = !!src && shapes.every(rx => rx.test(src));
    check(okFile, `l'écran de secours est en place : ${label}`, fs.existsSync(f) ? "" : `absence de ${file}`);
  }

  // un écran de liste qui ne relit qu'une page d'API tronque silencieusement le registre : le contrôle lit
  // les appels que le composant émet (c'est la règle du projet pour ce qu'une réponse JSON ne montre pas)
  const lists = [
    "machines/MachinesClient.tsx", "chemicals/ChemicalsClient.tsx",
    "inventory/InventoryClient.tsx", "audit/AuditClient.tsx",
  ];
  const truncated: string[] = [];
  for (const rel of lists) {
    const f = path.join(ROOT, "src/app/(app)", rel);
    if (!fs.existsSync(f)) { truncated.push(`${rel} : introuvable`); continue; }
    const src = fs.readFileSync(f, "utf-8");
    const calls = [...src.matchAll(/(?:fetchOk|fetch)\(\s*[`"']([^`"']*\/api\/[^`"']*)[`"']/g)].map(m => m[1]);
    const onePage = calls.filter(u => /limit=\d+/.test(u) && !u.includes("page="));
    // fetchPages() relie toutes les pages à la place du composant : c'est la forme autorisée
    if (/fetchPages\(/.test(src) && !/fetchOk\(['"`]\/api\/\w+\?limit=\d+['"`]\)/.test(src)) continue;
    if (onePage.length) truncated.push(`${rel.split("/").pop()} → ${onePage[0]}`);
  }
  section("A2 · le tableau se lit aussi sans souris");
  const allTsx = (function walk(d: string): string[] {
    const o: string[] = [];
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) o.push(...walk(f));
      else if (e.name.endsWith(".tsx")) o.push(f);
    }
    return o;
  })(path.join(ROOT, "src"));
  let thTotal = 0; const thBare: string[] = [];
  const rowsBare: string[] = [];
  for (const f of allTsx) {
    const src = fs.readFileSync(f, "utf-8");
    for (const m of src.matchAll(/<th\b[^>]*>/g)) {
      thTotal += 1;
      if (!m[0].includes("scope=")) thBare.push(path.relative(ROOT, f));
    }
    // une balise JSX ne se découpe pas au premier chevron : `onKeyDown={e => …}` en porte à l'intérieur.
    // on scanne donc jusqu'au chevron qui ferme la balise, hors accolades
    for (const m of src.matchAll(/<tr\b/g)) {
      let i = m.index + m[0].length, depth = 0, tag = "";   // un tableau de correspondance na pas de .end()
      while (i < src.length) {
        const c = src[i];
        if (c === "{") depth++;
        else if (c === "}") depth--;
        else if (c === ">" && depth === 0) break;
        tag += c; i++;
      }
      if (/onClick=/.test(tag) && !/tabIndex/.test(tag)) rowsBare.push(path.relative(ROOT, f));
    }
  }
  check(thBare.length === 0, `toute cellule d'en-tête dit à quel axe elle s'applique`, thBare.length ? `${thBare.length}/${thTotal} sans scope : ${[...new Set(thBare)].slice(0, 2).join(", ")}` : `${thTotal} en-têtes, tous avec scope`);
  check(rowsBare.length === 0, "une ligne cliquable se parcourt aussi au clavier", rowsBare.length ? [...new Set(rowsBare)].slice(0, 2).join(", ") : "aucune ligne cliquable sans tabindex");

  section("A3 · les écrans n'ont pas de mot anglais non déclaré");
  //  le sélecteur de langue est FR/EN et le dictionnaire est indexé par le français : une chaîne écrite
  //  en anglais dans le JSX ne passe donc par `tr()` ni par `t()` — elle se lit en anglais quel que soit
  //  le compte. La passe de traduction du 2026-11-28 en a repris 29 ; ce compteur est un cliquet : il
  //  ne doit pas monter, et il baisse à chaque famille d'écrans traduite.
  const ATTRS = ["placeholder", "title", "description", "label", "confirmLabel", "cancelLabel", "subtitle", "help"];
  const EN_WORDS = /\b(the|and|of|to|for|with|Save|Cancel|Add|Edit|Delete|Search|No |All |Clear|Copy|Loading|Are you|Upload|Download|Retry|Remove|Close|Open)\b/;
  const FR_WORDS = /\b(le |la |les |des |pour |avec |enregistrer|annuler|aucun|rechercher|ajouter|supprimer|effacer)/i;
  let english = 0; const where = new Map<string, number>();
  for (const file of allTsx) {
    const src = fs.readFileSync(file, "utf-8");
    if (!/^'use client'/m.test(src)) continue;
    for (const a of ATTRS) {
      // les deux écritures comptent : title="…" et title={tr("…")} — seule la première est une chaîne nue
      for (const m of src.matchAll(new RegExp(`\\b${a}=(?:"|\\{")([^"]{9,90})"(?:\\}|")`, "g"))) {
        if (EN_WORDS.test(m[1]) && !FR_WORDS.test(m[1]) && !/[{}]/.test(m[1])) { english += 1; where.set(path.relative(ROOT, file), (where.get(path.relative(ROOT, file)) ?? 0) + 1); }
      }
    }
    for (const m of src.matchAll(/>\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ’' ,.:%/()!?-]{9,70})\s*</g)) {
      const s = m[1].trim();
      if (EN_WORDS.test(s) && !FR_WORDS.test(s) && !/[{}]/.test(s) && !/tr\(|t\(/.test(s)) { english += 1; where.set(path.relative(ROOT, file), (where.get(path.relative(ROOT, file)) ?? 0) + 1); }
    }
  }
  const CAP = 16;   // mesuré le 2026-11-28, après la passe de traduction des 29 libellés de texte
  for (const [f, n] of [...where.entries()].sort((a, b) => b[1] - a[1])) console.log(`  info  ${f} : ${n}`);
  check(english <= CAP, `${english} chaîne(s) anglaise(s) non traduite(s) dans les écrans, sur un plafond de ${CAP}`,
    english ? [...where.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f, n]) => `${f.split("/").slice(-1)[0]} (${n})`).join(" · ") : "le plafond est à zéro : retirer le cliquet");

  check(truncated.length === 0,
    "aucun écran de liste ne se contente d'une seule page de l'API",
    truncated.length ? `tronque : ${truncated.join(" · ")}` : `${lists.length} listes contrôlées`);
}

/* ------------------------------------------------------------------ B · le rendu */

async function login(email: string, password: string) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

/** Les routes qui ont un paramètre se testent avec une ligne réellement en base. */
async function resolve(route: string, cookie: string) {
  if (!route.includes("[")) return route;
  const kind = route.startsWith("/chemicals") ? "chemicals" : "machines";
  const res = await fetch(`${BASE}/api/${kind}?limit=1`, { headers: { cookie } });
  const body: any = await res.json().catch(() => ({} as any));
  const item = (body.items ?? [])[0];
  if (!item?.id) return null;
  return route.replace(/\[\w+\]/, String(item.id));
}

// `/safety-sheets` a été retiré le 2026-11-25 et `/` aiguille selon la session : une redirection
// motivée vaut réponse — mais seulement si sa destination répond, ce qui est contrôlé à chaque fois

async function sectionHttp(pages: string[], cookie: string) {
  section("B · chaque page répond, avec son titre et sa langue");
  const bad: string[] = [];
  const sizes: [string, number][] = [];
  for (const route of pages) {
    const url = await resolve(route, cookie);
    if (!url) { bad.push(`${route} : aucune ligne en base pour tester`); continue; }
    const res = await fetch(`${BASE}${url}`, { headers: { cookie }, redirect: "manual" });
    const loc = res.headers.get("location") ?? "";
    const text = res.status === 200 ? await res.text() : "";
    if (res.status === 200) {
      sizes.push([route, text.length]);
      const title = /<title>([^<]{4,})<\/title>/.exec(text)?.[1] ?? "";
      const lang = /<html[^>]*\blang="([a-z]{2})"/i.exec(text)?.[1] ?? "";
      const crash = /Application error|Unhandled Runtime Error|Internal Server Error|__next_error__/.test(text);
      if (crash || !title || !lang || text.length < 1200) {
        bad.push(`${route} → ${[crash && "erreur rendue", !title && "sans titre", !lang && "sans lang", text.length < 1200 && `${text.length} o`].filter(Boolean).join(", ")}`);
      }
    } else if (res.status === 307 || res.status === 302 || res.status === 308) {
      // une redirection est une réponse, pas une panne — mais elle doit avoir une destination qui répond :
      // « /safety-sheets » pointe sur l'écran qui l'a remplacé, « / » sur le tableau de bord
      if (!loc) { bad.push(`${route} : redirection sans destination (${res.status})`); continue; }
      const target = await fetch(loc.startsWith("http") ? loc : `${BASE}${loc}`, { headers: { cookie }, redirect: "manual" });
      if (target.status !== 200) bad.push(`${route} → ${res.status} vers ${loc}, qui répond ${target.status}`);
      sizes.push([`${route} ↪ ${loc}`, 0]);
    } else {
      bad.push(`${route} → HTTP ${res.status}${loc ? ` (vers ${loc})` : ""}`);
    }
  }
  check(bad.length === 0, `les ${pages.length} pages répondent en 200 (ou redirigent quand elles sont retirées)`, bad.slice(0, 4).join(" | ") || "aucune panne");

  const total = sizes.reduce((a, [, n]) => a + n, 0);
  const heaviest = [...sizes].sort((a, b) => b[1] - a[1])[0];
  const median = sizes.length ? [...sizes].sort((a, b) => a[1] - b[1])[Math.floor(sizes.length / 2)][1] : 0;
  console.log(`  info  poids du premier rendu : médiane ${Math.round(median / 1024)} Ko · total ${Math.round(total / 1024)} Ko · le plus lourd ${heaviest ? `${heaviest[0]} (${Math.round(heaviest[1] / 1024)} Ko)` : "—"}`);
  // le registre est la seule page dont le premier rendu porte toutes les lignes (le client paginate à
  // 12) : tant que c'est un choix assumé il se mesure, il ne se devine pas
  if (sizes.some(([r]) => r === "/machines")) {
    const heavy = (sizes.find(([r]) => r === "/machines")?.[1] ?? 0) > 800 * 1024;
    console.log(`  info  /machines sert ${heavy ? "un premier rendu de plus de 800 Ko" : "un premier rendu sous 800 Ko"} — le seuil où paginer côté serveur se discute (voir docs/REVISION-HSEE.md)`);
  }

  // le droit de lire est commun, le geste d'écrire ne doit pas apparaître là où il est refusé : le
  // contrôle porte sur le bouton lui-même (son infobulle est propre à la ligne gated par `canEdit`)
  const op = await login("operator@leoni.tn", "Oper@2026!");
  const asOp = await fetch(`${BASE}/machines`, { headers: { cookie: op }, redirect: "manual" });
  const opText = asOp.status === 200 ? await asOp.text() : "";
  const hseeText = await (await fetch(`${BASE}/machines`, { headers: { cookie } })).text();
  const GATE = "Reprendre le tableur de l";
  check(asOp.status === 200, "un opérateur ouvre le registre du parc", `HTTP ${asOp.status}`);
  check(new RegExp(GATE).test(hseeText) && !new RegExp(GATE).test(opText),
    "le geste d'import se montre au compte qui peut écrire, pas à celui qui ne peut pas",
    `hsee ${new RegExp(GATE).test(hseeText) ? "vu" : "absent"} · opérateur ${new RegExp(GATE).test(opText) ? "vu — fuite" : "absent"}`);
}

/* ------------------------------------------------------------------ C · les garde-fous du serveur */

async function sectionGuards(cookie: string) {
  section("C · une écriture ne vient que de l'application, et un droit d'écran est un droit d'API");
  const mailIds: number[] = [];
  // 1 · le cookie de session est en `SameSite=None` (iframe) : sans contrôle d'origine, un onglet
  //     ouvert ailleurs pourrait écrire avec la session du poste
  const cross = await fetch(`${BASE}/api/auth/lang`, {
    method: "POST", headers: { cookie, "content-type": "application/json", origin: "https://phishing.example" },
    body: JSON.stringify({ lang: "en" }),
  });
  check(cross.status === 403, "un POST venant d'une autre adresse est refusé", `HTTP ${cross.status}`);
  const same = await fetch(`${BASE}/api/auth/lang`, {
    method: "POST", headers: { cookie, "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ lang: "fr" }),
  });
  check(same.status === 200, "le même POST, venu de l'application, passe", `HTTP ${same.status}`);
  const headless = await fetch(`${BASE}/api/chemicals?limit=1`, { headers: { cookie, origin: "https://phishing.example" } });
  check(headless.status === 200, "une lecture reste ouverte à une autre origine (les exports et liens directs)")
    ;
  // un TLS monté en amont du serveur change le port visible du navigateur : le nom d'hôte fait foi,
  // le port non. Un autre nom d'hôte — même sur le même poste — reste refusé (contrôle ci-dessus)
  const port = new URL(BASE).port || "80";
  const alias = await fetch(`${BASE}/api/auth/lang`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json", origin: `${new URL(BASE).protocol}//${new URL(BASE).hostname}:8443` },
    body: JSON.stringify({ lang: "fr" }),
  });
  check(alias.status === 200,
    "le même nom d'hôte sur un autre port passe (TLS en amont, passeur d'atelier)",
    `port du serveur ${port} · HTTP ${alias.status}`);
  const other = await fetch(`${BASE}/api/auth/lang`, {
    method: "POST", headers: { cookie, "content-type": "application/json", origin: "http://localhost:8443" },
    body: JSON.stringify({ lang: "fr" }),
  });
  check(other.status === 403, "un autre nom d'hôte, même sur le même poste, reste refusé", `HTTP ${other.status}`);
  const nocors = await fetch(`${BASE}/api/auth/lang`, {
    method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ lang: "fr" }),
  });
  check(nocors.status === 200,
    "une requête sans en-tête Origine passe : curl, tâche planifiée, intégration au jeton",
    `HTTP ${nocors.status}`);

  // 2 · ce que l'écran cache derrière un rôle doit être refusé par l'API, pas seulement masqué
  const op = await login("operator@leoni.tn", "Oper@2026!");
  const ghost = 2_000_000_000;
  const asOp = await fetch(`${BASE}/api/alerts/mail/${ghost}`, {
    method: "POST", headers: { cookie: op, "content-type": "application/json", origin: BASE }, body: JSON.stringify({ action: "sent" }),
  });
  const asHsee = await fetch(`${BASE}/api/alerts/mail/${ghost}`, {
    method: "POST", headers: { cookie, "content-type": "application/json", origin: BASE }, body: JSON.stringify({ action: "sent" }),
  });
  check(asOp.status === 403 && asHsee.status === 404,
    "marquer un message d'alerte comme envoyé demande le droit d'écrire, pas seulement une session",
    `opérateur ${asOp.status} · encadrement ${asHsee.status} (404 = la route répond, seule l'id est fictif)`);

  // 3 · les sessions expirées ne s'empilent plus : la connexion en cours les a retirées
  if (!OFFLINE && fs.existsSync(path.join(ROOT, "data", "hsee.db"))) {
    const Database = require("better-sqlite3");
    const db = new Database(path.join(ROOT, "data", "hsee.db"), { readonly: true, fileMustExist: true });
    const stale = db.prepare("SELECT COUNT(*) n FROM sessions WHERE expires_at < datetime('now')").get().n;
    const live = db.prepare("SELECT COUNT(*) n FROM sessions").get().n;
    db.close();
    check(stale === 0, "aucune session expirée ne dort dans la base", `${stale} périmée(s) · ${live} en tout`);
    check(live > 0, `la table de sessions vit (${live} lignes)`, "");
  }
}

async function main() {
  const pages = pageRoutes();
  console.log(`\nrecette « écrans » — ${pages.length} pages déclarées${OFFLINE ? " (sans serveur)" : ""}`);
  sectionStatic(pages);
  if (OFFLINE) {
    console.log(`\n== ${pass} PASS / ${fails} FAIL ==  (moitié HTTP non exécutée : npm run test:pages pour la lancer)`);
  } else {
    const cookie = await login("hsee@leoni.tn", "Hsee@2026!");
    if (!cookie) { console.log("  FAIL  connexion HSEE impossible — serveur lancé ?"); fails++; }
    else { await sectionHttp(pages, cookie); await sectionGuards(cookie); }
    console.log(`\n== ${pass} PASS / ${fails} FAIL ==`);
  }
  if (fails) { console.log("ALL ERREURS"); process.exit(1); }
  console.log("ALL PASS");
}
main().catch(e => { console.error("ERREUR DU TEST :", e?.message ?? e); process.exit(1); });
