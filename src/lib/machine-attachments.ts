/*
 * Pièces jointes apportées au moment d'enregistrer une machine.
 *
 * La photo du poste et le manuel d'utilisation servent à la fiche de sécurité au poste ; les demander
 * *après* l'enregistrement faisait qu'une machine nouvelle arrivait sans rien, et qu'une campagne de
 * mise à jour du parc se terminait avec des pages A4 « Photo : à joindre ». Comme un document est
 * rattaché à une ligne du registre (`machine_documents.machine_id`), il fallait un endroit où poser le
 * fichier entre le choix du fichier et l'INSERT.
 *
 * C'est ce dossier : `data/uploads/pending`. Un téléversement y est écrit sous un jeton aléatoire,
 * avec un sidecar JSON qui porte son nom d'origine ; il n'est ni lisible ni listable par une requête
 * — le jeton seul ouvre le fichier, et il n'est jamais réutilisé. À l'enregistrement de la machine,
 * `adoptStaged` déplace le fichier vers le dossier des documents et écrit la ligne qui va bien ; si
 * l'enregistrement n'a jamais lieu, `sweepPending` purge le dossier (un fichier qui traîne sur un
 * serveur n'est pas une donnée de sécurité, c'est un encombrement).
 *
 * Rien ici ne valide le contenu : la taille, le type et l'extension sont contrôlés par l'appelant
 * (la route), puis par `storeDocument` au moment de l'adoption. Le dépôt temporaire ne fait pas
 * sauter un contrôle, il ne fait que repousser l'écriture en base.
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { uploadFile, UPLOAD_DIR } from "./db";
import { AuthError } from "./auth";
import { readNameplateFromFile } from "./nameplate";
import { setMachinePhoto, storeDocument } from "./machines-db";
import { sanitizeSources } from "./machines";

const PENDING_DIR = path.join(UPLOAD_DIR, "pending");
/** au-delà de cet âge le fichier est orphelin : personne ne viendra plus le chercher */
const MAX_AGE_MINUTES = 240;
/** un jeton a cette forme, rien d'autre — c'est ce qui rend le chemin impossible à construire */
const TOKEN_RE = /^[0-9a-f]{24}$/;

export type StagedKind = "photo" | "manual";

export interface StagedInfo {
  token: string;
  name: string;
  mime: string;
  size: number;
  kind: StagedKind;
  by: string;
  by_id?: number | null;
  at: string;
}

const safeName = (name: string) => String(name || "document").replace(/[^\w.\-() ]+/g, "_").slice(0, 80);

function tokenPath(token: string) {
  if (!TOKEN_RE.test(token)) throw new AuthError(400, "Jeton de téléversement invalide.");
  return path.join(PENDING_DIR, token);
}

/** Le fichier est déposé, ses métadonnées avec. Retourne le jeton que `POST /api/machines` attendra. */
export function stageFile(input: { kind: StagedKind; buffer: Buffer; name: string; mime: string; by?: string; byId?: number | null }): StagedInfo {
  if (!Buffer.isBuffer(input.buffer) || !input.buffer.length) throw new AuthError(400, "Fichier vide.");
  const token = crypto.randomBytes(12).toString("hex");
  const info: StagedInfo = {
    token, kind: input.kind, name: safeName(input.name), mime: String(input.mime || ""),
    size: input.buffer.length, by: String(input.by || "système"), by_id: input.byId ?? null, at: new Date().toISOString().slice(0, 19),
  };
  fs.mkdirSync(PENDING_DIR, { recursive: true });
  fs.writeFileSync(tokenPath(token), input.buffer);
  fs.writeFileSync(`${tokenPath(token)}.json`, JSON.stringify(info));
  sweepPending();
  return info;
}

export function readStaged(token: string): { info: StagedInfo; buffer: Buffer } {
  const p = tokenPath(token);
  if (!fs.existsSync(p)) throw new AuthError(410, "Ce téléversement a expiré ou a déjà été enregistré : choisissez à nouveau le fichier.");
  let info: StagedInfo;
  try {
    info = JSON.parse(fs.readFileSync(`${p}.json`, "utf8")) as StagedInfo;
  } catch {
    throw new AuthError(500, "Métadonnées de téléversement illisibles : retéléversez le fichier.");
  }
  return { info, buffer: fs.readFileSync(p) };
}

/** Le dépôt temporaire n'existe que pour le quart d'heure qui suit le choix du fichier. */
export function sweepPending(maxAgeMinutes = MAX_AGE_MINUTES): { removed: number } {
  if (!fs.existsSync(PENDING_DIR)) return { removed: 0 };
  const cutoff = Date.now() - maxAgeMinutes * 60_000;
  let removed = 0;
  for (const f of fs.readdirSync(PENDING_DIR)) {
    const full = path.join(PENDING_DIR, f);
    try {
      if (fs.statSync(full).mtimeMs >= cutoff) continue;
      fs.rmSync(full, { force: true });
      fs.rmSync(`${full}.json`, { force: true });
      if (!f.endsWith(".json")) removed++;
    } catch { /* un fichier disparu pendant le balayage n'est pas une erreur à remonter */ }
  }
  return { removed };
}

