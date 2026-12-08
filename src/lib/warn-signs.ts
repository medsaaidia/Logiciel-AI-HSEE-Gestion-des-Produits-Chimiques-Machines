/*
 * Le dictionnaire de pictogrammes de danger, côté plateforme.
 *
 * L'artwork et les légendes viennent du corpus ISO 7010 (`./iso-7010-warn`, généré depuis les
 * SVG de Wikimedia Commons par `tools/iso7010/gen-warn.py`). Ce fichier, lui, est écrit à la
 * main : il dit *quel* signe montre *quel* danger du registre, et il laisse volontairement des
 * risques sans pictogramme. Un risque sans signe normalisé s'imprime sans signe — la page ne
 * remplace pas un danger qu'aucun signe ISO ne décrit par le triangle générique, ce qui ferait
 * croire à un avertissement « général » là où l'annexe attend un message précis.
 */

import { RISK_WARN_SIGNS, WARN_SIGN_LABELS, warnSignFromManualCitation, type WarnSignKey } from "./iso-7010-warn";

export type { WarnSignKey };
export { WARN_SIGN_LABELS, RISK_WARN_SIGNS };

/**
 * Mots par lesquels un danger du registre désigne le signe. Table courte et relue : elle ne sert
 * qu'à *choisir* un pictogramme déjà autorisé pour la famille de risque, jamais à en inventer un.
 */
const HAZARD_WORDS: Partial<Record<WarnSignKey, string[]>> = {
  crush: ["écrasement", "ecrasement", "pincement", "cisaille", "crush"],
  hand: ["main", "doigt", "hand", "finger"],
  rollers: ["galet", "rouleau", "entraînement", "pinch", "roller", "nip"],
  voltage: ["électrique", "electrique", "tension", "électricité", "voltage", "arc"],
  pressure: ["pression", "comprimé", "comprime", "hydrauliqu", "pneumatiqu", "accumulateur", "pressure"],
  hotsurface: ["chaud", "brûlure", "brulure", "surface chaude", "hot ", "burn"],
  flammable: ["inflammable", "combustible", "flammable", "huile"],
  poison: ["toxique", "poison", "vénéneux"],
  corrosive: ["corrosif", "corrosive", "acide", "soude"],
  biohazard: ["biolog", "biohazard", "laboratoire"],
  explosive: ["explos", "déton", "deton"],
  fall: ["chute", "hauteur", "fall"],
  stumble: ["trébuch", "trepib", "obstacle au sol", "stumble"],
  forklift: ["chariot", "cariste", "forklift", "transpalette"],
  overhead: ["charge suspendue", "élingu", "eling", "overhead", "grue"],
  remotestart: ["démarrage", "demarrage", "télécommand", "remote", "relance"],
  laser: ["laser"],
  ionising: ["radioact", "ionisan", "rayonnement ionisan"],
  nonionising: ["non ionisan", "non-ionisan", "micro-onde", "hf"],
  optical: ["optique", "uv", "infrarouge", "flash", "éblou"],
  generic: [],
};

/** Le code ISO que le manuel cite lui-même (« W012 »), s'il en cite un — la source reste le manuel. */
export function citedWarnCode(text: string): WarnSignKey | null {
  const m = /(?:ISO\s*(?:7010\s*[-– ]?)?)?\bW\s?(0?\d{1,3})\b/i.exec(String(text ?? ""));
  return m ? warnSignFromManualCitation(`W${m[1]}`) : null;
}

/**
 * Le signe d'une ligne de danger. Priorités, dans l'ordre : le code cité par le manuel, le signe
 * dont le danger prononce le mot, le premier signe admis pour la famille de risque. `null` veut
 * dire « aucun signe normalisé ne décrit ce danger » — la page l'imprime alors sans pictogramme.
 */
export function warnSignFor(riskKey: string, hazardText: string, manualText = ""): WarnSignKey | null {
  const cited = citedWarnCode(manualText);
  if (cited) return cited;
  const allowed = (RISK_WARN_SIGNS as Record<string, WarnSignKey[]>)[riskKey] ?? [];
  if (!allowed.length) return null;
  const low = ` ${String(hazardText ?? "").toLowerCase()} `;
  const byWord = allowed.find(k => (HAZARD_WORDS[k] ?? []).some(w => low.includes(w.toLowerCase())));
  return byWord ?? allowed[0] ?? null;
}

/** Le texte de sécurité à écrire sous le signe, dans la langue demandée. */
export function warnSignCaption(key: WarnSignKey, lang: "fr" | "en"): string {
  const l = WARN_SIGN_LABELS[key];
  return lang === "en" ? l.en : l.fr;
}
