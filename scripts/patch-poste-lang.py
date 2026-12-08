"""Patch unique : câbler les libellés de l'A4 « au poste » sur le dictionnaire de la langue.

Le français reste mot pour mot ce que produisait le gabarit (le repli de `L()` est la chaîne d'entrée),
l'anglais ne remplace que la légende. Exécuté une fois, puis supprimé.
"""
import pathlib

F = pathlib.Path('src/lib/machine-export.ts')
s = F.read_text()
miss = []


def rep(old, new, n=1):
    global s
    c = s.count(old)
    if c != n:
        miss.append((c, old.strip().splitlines()[0][:70]))
        return
    s = s.replace(old, new)


Q = '"'

# 1 · l'import du dictionnaire
rep('import { machineAreaLabel, posteEmplacement } from "./machine-gen";',
    'import { machineAreaLabel, posteEmplacement } from "./machine-gen";\n'
    'import { DEFAULT_LANG, UI, isLang, t as uiT, type UiLang } from "./ui-lang";')

# 2 · la fabrique de libellés, avant la section XLSX
HELPER = '''
/* ------------------------------------------------------------------ les libellés imprimés
 * Une page A4 au poste se relit dans la langue du compte qui l'imprime : bandeau, titres de rubrique,
 * en-têtes de colonnes et mots d'origine suivent ce choix. Le contenu, lui, ne bouge pas — il vient du
 * dossier machine et de la relecture humaine, et une consigne de sécurité traduite sans relecteur serait
 * pire que bilingue.
 *
 * La table se lit à l'envers : un libellé est cherché par son texte français, tel qu'il est écrit dans ce
 * fichier. Le français est donc rendu mot pour mot, sans risque de reformuler un gabarit approuvé ; un
 * libellé que le dictionnaire ne connaît pas reste en français au lieu de s'afficher en clé.
 */
const POSTE_BY_FR: Record<string, string> = {};
for (const [key, entry] of Object.entries(UI)) {
  if (key.startsWith('p.')) POSTE_BY_FR[entry.fr] = key;
}

/** `(fr) => libellé dans la langue demandée`, le français servant de repli. */
export function posteLabels(lang?: unknown): (fr: string) => string {
  const l: UiLang = isLang(lang) ? lang : DEFAULT_LANG;
  return (fr: string) => {
    const key = POSTE_BY_FR[fr];
    return key ? uiT(l, key) : fr;
  };
}

'''
rep('\n/* ------------------------------------------------------------------ fiche → XLSX */',
    HELPER + '/* ------------------------------------------------------------------ fiche → XLSX */')

# 3 · le type d'entrée
rep('''export interface PosteExportInput extends FicheExportInput {
  photo?: { bytes: Uint8Array; type: "jpg" | "png" };''',
    '''export interface PosteExportInput extends FicheExportInput {
  /** Langue des seuls libellés imprimés ('fr' par défaut, 'en' sur demande). */
  lang?: unknown;
  photo?: { bytes: Uint8Array; type: "jpg" | "png" };''')

# 4 · le PDF A4
rep('''export async function buildPostePdf(input: PosteExportInput): Promise<Uint8Array> {
  const { fiche, meta } = input;
  const poste = fiche.poste ?? {};
  const m = meta.machine ?? {};''',
    '''export async function buildPostePdf(input: PosteExportInput): Promise<Uint8Array> {
  const { fiche, meta } = input;
  const poste = fiche.poste ?? {};
  const m = meta.machine ?? {};
  const L = posteLabels(input.lang);''')
rep('page.drawText(san("FICHE SECURITE AU POSTE DE TRAVAIL")',
    'page.drawText(san(L("FICHE SECURITE AU POSTE DE TRAVAIL"))')
rep('const cl = san(`${meta.classification ?? ""}${cont ? " · suite" : ""}`);',
    'const cl = san(`${meta.classification ?? ""}${cont ? ` · ${L("suite")}` : ""}`);')