/** Le jeton est consommé : la machine est écrite, ou l'agent a changé d'avis. */
export function dropStaged(token: string): void {
  const p = tokenPath(token);
  try { fs.rmSync(p, { force: true }); fs.rmSync(`${p}.json`, { force: true }); } catch { /* idem */ }
}

export function pendingDirExists(): boolean { return fs.existsSync(PENDING_DIR); }
export const PENDING_PATH_FOR_TESTS = PENDING_DIR;

/* ------------------------------------------------- ce que le fichier doit peser */

/** Plafonds à l'entrée : la photo se prend au téléphone, le manuel pèse souvent 30 Mo. */
export const MAX_STAGED_BYTES: Record<StagedKind, number> = {
  photo: 15 * 1024 * 1024,
  manual: 40 * 1024 * 1024,
};

/** Le contenu doit correspondre à l'extension : un .pdf qui est en fait un .exe n'entre pas. */
export function sniffKind(buffer: Buffer, name: string): "pdf" | "image" | "ole" | "" {
  const b = buffer.subarray(0, 1024);
  if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "pdf";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image";
  if (b.length >= 4 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return "ole";
  void name;
  return "";
}

/**
 * Le fichier déposé est tout de suite lu, quand c'est un manuel : l'écran d'enregistrement doit pouvoir
 * proposer ses valeurs pendant que l'agent le remplit, pas après coup. Une lecture qui échoue
 * n'empêche pas le dépôt — le document sera joint quand même, seule la proposition tombe.
 */
export async function inspectStaged(token: string): Promise<{ info: StagedInfo; extract: Record<string, unknown> | null; warning: string }> {
  const { info, buffer } = readStaged(token);
  if (info.kind !== "manual") return { info, extract: null, warning: "" };
  try {
    const r = await readNameplateFromFile(buffer, info.mime || "application/pdf");
    return {
      info,
      warning: r.scanned ? "manuel scanné sans couche texte : rien à lire automatiquement, saisir le dossier à la main" : "",
      extract: {
        proposals: r.proposals, hits: r.hits, safety_functions: r.safety_functions,
        hazard_sources: r.hazard_sources, family_votes: r.family_votes, year_installed: r.year_installed,
        chars: r.chars, pages: r.pages, warnings: r.warnings,
        // la provenance que le formulaire renverra telle quelle à l'enregistrement
        field_sources: sanitizeSources(Object.fromEntries(r.hits
          .filter(h => !h.field.includes(":"))
          .map(h => [h.field, { from: "manuel", page: h.page, line: h.quote, by: info.by, at: info.at.slice(0, 10) }])), info.by),
      },
    };
  } catch (e: any) {
    return { info, extract: null, warning: `manuel illisible : ${String(e?.message ?? e).slice(0, 160)}` };
  }
}

/**
 * La machine existe (elle vient d'être créée) : les fichiers en attente rejoignent son dossier.
 *
 * Une pièce jointe qui n'a pas pu être adoptée ne doit jamais faire perdre la machine — l'INSERT est
 * déjà validé et la fiche au poste peut être complétée depuis le dossier. D'où les `warnings`
 * remontées plutôt que l'exception.
 */
export async function adoptStaged(user: any, machineId: number, tokens: unknown): Promise<{ attached: { token: string; kind: StagedKind; document_id: number; name: string }[]; warnings: string[] }> {
  const attached: { token: string; kind: StagedKind; document_id: number; name: string }[] = [];
  const warnings: string[] = [];
  const list = Array.isArray(tokens) ? tokens.slice(0, 8) : [];
  for (const raw of list) {
    const token = String(raw ?? "");
    if (!token) continue;
    try {
      const { info, buffer } = readStaged(token);
      const doc = await storeDocument({
        user, machineId, kind: info.kind, buffer, fileName: info.name, mime: info.mime,
        title: info.kind === "photo" ? "Photo du poste" : "Manuel d'utilisation",
      });
      if (info.kind === "photo") {
        try { setMachinePhoto(user, machineId, doc.id); }
        catch (e: any) { warnings.push(`photo jointe au dossier mais non retenue pour la page A4 : ${String(e?.message ?? e).slice(0, 140)}`); }
      }
      attached.push({ token, kind: info.kind, document_id: doc.id, name: info.name });
      if (doc.warning) warnings.push(`${info.name} : ${doc.warning}`);
      dropStaged(token);
    } catch (e: any) {
      warnings.push(`pièce jointe non enregistrée (${String(e?.message ?? e).slice(0, 140)}) — la machine est au dossier, joignez le fichier depuis son dossier de documents`);
    }
  }
  return { attached, warnings };
}

/** Ce qu'un document déjà au dossier contient comme données de plaque : la même lecture, en relecture. */
export async function readStoredDocument(fileName: string): Promise<Buffer | null> {
  const p = uploadFile(fileName);
  return p ? fs.readFileSync(p) : null;
}
