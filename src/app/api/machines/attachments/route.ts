import { NextRequest } from "next/server";
import { bad, ok, secured } from "@/lib/api";
import { EDIT_ROLES, MANAGE_ROLES } from "@/lib/roles";
import { MAX_STAGED_BYTES, dropStaged, inspectStaged, readStaged, sniffKind, stageFile } from "@/lib/machine-attachments";

/**
 * POST /api/machines/attachments — téléverser la photo du poste ou le manuel AVANT la machine.
 *
 * Le fichier ne peut pas être joint à l'INSERT (une pièce jointe est rattachée à une ligne du
 * registre), et attendre que la machine existe pour demander la photo laissait une page A4 sans
 * photo à chaque création. Le fichier est donc déposé dans `data/uploads/pending` sous un jeton, et
 * `POST /api/machines` (ou le PATCH du dossier) consomme ce jeton.
 *
 * Quand le fichier est un manuel, il est lu tout de suite : la réponse porte les valeurs que la
 * plateforme a retrouvées (tension, pression, puissance, masse, bruit, description de poste,
 * énergies, fonctions de sécurité), chacune avec la page et la ligne d'origine. Ce sont des
 * **propositions** — rien n'est écrit en base à ce stade, et ce qui n'a pas été trouvé reste vide.
 *
 * multipart { file, kind: "photo" | "manual" } → { token, name, size, mime, extract, warnings }
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest, { user }) => {
  const form = await req.formData().catch(() => null);
  if (!form) return bad("Formulaire multipart attendu.");
  const file = form.get("file");
  const kind = String(form.get("kind") ?? "manual").trim().toLowerCase();
  if (!(file instanceof File)) return bad("Champ « file » manquant.");
  if (kind !== "photo" && kind !== "manual") return bad("Type de pièce jointe attendu : photo ou manual.");
  const cap = MAX_STAGED_BYTES[kind];
  if (file.size > cap) return bad(`Fichier trop lourd pour ce type de pièce jointe : ${(cap / 1024 / 1024).toFixed(0)} Mo maximum.`);

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length < 8) return bad("Fichier vide.");
  const sniff = sniffKind(buffer, file.name);
  if (kind === "photo" && sniff !== "image") {
    return bad("La photo du poste doit être une image PNG ou JPEG — fichier refusé (contenu : " + (sniff || "inconnu") + ").");
  }
  if (kind === "manual" && sniff !== "pdf") {
    return bad(sniff === "ole"
      ? "Manuel refusé : c'est un ancien classeur Excel, pas un PDF. Joignez le PDF de la notice (la lecture des données de plaque ne marche qu'avec un PDF textuel)."
      : "Le manuel d'utilisation doit être un PDF — un scan image sera accepté mais rien ne pourra en être lu.");
  }

  try {
    const info = stageFile({ kind, buffer, name: file.name, mime: file.type, by: user.name, byId: user.id });
    const { extract, warning } = await inspectStaged(info.token);
    const warnings = [warning].filter(Boolean) as string[];
    if (sniff === "pdf" && extract && (extract as any).chars < 800) {
      warnings.push("texte très court dans ce PDF : le dossier devra être complété à la main");
    }
    return ok({ item: { ...info, extract, warnings } }, { status: 201 });
  } catch (e: any) {
    return bad(String(e?.message ?? e).slice(0, 300));
  }
});

/**
 * DELETE /api/machines/attachments — `{ token }` : l'agent a changé d'avis, le dépôt est retiré.
 * Sans cet appel le fichier attendrait son échéance dans `data/uploads/pending`.
 */
export const DELETE = secured(EDIT_ROLES, async (req: NextRequest, { user }) => {
  const body = await req.json().catch(() => ({}) as any);
  const token = String(body?.token ?? "");
  if (!token) return bad("Jeton attendu : { token }.");
  try {
    const { info } = readStaged(token); // le jeton doit exister, sinon l'annulation n'a pas de sens
    const isOwner = (info.by_id != null && info.by_id === user.id) || (info.by_id == null && info.by === user.name);
    if (!isOwner && !MANAGE_ROLES.includes(user.role)) {
      return bad("Vous ne pouvez supprimer qu'un fichier que vous avez téléversé.", 403);
    }
    dropStaged(token);
    return ok({ ok: true });
  } catch (e: any) {
    const status = typeof e?.status === "number" ? e.status : (e instanceof Error && /410/.test(String(e.message)) ? 410 : 400);
    return bad(String(e?.message ?? e).slice(0, 200), status);
  }
});