rep('''    ["Machine", `${m.ref ?? ""} ${m.name ?? ""}`.trim() || "—"],
    ["Marque / type", marque || "non renseignée au dossier"],
    ["Description de poste", descPoste || "à compléter avec l'opérateur et le responsable de ligne"],
    ["Emplacement", emplRegistre || emplFiche || "—"],''',
    '''    [L("Machine"), `${m.ref ?? ""} ${m.name ?? ""}`.trim() || "—"],
    [L("Marque / type"), marque || L("non renseignée au dossier")],
    [L("Description de poste"), descPoste || L("à compléter avec l'opérateur et le responsable de ligne")],
    [L("Emplacement"), emplRegistre || emplFiche || "—"],''')
rep("""      if (draw) page.drawText(san("RAS — rien de spécifique n'a été saisi pour ce poste.")""",
    """      if (draw) page.drawText(san(L("RAS — rien de spécifique n'a été saisi pour ce poste."))""")
rep('''      ["plain", "danger cité par le manuel du fabricant", P_INK],
      ["open", "risque attendu pour la famille — à confirmer sur site", P_WARN],
      ["ras", "vérifié au poste, rien à signaler", P_GONE],''',
    '''      ["plain", L("danger cité par le manuel du fabricant"), P_INK],
      ["open", L("risque attendu pour la famille — à confirmer sur site"), P_WARN],
      ["ras", L("vérifié au poste, rien à signaler"), P_GONE],''')
rep('''const ppe: any[] = (poste.ppeCells && poste.ppeCells.length ? poste.ppeCells : [{ label: "RAS", sign: null, standard: "" }]) as any[];''',
    '''const ppe: any[] = (poste.ppeCells && poste.ppeCells.length ? poste.ppeCells : [{ label: L("RAS"), sign: null, standard: "" }]) as any[];''')
for b in ("Consignes générales", "Consignes particulières", "Risque chimique", "EPI obligatoire", "Secours", "Incendie"):
    rep(f'band("{b}",', f'band(L("{b}"),')
rep('"LEGENDE"', 'L("LEGENDE")')
rep('"PHOTO DU POSTE"', 'L("PHOTO DU POSTE")')
rep('''`Risque / danger — ${hazards.length} danger${hazards.length > 1 ? "s" : ""} · grille ${hRows} × ${HCOLS}${hCells > hazards.length ? ` · ${hCells - hazards.length} case(s) comblée(s) par le gabarit` : ""}`''',
    '''`${L("Risque / danger")} — ${hazards.length} ${hazards.length > 1 ? L("dangers") : L("danger")} · ${L("grille")} ${hRows} × ${HCOLS}${hCells > hazards.length ? ` · ${hCells - hazards.length} ${L("case(s) comblée(s) par le gabarit")}` : ""}`''')
rep('''      const warn = wrapT("AUCUN NUMERO D'URGENCE RENSEIGNE POUR CETTE PLANTE — a saisir dans les parametres du site avant affichage.",''',
    '''      const warn = wrapT(L("AUCUN NUMERO D'URGENCE RENSEIGNE POUR CETTE PLANTE — a saisir dans les parametres du site avant affichage."),''')
rep('''  const foot = `${m.ref ?? ""} · fiche au poste v${fiche.version ?? "1.0"} · générée le ${meta.generatedAt}${meta.classification ? ` · ${meta.classification}` : ""}`;''',
    '''  const foot = `${m.ref ?? ""} · ${L("fiche au poste")} v${fiche.version ?? "1.0"} · ${L("générée le")} ${meta.generatedAt}${meta.classification ? ` · ${meta.classification}` : ""}`;''')
# les « RAS » qui restent dans la grille des dangers et des EPI
import re
before = len(re.findall(r'"RAS"', s))
s = re.sub(r'(?<!L\()"RAS"', 'L("RAS")', s)
after = len(re.findall(r'(?<!L\()"RAS"', s))
print(f"  RAS : {before} occurrences vues, {after} restent nues (les comparaisons de code, jamais imprimées)")

# 5 · le classeur du même A4
rep('''  const { fiche, meta } = input;
  const poste = fiche.poste ?? {}, m = meta.machine ?? {};
  const wb = wb0x(`Fiche sécurité au poste — ${m.ref ?? ""} ${m.name ?? ""}`.trim(), meta.by);
  const ws = wb.addWorksheet("1. Grille au poste");''',
    '''  const { fiche, meta } = input;
  const poste = fiche.poste ?? {}, m = meta.machine ?? {};
  const L = posteLabels(input.lang);
  const wb = wb0x(`Fiche sécurité au poste — ${m.ref ?? ""} ${m.name ?? ""}`.trim(), meta.by);
  const ws = wb.addWorksheet(L("1. Grille au poste"));''')
rep('title: `FICHE SÉCURITÉ AU POSTE DE TRAVAIL — ${String(m.name ?? "").toUpperCase()}`',
    'title: `${L("FICHE SÉCURITÉ AU POSTE DE TRAVAIL")} — ${String(m.name ?? "").toUpperCase()}`')
rep('headerRow(ws, 4, ["Bloc", "Repère", "Cellule", "Contenu", "Origine", "Référence / source"]);',
    'headerRow(ws, 4, [L("Bloc"), L("Repère"), L("Cellule"), L("Contenu"), L("Origine"), L("Référence / source")]);')
rep('''    { head: "Bloc", width: 24, wrap: true }, { head: "Repère", width: 14, align: "center" }, { head: "Cellule", width: 8, align: "center" },
    { head: "Contenu", width: 76, wrap: true }, { head: "Origine", width: 18, align: "center" }, { head: "Référence / source", width: 48, wrap: true },''',
    '''    { head: L("Bloc"), width: 24, wrap: true }, { head: L("Repère"), width: 14, align: "center" }, { head: L("Cellule"), width: 8, align: "center" },
    { head: L("Contenu"), width: 76, wrap: true }, { head: L("Origine"), width: 18, align: "center" }, { head: L("Référence / source"), width: 48, wrap: true },''')
rep('line("Identification", "Machine", 1,', 'line(L("Identification"), L("Machine"), 1,')
rep('line("Identification", "Marque / type", 2,', 'line(L("Identification"), L("Marque / type"), 2,')
rep('''|| "non renseignée au dossier", "payload de la fiche", "constructeur + modèle du dossier machine");''',
    f'''|| L({Q}non renseignée au dossier{Q}), L({Q}payload de la fiche{Q}), L({Q}constructeur + modèle du dossier machine{Q}));''')
rep('line("Identification", "Description de poste", 3,', 'line(L("Identification"), L("Description de poste"), 3,')
rep('''|| "à compléter avec l'opérateur et le responsable de ligne", "payload de la fiche",''',
    f'''|| L({Q}à compléter avec l'opérateur et le responsable de ligne{Q}), L({Q}payload de la fiche{Q}),''')
rep('''line("Identification", "Emplacement", 4, posteEmplacement(m) || String(poste.emplacement ?? "") || "—", "registre du parc", "plante · sous-site · zone · position au sol");''',
    '''line(L("Identification"), L("Emplacement"), 4, posteEmplacement(m) || String(poste.emplacement ?? "") || "—", L("registre du parc"), L("plante · sous-site · zone · position au sol"));''')
rep('''(poste.generales ?? []).forEach((g: any, i: number) => line("Consignes générales", "gauche", i + 1, g.text, "référentiel", g.source ?? ""));''',
    '''(poste.generales ?? []).forEach((g: any, i: number) => line(L("Consignes générales"), "gauche", i + 1, g.text, L("référentiel"), g.source ?? ""));''')
rep('''line("Consignes particulières", "droite", i + 1, g.text,
    g.origin === "manuel" ? "manuel" : g.origin === "ia" ? "IA — à valider" : "référentiel", g.source ?? "", g.origin === "ia" ? "warn" : null));''',
    '''line(L("Consignes particulières"), "droite", i + 1, g.text,
    g.origin === "manuel" ? L("manuel") : g.origin === "ia" ? L("IA — à valider") : L("référentiel"), g.source ?? "", g.origin === "ia" ? "warn" : null));''')
rep('''    line("Risque / danger", `ligne ${Math.floor(i / 3) + 1}`, i + 1, haz[i] ?? "RAS",
      haz[i] ? "fiche" : "gabarit", haz[i] ? "" : "case laissée vide par le manuel ou non concernée", null);''',
    '''    line(L("Risque / danger"), `ligne ${Math.floor(i / 3) + 1}`, i + 1, haz[i] ?? L("RAS"),
      haz[i] ? L("fiche") : L("gabarit"), haz[i] ? "" : L("case laissée vide par le manuel ou non concernée"), null);''')
rep('''if (!prods.length) line("Risque chimique", "—", 1, "RAS — aucun produit chimique déclaré à l'emplacement de la machine", "inventaire", "aucune ligne d'inventaire à cet emplacement");''',
    '''if (!prods.length) line(L("Risque chimique"), "—", 1, L("RAS — aucun produit chimique déclaré à l'emplacement de la machine"), L("inventaire"), L("aucune ligne d'inventaire à cet emplacement"));''')
rep('''prods.forEach((p: any, i: number) => line("Risque chimique", "inventaire", i + 1,''',
    '''prods.forEach((p: any, i: number) => line(L("Risque chimique"), L("inventaire"), i + 1,''')
rep('''(poste.ppeCells ?? []).forEach((p: any, i: number) => line("EPI obligatoire", p.sign ? `pictogramme ${p.sign}` : "—", i + 1, p.label,
    p.sign ? "ISO 7010" : "gabarit", p.standard ?? ""));''',
    '''(poste.ppeCells ?? []).forEach((p: any, i: number) => line(L("EPI obligatoire"), p.sign ? `pictogramme ${p.sign}` : "—", i + 1, p.label,
    p.sign ? "ISO 7010" : L("gabarit"), p.standard ?? ""));''')
rep('''(poste.secours?.actions ?? []).forEach((a: any, i: number) => line("Secours", "à faire", i + 1, a.text, "consignes", a.source ?? ""));''',
    '''(poste.secours?.actions ?? []).forEach((a: any, i: number) => line(L("Secours"), L("à faire"), i + 1, a.text, L("consignes"), a.source ?? ""));''')
rep('''line("Numéros d'urgence", "manquant", 0, "AUCUN NUMÉRO D'URGENCE RENSEIGNÉ POUR CETTE PLANTE", "à traiter", "paramètres du site (site_settings)", "bad");''',
    '''line(L("Numéros d'urgence"), L("manquant"), 0, L("AUCUN NUMÉRO D'URGENCE RENSEIGNÉ POUR CETTE PLANTE"), L("à traiter"), L("paramètres du site (site_settings)"), "bad");''')
rep('''contacts.forEach((c: any, i: number) => line("Numéros d'urgence", "plante", i + 1,''',
    '''contacts.forEach((c: any, i: number) => line(L("Numéros d'urgence"), L("plante"), i + 1,''')
rep('''line("Repères au poste", "—", 0, (poste.reperes ?? []).join(" · "), "dossier machine", "fonctions de sécurité déclarées + emplacement");''',
    '''line(L("Repères au poste"), "—", 0, (poste.reperes ?? []).join(" · "), L("dossier machine"), L("fonctions de sécurité déclarées + emplacement"));''')
rep('return { buffer, sheets: [{ name: ws.name ?? "1. Grille au poste", rows: r - 5 }] };',
    'return { buffer, sheets: [{ name: ws.name ?? L("1. Grille au poste"), rows: r - 5 }] };')

F.write_text(s)
print('remplacements faits :', s.count('L("'), '| ratés :', len(miss))
for c, frag in miss:
    print(f'   [{c}x] {frag}')
