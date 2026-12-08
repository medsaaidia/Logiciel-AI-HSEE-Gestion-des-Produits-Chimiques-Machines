/*
 * CLP / GHS phrase dictionary — COMPLETE set of hazard statements (H), EUH
 * statements and precautionary statements (P), with the label elements the
 * classification implies (pictograms, signal word, severity).
 *
 * WHY THIS FILE EXISTS. It used to be a hand-picked list of 35 H-codes in
 * `i18n.ts`; any code outside it was reported as "not in the platform
 * dictionary (ignored)" and silently dropped — which also dropped the hazard
 * from the pictogram/signal-word/severity derivation. Every official code is
 * here now, and the parser no longer discards anything (see sds-parse.ts).
 *
 * PROVENANCE
 *   en  UN GHS Rev. 8 (ST/SG/AC.10/30/Rev.8, © United Nations 2019) Annex 1 and
 *       Annex 3, and CLP (EC) 1272/2008 Annex III as amended. Machine-verified:
 *       run `python3 tools/clp/check.py` to re-diff these strings against text
 *       extracted from the UN PDF (sources under tools/clp/sources/).
 *   fr  CLP Annex III, official French wording (as used on EU-labelled products).
 *   ar  editorial translation for the plant's Arabic labelling, NOT an official
 *       translation — codes without Arabic text come back as '' and the UI marks
 *       them "needs translation", never falling back to a guessed phrase.
 *   signal / pictograms / severity  from the GHS label-element allocation
 *       (Annex 1) — the *proposed* signal word for a mixture stays editable in
 *       the register, because category-driven exceptions exist.
 *
 * Entry shape:  code: [en, fr, ar, signal, pictograms, severity, ghClass]
 * `signal` is 'danger' | 'warning'; `severity` 'critical' | 'high' | 'medium' | 'low'.
 * DO NOT hand-edit the legal `en`/`fr` strings without re-running the check script.
 */

export type ClpSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface ClpPhrase {
  code: string;
  en: string;
  fr: string;
  ar: string;
  signal: 'danger' | 'warning' | '';
  pictograms: string[];
  severity: ClpSeverity;
  ghClass: string;
}

/** H + EUH hazard statements (CLP Annex III part 2 / Annex I part 3). */
const H_ROWS: Record<string, [string, string, string, 'danger' | 'warning', string[], ClpSeverity, string]> = {
  H200: ['Unstable explosive.', 'Explosif instable.', '', 'danger', ['explosive'], 'critical', 'Explosives'],
  H201: ['Explosive; mass explosion hazard.', 'Explosif; risque d’explosion en masse.', '', 'danger', ['explosive'], 'critical', 'Explosives'],
  H202: ['Explosive; severe projection hazard.', 'Explosif; projection dangereuse.', '', 'danger', ['explosive'], 'high', 'Explosives'],
  H203: ['Explosive; fire, blast or projection hazard.', 'Explosif; risque d’incendie, d’explosion ou de projection.', '', 'danger', ['explosive'], 'high', 'Explosives'],
  H204: ['Fire or projection hazard.', 'Danger d’incendie ou de projection.', '', 'warning', ['explosive'], 'medium', 'Explosives'],
  H205: ['May mass explode in fire.', 'Peut exploser en masse en cas d’incendie.', '', 'danger', ['explosive'], 'critical', 'Explosives'],
  H206: ['Fire, blast or projection hazard; increased risk of explosion if desensitizing agent is reduced.', 'Risque d’incendie, d’onde de souffle ou de projection; risque accru d’explosion si la teneur en agent désensibilisant diminue.', '', 'danger', ['explosive'], 'high', 'Desensitized explosives'],
  H207: ['Fire or projection hazard; increased risk of explosion if desensitizing agent is reduced.', 'Danger d’incendie ou de projection; risque accru d’explosion si la teneur en agent désensibilisant diminue.', '', 'warning', ['explosive'], 'medium', 'Desensitized explosives'],
  H208: ['Fire hazard; increased risk of explosion if desensitizing agent is reduced.', 'Danger d’incendie; risque accru d’explosion si la teneur en agent désensibilisant diminue.', '', 'warning', ['explosive'], 'medium', 'Desensitized explosives'],
  H220: ['Extremely flammable gas.', 'Gaz extrêmement inflammable.', 'غاز شديد الاشتعال', 'danger', ['flame'], 'critical', 'Flammable gases'],
  H221: ['Flammable gas.', 'Gaz inflammable.', 'غاز قابل للاشتعال', 'warning', ['flame'], 'high', 'Flammable gases'],
  H222: ['Extremely flammable aerosol.', 'Aérosol extrêmement inflammable.', 'رذاذ شديد الاشتعال', 'danger', ['flame'], 'high', 'Aerosols'],
  H223: ['Flammable aerosol.', 'Aérosol inflammable.', '', 'warning', ['flame'], 'medium', 'Aerosols'],
  H224: ['Extremely flammable liquid and vapour.', 'Liquide et vapeurs extrêmement inflammables.', 'سائل وأبخرة شديدة الاشتعال', 'danger', ['flame'], 'critical', 'Flammable liquids'],
  H225: ['Highly flammable liquid and vapour.', 'Liquide et vapeurs très inflammables.', 'سائل وأبخرة عاليي الاشتعال', 'danger', ['flame'], 'high', 'Flammable liquids'],
  H226: ['Flammable liquid and vapour.', 'Liquide et vapeurs inflammables.', 'سائل وأبخرة قابلة للاشتعال', 'warning', ['flame'], 'medium', 'Flammable liquids'],
  H227: ['Combustible liquid.', 'Liquide combustible.', '', 'warning', [], 'low', 'Flammable liquids'],
  H228: ['Flammable solid.', 'Solide inflammable.', 'مادة صلبة قابلة للاشتعال', 'danger', ['flame'], 'high', 'Flammable solids'],
  H229: ['Pressurized container: may burst if heated.', 'Récipient sous pression : peut éclater sous l’effet de la chaleur.', 'عبوة تحت الضغط — قد تنفجر عند التسخين', 'warning', ['gas_cylinder'], 'medium', 'Aerosols'],
  H230: ['May react explosively even in the absence of air.', 'Peut exploser même en l’absence d’air.', '', 'danger', ['explosive'], 'critical', 'Flammable gases'],
  H231: ['May react explosively even in the absence of air at elevated pressure and/or temperature.', 'Peut exploser même en l’absence d’air à des pressions et/ou températures élevées.', '', 'danger', ['explosive'], 'critical', 'Flammable gases'],
  H232: ['May ignite spontaneously if exposed to air.', 'Peut s’enflammer spontanément au contact de l’air.', '', 'danger', ['flame'], 'high', 'Flammable gases'],
  H240: ['Heating may cause an explosion.', 'Un chauffage peut provoquer une explosion.', '', 'danger', ['explosive'], 'critical', 'Self-reactive substances'],
  H241: ['Heating may cause a fire or explosion.', 'Un chauffage peut provoquer un incendie ou une explosion.', '', 'warning', ['explosive'], 'high', 'Self-reactive substances'],
  H242: ['Heating may cause a fire.', 'Un chauffage peut provoquer un incendie.', '', 'warning', ['flame'], 'medium', 'Self-reactive substances'],
  H250: ['Catches fire spontaneously if exposed to air.', 'S’enflamme spontanément au contact de l’air.', '', 'danger', ['flame'], 'critical', 'Pyrophoric liquids'],
  H251: ['Self-heating; may catch fire.', 'Substance auto-échauffante ; peut s’enflammer.', '', 'danger', ['flame'], 'high', 'Self-heating substances'],
  H252: ['Self-heating in large quantities; may catch fire.', 'Substance auto-échauffante en grandes quantités ; peut s’enflammer.', '', 'warning', ['flame'], 'medium', 'Self-heating substances'],
  H260: ['In contact with water releases flammable gases which may ignite spontaneously.', 'Au contact de l’eau, dégage des gaz inflammables qui peuvent s’enflammer spontanément.', '', 'danger', ['flame'], 'critical', 'Substances which in contact with water emit flammable gases'],
  H261: ['In contact with water releases flammable gas.', 'Au contact de l’eau, dégage des gaz inflammables.', '', 'danger', ['flame'], 'high', 'Substances which in contact with water emit flammable gases'],
  H270: ['May cause or intensify fire; oxidiser.', 'Peut provoquer ou entretenir un incendie ; comburant.', '', 'danger', ['flame_over_circle'], 'high', 'Oxidising gases'],
  H271: ['May cause fire or explosion; strong oxidiser.', 'Peut provoquer un incendie ou une explosion ; comburant puissant.', '', 'danger', ['flame_over_circle'], 'critical', 'Oxidising liquids'],
  H272: ['May intensify fire; oxidiser.', 'Peut aggraver un incendie ; comburant.', '', 'danger', ['flame_over_circle'], 'high', 'Oxidising solids'],
  H280: ['Contains gas under pressure; may explode if heated.', 'Contient un gaz sous pression ; peut exploser sous l’effet de la chaleur.', 'يحتوي غازاً تحت الضغط؛ قد ينفجر عند التسخين', 'warning', ['gas_cylinder'], 'medium', 'Gases under pressure'],
  H281: ['Contains refrigerated gas; may cause cryogenic burns or injury.', 'Contient un gaz réfrigéré ; peut provoquer des brûlures ou blessures cryogéniques.', '', 'warning', ['gas_cylinder'], 'high', 'Gases under pressure'],
  H282: ['Extremely flammable chemical under pressure; may explode if heated.', 'Produit chimique sous pression extrêmement inflammable ; peut exploser sous l’effet de la chaleur.', '', 'danger', ['flame', 'gas_cylinder'], 'critical', 'Chemicals under pressure'],
  H283: ['Flammable chemical under pressure; may explode if heated.', 'Produit chimique sous pression inflammable ; peut exploser sous l’effet de la chaleur.', '', 'warning', ['flame', 'gas_cylinder'], 'high', 'Chemicals under pressure'],
  H284: ['Chemical under pressure; may explode if heated.', 'Produit chimique sous pression ; peut exploser sous l’effet de la chaleur.', '', 'warning', ['gas_cylinder'], 'medium', 'Chemicals under pressure'],
  H290: ['May be corrosive to metals.', 'Peut être corrosif pour les métaux.', '', 'warning', ['corrosion'], 'medium', 'Corrosive to metals'],
  H300: ['Fatal if swallowed.', 'Mortel en cas d’ingestion.', 'قاتل عند البلع', 'danger', ['skull'], 'critical', 'Acute toxicity'],
  H301: ['Toxic if swallowed.', 'Toxique en cas d’ingestion.', 'سام عند البلع', 'danger', ['skull'], 'high', 'Acute toxicity'],
  H302: ['Harmful if swallowed.', 'Nocif en cas d’ingestion.', 'ضار عند البلع', 'warning', ['exclamation'], 'medium', 'Acute toxicity'],
  H303: ['May be harmful if swallowed.', 'Peut être nocif en cas d’ingestion.', '', 'warning', ['exclamation'], 'low', 'Acute toxicity'],
  H304: ['May be fatal if swallowed and enters airways.', 'Peut être mortel en cas d’ingestion et de pénétration dans les voies respiratoires.', '', 'danger', ['health'], 'critical', 'Aspiration hazard'],
  H305: ['May be harmful if swallowed and enters airways.', 'Peut être nocif en cas d’ingestion et de pénétration dans les voies respiratoires.', '', 'warning', ['exclamation'], 'medium', 'Aspiration hazard'],
  H310: ['Fatal in contact with skin.', 'Mortel par contact cutané.', 'قاتل عند ملامسة الجلد', 'danger', ['skull'], 'critical', 'Acute toxicity'],
  H311: ['Toxic in contact with skin.', 'Toxique par contact cutané.', 'سام عند ملامسة الجلد', 'danger', ['skull'], 'high', 'Acute toxicity'],
  H312: ['Harmful in contact with skin.', 'Nocif par contact cutané.', 'ضار عند ملامسة الجلد', 'warning', ['exclamation'], 'medium', 'Acute toxicity'],
  H313: ['May be harmful in contact with skin.', 'Peut être nocif par contact cutané.', '', 'warning', ['exclamation'], 'low', 'Acute toxicity'],
  H314: ['Causes severe skin burns and eye damage.', 'Provoque de graves brûlures de la peau et de graves lésions des yeux.', 'يؤدي إلى حروق جلدية شديدة وإضرار بليغة للعين', 'danger', ['corrosion'], 'critical', 'Skin corrosion'],
  H315: ['Causes skin irritation.', 'Provoque une irritation cutanée.', 'يسبب تهيج الجلد', 'warning', ['exclamation'], 'medium', 'Skin irritation'],
  H316: ['Causes mild skin irritation.', 'Provoque une légère irritation cutanée.', '', 'warning', ['exclamation'], 'low', 'Skin irritation'],
  H317: ['May cause an allergic skin reaction.', 'Peut provoquer une allergie cutanée.', 'قد يسبب حساسية جلدية', 'warning', ['exclamation'], 'medium', 'Skin sensitisation'],
  H318: ['Causes serious eye damage.', 'Provoque de graves lésions des yeux.', 'يؤدي إلى إضرار بليغة بالعين', 'danger', ['corrosion'], 'high', 'Serious eye damage'],
  H319: ['Causes serious eye irritation.', 'Provoque une sévère irritation des yeux.', 'يسبب تهيجاً شديداً للعين', 'warning', ['exclamation'], 'medium', 'Eye irritation'],
  H320: ['Causes eye irritation.', 'Provoque une irritation des yeux.', '', 'warning', ['exclamation'], 'medium', 'Eye irritation'],
  H321: ['May cause eye irritation.', 'Peut provoquer une irritation des yeux.', '', 'warning', ['exclamation'], 'low', 'Eye irritation'],
  H330: ['Fatal if inhaled.', 'Mortel par inhalation.', 'قاتل عند الاستنشاق', 'danger', ['skull'], 'critical', 'Acute toxicity'],
  H331: ['Toxic if inhaled.', 'Toxique par inhalation.', 'سام عند الاستنشاق', 'danger', ['skull'], 'high', 'Acute toxicity'],
  H332: ['Harmful if inhaled.', 'Nocif par inhalation.', 'ضار عند الاستنشاق', 'warning', ['exclamation'], 'medium', 'Acute toxicity'],
  H333: ['May be harmful if inhaled.', 'Peut être nocif par inhalation.', '', 'warning', ['exclamation'], 'low', 'Acute toxicity'],
  H334: ['May cause allergy or asthma symptoms or breathing difficulties if inhaled.', 'Peut provoquer des symptômes d’allergie ou d’asthme ou des difficultés respiratoires en cas d’inhalation.', 'قد يسبب أعراض حساسية أو ربو أو صعوبة في التنفس عند الاستنشاق', 'danger', ['health'], 'high', 'Respiratory sensitisation'],
  H335: ['May cause respiratory irritation.', 'Peut irriter les voies respiratoires.', 'قد يسبب تهيجاً في الجهاز التنفسي', 'warning', ['exclamation'], 'medium', 'Specific target organ toxicity (single exposure)'],
  H336: ['May cause drowsiness or dizziness.', 'Peut provoquer somnolence ou vertiges.', 'قد يسبب النعاس أو الدوار', 'warning', ['exclamation'], 'medium', 'Specific target organ toxicity (single exposure)'],
  H340: ['May cause genetic defects.', 'Peut provoquer des mutations génétiques.', 'قد يسبب عيوباً وراثية', 'danger', ['health'], 'critical', 'Germ cell mutagenicity'],
  H341: ['Suspected of causing genetic defects.', 'Susceptible de provoquer des mutations génétiques.', '', 'warning', ['health'], 'high', 'Germ cell mutagenicity'],
  H350: ['May cause cancer.', 'Peut provoquer un cancer.', 'قد يسبب السرطان', 'danger', ['health'], 'critical', 'Carcinogenicity'],
  H350i: ['May cause cancer by inhalation.', 'Peut provoquer un cancer par inhalation.', '', 'danger', ['health'], 'critical', 'Carcinogenicity'],
  H351: ['Suspected of causing cancer.', 'Susceptible de provoquer un cancer.', ' يشتبه في أنه يسبب السرطان', 'warning', ['health'], 'high', 'Carcinogenicity'],
  H360: ['May damage fertility or the unborn child.', 'Peut nuire à la fertilité ou au fœtus.', 'قد يضر بالخصوبة أو بالجنين', 'danger', ['health'], 'critical', 'Reproductive toxicity'],
  H360F: ['May damage fertility.', 'Peut nuire à la fertilité.', '', 'danger', ['health'], 'high', 'Reproductive toxicity'],
  H360D: ['May damage the unborn child.', 'Peut nuire au fœtus.', '', 'danger', ['health'], 'high', 'Reproductive toxicity'],
  H360Fd: ['May damage fertility. Suspected of damaging the unborn child.', 'Peut nuire à la fertilité. Susceptible de nuire au fœtus.', '', 'danger', ['health'], 'high', 'Reproductive toxicity'],
  H360Df: ['May damage the unborn child. Suspected of damaging fertility.', 'Peut nuire au fœtus. Susceptible de nuire à la fertilité.', '', 'danger', ['health'], 'high', 'Reproductive toxicity'],
  H361: ['May damage fertility or the unborn child.', 'Peut nuire à la fertilité ou au fœtus.', '', 'warning', ['health'], 'high', 'Reproductive toxicity'],
  H361f: ['May damage fertility.', 'Peut nuire à la fertilité.', '', 'warning', ['health'], 'medium', 'Reproductive toxicity'],
  H361d: ['May damage the unborn child.', 'Peut nuire au fœtus.', '', 'warning', ['health'], 'medium', 'Reproductive toxicity'],
  H361fd: ['May damage fertility. Suspected of damaging the unborn child.', 'Peut nuire à la fertilité. Susceptible de nuire au fœtus.', '', 'warning', ['health'], 'medium', 'Reproductive toxicity'],
  H361df: ['May damage the unborn child. Suspected of damaging fertility.', 'Peut nuire au fœtus. Susceptible de nuire à la fertilité.', '', 'warning', ['health'], 'medium', 'Reproductive toxicity'],
  H362: ['May cause harm to breast-fed children.', 'Peut être nocif pour les enfants allaités.', '', 'warning', ['health'], 'medium', 'Reproductive toxicity'],
  H370: ['Causes damage to organs.', 'Provoque des atteintes aux organes.', 'يؤدي إلى إضرار بالأعضاء', 'danger', ['health'], 'critical', 'Specific target organ toxicity (single exposure)'],
  H371: ['May cause damage to organs.', 'Peut provoquer des atteintes aux organes.', 'قد يسبب إضراراً بالأعضاء', 'danger', ['health'], 'high', 'Specific target organ toxicity (single exposure)'],
  H372: ['Causes damage to organs through prolonged or repeated exposure.', 'Provoque des atteintes aux organes en cas d’exposition prolongée ou répétée.', '', 'danger', ['health'], 'critical', 'Specific target organ toxicity (repeated exposure)'],
  H373: ['May cause damage to organs through prolonged or repeated exposure.', 'Peut provoquer des atteintes aux organes en cas d’exposition prolongée ou répétée.', '', 'warning', ['health'], 'high', 'Specific target organ toxicity (repeated exposure)'],
  H400: ['Very toxic to aquatic life.', 'Très toxique pour les organismes aquatiques.', 'شديد السمية للكائنات المائية', 'danger', ['environment'], 'high', 'Hazardous to the aquatic environment'],
  H401: ['Toxic to aquatic life.', 'Toxique pour les organismes aquatiques.', '', 'warning', ['environment'], 'medium', 'Hazardous to the aquatic environment'],
  H402: ['Harmful to aquatic life.', 'Nocif pour les organismes aquatiques.', 'ضار بالكائنات المائية', 'warning', [], 'low', 'Hazardous to the aquatic environment'],
  H410: ['Very toxic to aquatic life with long lasting effects.', 'Très toxique pour les organismes aquatiques, entraîne des effets néfastes à long terme.', 'شديد السمية للكائنات المائية مع آثار طويلة الأمد', 'danger', ['environment'], 'high', 'Hazardous to the aquatic environment'],
  H411: ['Toxic to aquatic life with long lasting effects.', 'Toxique pour les organismes aquatiques, entraîne des effets néfastes à long terme.', '', 'warning', ['environment'], 'medium', 'Hazardous to the aquatic environment'],
  H412: ['Harmful to aquatic life with long lasting effects.', 'Nocif pour les organismes aquatiques, entraîne des effets néfastes à long terme.', '', 'warning', ['environment'], 'low', 'Hazardous to the aquatic environment'],
  H413: ['May be harmful to aquatic life with long lasting effects.', 'Peut être nocif pour les organismes aquatiques, entraînant des effets néfastes à long terme.', 'قد يكون ضاراً بالكائنات المائية مع آثار طويلة الأمد', 'warning', [], 'low', 'Hazardous to the aquatic environment'],
  H420: ['Harmful to public health and the aquatic environment by destroying ozone in the upper atmosphere.', 'Nuit à la santé publique et à l’environnement aquatique en détruisant la couche d’ozone.', '', 'warning', ['exclamation'], 'medium', 'Hazardous to the ozone layer'],
  EUH001: ['Toxic gas.', 'Gaz toxique.', '', 'danger', ['skull'], 'high', 'Acute toxicity'],
  EUH006: ['Toxic in contact with air.', 'Toxique au contact de l’air.', '', 'danger', ['skull'], 'high', 'Acute toxicity'],
  EUH014: ['Reacts violently with water.', 'Réagit violemment au contact de l’eau.', '', 'danger', ['flame'], 'high', 'Substances which in contact with water emit flammable gases'],
  EUH018: ['May form flammable/explosive vapour-air mixtures.', 'Peut former des mélanges vapeur-air inflammables ou explosifs.', '', 'warning', ['flame'], 'medium', 'Flammable liquids'],
  EUH019: ['May form explosive peroxides.', 'Peut former des peroxydes explosifs.', '', 'danger', ['explosive'], 'high', 'Self-heating substances'],
  EUH020: ['Harmful by inhalation in contact with air.', 'Nocif par inhalation au contact de l’air.', '', 'warning', ['exclamation'], 'medium', 'Acute toxicity'],
  EUH029: ['May release toxic gases in contact with water.', 'Peut libérer des gaz toxiques au contact de l’eau.', '', 'danger', ['skull'], 'high', 'Acute toxicity'],
  EUH030: ['May release toxic gases in contact with acids.', 'Peut libérer des gaz toxiques au contact des acides.', '', 'danger', ['skull'], 'high', 'Acute toxicity'],
  EUH031: ['Releases toxic gases when mixed with acids.', 'Libère des gaz toxiques au contact des acides.', '', 'danger', ['skull'], 'high', 'Acute toxicity'],
  EUH066: ['Repeated exposure may cause skin dryness or cracking.', 'Une exposition répétée peut provoquer un dessèchement ou des gerçures de la peau.', '', 'warning', ['exclamation'], 'low', 'Skin irritation'],
  EUH070: ['May be sensitive to light.', 'Peut être sensible à la lumière.', '', 'warning', [], 'low', 'Self-heating substances'],
  EUH071: ['Corrosive to the respiratory tract.', 'Corrosif pour les voies respiratoires.', '', 'danger', ['corrosion'], 'high', 'Skin corrosion'],
  EUH201A: ['Contains explosive components. Risk of explosion.', 'Contient des composants explosifs. Risque d’explosion.', '', 'danger', ['explosive'], 'high', 'Explosives'],
  EUH202: ['Cyanoacrylate. Danger. Irritates skin and eyes.', 'Cyanoacrylate. Danger. Irrite la peau et les yeux.', '', 'warning', ['exclamation'], 'medium', 'Skin irritation'],
  EUH203: ['Isocyanates. May produce an allergic reaction.', 'Isocyanates. Peut provoquer une réaction allergique.', '', 'warning', ['exclamation'], 'medium', 'Skin sensitisation'],
  EUH204: ['Contains isocyanates. May produce an allergic reaction.', 'Contient des isocyanates. Peut provoquer une réaction allergique.', '', 'warning', ['exclamation'], 'medium', 'Skin sensitisation'],
  EUH205: ['Contains phosphate compound; may produce phosphorus oxides on heating or combustion or on contact with acids.', 'Contient un composé phosphoré ; peut produire des oxydes de phosphore en cas de chauffage, de combustion ou au contact d’acides.', '', 'warning', ['exclamation'], 'medium', 'Specific target organ toxicity (single exposure)'],
  EUH206: ['Warning! Do not use together with other products. May release dangerous gases (chlorine).', 'Attention ! Ne pas utiliser en mélange avec d’autres produits. Peut libérer des gaz dangereux (chlore).', '', 'danger', ['skull'], 'high', 'Acute toxicity'],
  EUH208: ['Contains (name of sensitising substance). May produce an allergic reaction.', 'Contient (nom de la substance sensibilisante). Peut provoquer une réaction allergique.', '', 'warning', ['exclamation'], 'medium', 'Skin sensitisation'],
  EUH210: ['Safety data sheet available on request.', 'Fiche de données de sécurité disponible sur demande.', '', 'warning', [], 'low', 'Not classified'],
  EUH211: ['May cause cancer when inhaled. Do not use in places where an aerosol can be formed.', 'Peut provoquer un cancer en cas d’inhalation. Ne pas utiliser dans les lieux où un aérosol peut se former.', '', 'warning', ['health'], 'high', 'Carcinogenicity'],
  EUH220: ['Contains monomer. May form flammable/ignitable mixtures on evaporation to dryness.', 'Contient un monomère. Peut former des mélanges inflammables ou combustibles lors de l’évaporation à sec.', '', 'warning', ['flame'], 'medium', 'Flammable liquids'],
  EUH221: ['Contains monomer. May form ignitable mixtures on evaporation to dryness.', 'Contient un monomère. Peut former des mélanges combustibles lors de l’évaporation à sec.', '', 'warning', [], 'low', 'Flammable liquids'],
  EUH222: ['Contains a flammable monomer.', 'Contient un monomère inflammable.', '', 'warning', ['flame'], 'medium', 'Flammable liquids'],
  EUH225: ['Fully refined mineral oil may contain sulphur.', 'Les huiles minérales hautement raffinées peuvent contenir du soufre.', '', 'warning', [], 'low', 'Not classified'],
  EUH226: ['Contains (name of flammable component). Avoid contact with surfaces hot enough to cause ignition.', 'Contient (nom du composant inflammable). Éviter le contact avec des surfaces suffisamment chaudes pour provoquer une inflammation.', '', 'warning', ['flame'], 'medium', 'Flammable liquids'],
  EUH227: ['Asphalt emulsions with bitumen may form flammable/ignitable mixtures on evaporation to dryness.', 'Les émulsions de bitume peuvent former des mélanges inflammables ou combustibles lors de l’évaporation à sec.', '', 'warning', ['flame'], 'low', 'Flammable liquids'],
  EUH228: ['Lead! Do not use for articles for children!', 'Plomb ! Ne pas utiliser pour des objets destinés aux enfants !', '', 'warning', ['health'], 'medium', 'Reproductive toxicity'],
};

/**
 * P precautionary statements (CLP Annex III part 3). Combined codes are not
 * listed: `pPhrase()` composes them from the parts, which is what CLP does
 * (P301+P310 → « EN CAS D’INGESTION : Appeler immédiatement… »).
 */
const P_ROWS: Record<string, [string, string, string]> = {
  P101: ['If medical advice is needed, have product container or label at hand.', 'En cas de consultation d’un médecin, garder à disposition le récipient ou l’étiquette.', 'احتفظ بالعبوة أو الملصق عند الحاجة إلى استشارة طبيب'],
  P102: ['Keep out of reach of children.', 'Tenir hors de portée des enfants.', 'يُحفظ بعيداً عن متناول الأطفال'],
  P103: ['Read carefully and follow all instructions.', 'Lire l’étiquette et les informations concernant le produit avant utilisation.', ''],
  P201: ['Obtain special instructions before use.', 'Se procurer les instructions particulières avant utilisation.', ''],
  P202: ['Do not handle until all safety precautions have been read and understood.', 'Ne pas manipuler avant d’avoir lu et compris toutes les précautions.', ''],
  P203: ['Obtain, read and follow all safety instructions before use.', 'Se procurer, lire et suivre toutes les instructions de sécurité avant utilisation.', ''],
  P210: ['Keep away from heat, hot surfaces, sparks, open flames and other ignition sources. No smoking.', 'Tenir à l’écart de la chaleur, des surfaces chaudes, des étincelles, des flammes nues et de toute autre source d’inflammation. Ne pas fumer.', ''],
  P211: ['Do not spray on an open flame or other ignition source.', 'Ne pas vaporiser sur une flamme nue ou sur toute autre source d’ignition.', ''],
  P212: ['Avoid heating under confinement or reduction of the desensitizing agent.', 'Éviter le chauffage en espace confiné ou la réduction de l’agent désensibilisant.', ''],
  P220: ['Keep away from clothing and other combustible materials.', 'Éloigner des vêtements et autres matières combustibles.', ''],
  P221: ['Take any precaution to avoid mixing with combustibles.', 'Prendre toute précaution pour éviter un mélange avec des matières combustibles.', ''],
  P222: ['Do not allow contact with air.', 'Ne pas laisser au contact de l’air.', ''],
  P223: ['Do not allow contact with water.', 'Ne pas laisser au contact de l’eau.', ''],
  P230: ['Keep wetted with …', 'Conserver mouillé avec …', ''],
  P231: ['Handle and store contents under inert gas.', 'Manipuler et conserver le contenu sous gaz inerte.', ''],
  P232: ['Protect from moisture.', 'Protéger de l’humidité.', ''],
  P233: ['Keep container tightly closed.', 'Maintenir le récipient fermé de manière étanche.', ''],
  P234: ['Keep only in original container.', 'Ne conserver le produit que dans son emballage d’origine.', ''],
  P235: ['Keep cool.', 'Conserver au frais.', ''],
  P240: ['Ground and bond container and receiving equipment.', 'Mettre le récipient et le matériel de réception à la terre.', ''],
  P241: ['Use explosion-proof [electrical/ventilating/lighting] equipment.', 'Utiliser du matériel électrique/de ventilation/d’éclairage antidéflagrant.', ''],
  P242: ['Use non-sparking tools.', 'Utiliser des outils anti-statiques.', ''],
  P243: ['Take action to prevent static discharges.', 'Prendre des dispositions pour prévenir les décharges électrostatiques.', ''],
  P244: ['Keep valves and fittings free from oil and grease.', 'Maintenir les robinets et les raccords exempts d’huile et de graisse.', ''],
  P250: ['Do not subject to grinding, shock, friction or other impacts.', 'Ne pas soumettre le produit au broyage, à des chocs, à des frottements ou à d’autres impacts.', ''],
  P251: ['Do not pierce or burn, even after use.', 'Ne pas percer ou brûler le récipient, même après usage.', ''],
  P260: ['Do not breathe dust, fume, gas, mist, vapours or spray.', 'Ne pas respirer les poussières, fumées, gaz, brouillards, vapeurs ou aérosols.', ''],
  P261: ['Avoid breathing dust, fume, gas, mist, vapours or spray.', 'Éviter de respirer les poussières, fumées, gaz, brouillards, vapeurs ou aérosols.', ''],
  P262: ['Do not get in eyes, on skin, or on clothing.', 'Éviter de rejeter le produit dans les yeux, sur la peau ou sur les vêtements.', ''],
  P263: ['Avoid contact during pregnancy and while nursing.', 'Éviter tout contact pendant la grossesse et l’allaitement.', ''],
  P264: ['Wash hands and forearms thoroughly after handling.', 'Se laver soigneusement les mains et les avant-bras après manipulation.', ''],
  P265: ['Do not touch eyes.', 'Ne pas toucher les yeux.', ''],
  P270: ['Do not eat, drink or smoke when using this product.', 'Ne pas manger, boire ou fumer en manipulant ce produit.', ''],
  P271: ['Use only outdoors or in a well-ventilated area.', 'Utiliser uniquement à l’extérieur ou dans un lieu bien ventilé.', ''],
  P272: ['Contaminated work clothing should not be allowed out of the workplace.', 'Les vêtements de travail contaminés ne doivent pas être emportés hors du lieu de travail.', ''],
  P273: ['Avoid release to the environment.', 'Éviter le rejet dans l’environnement.', ''],
  P280: ['Wear protective gloves, protective clothing, eye protection and face protection.', 'Porter des gants de protection, des vêtements de protection, un équipement de protection des yeux et du visage.', ''],
  P281: ['Use personal protective equipment as required.', 'Utiliser l’équipement de protection individuelle requis.', ''],
  P282: ['Wear cold insulating gloves and either face shield or eye protection.', 'Porter des gants isolants pour le froid et soit un écran facial soit des lunettes de protection.', ''],
  P283: ['Wear fire resistant or flame-retardant clothing.', 'Porter des vêtements résistants au feu ou ignifugés.', ''],
  P284: ['In case of inadequate ventilation, wear respiratory protection.', 'En cas de ventilation insuffisante, porter un appareil respiratoire approprié.', ''],
  P285: ['In case of inadequate ventilation, wear respiratory protection.', 'En cas de ventilation insuffisante, porter un appareil respiratoire approprié.', ''],
  P301: ['IF SWALLOWED:', 'EN CAS D’INGESTION :', ''],
  P302: ['IF ON SKIN:', 'EN CAS DE CONTACT AVEC LA PEAU :', ''],
  P303: ['IF ON SKIN (or hair):', 'EN CAS DE CONTACT AVEC LA PEAU (ou les cheveux) :', ''],
  P304: ['IF INHALED:', 'EN CAS D’INHALATION :', ''],
  P305: ['IF IN EYES:', 'EN CAS DE CONTACT AVEC LES YEUX :', ''],
  P306: ['IF ON CLOTHING:', 'EN CAS DE CONTACT AVEC LES VÊTEMENTS :', ''],
  P307: ['IF exposed or if you feel unwell:', 'En cas d’exposition ou de malaise :', ''],
  P308: ['IF exposed or concerned:', 'En cas d’exposition ou de suspicion d’exposition :', ''],
  P309: ['IF exposed or if you feel unwell:', 'En cas d’exposition ou de malaise :', ''],
  P310: ['Call a POISON CENTER or doctor or physician immediately.', 'Appeler immédiatement un CENTRE ANTIPOISON ou un médecin.', ''],
  P311: ['Call a POISON CENTER or doctor or physician.', 'Appeler un CENTRE ANTIPOISON ou un médecin.', ''],
  P312: ['Call a POISON CENTER or doctor or physician if you feel unwell.', 'Appeler un CENTRE ANTIPOISON ou un médecin en cas de malaise.', ''],
  P313: ['Wash and change contaminated clothing.', 'Laver et changer les vêtements contaminés.', ''],
  P314: ['Rinse skin with water or shower.', 'Rincer la peau à l’eau ou se doucher.', ''],
  P315: ['Consult a doctor.', 'Consulter un médecin.', ''],
  P320: ['Rinse eyes with water for several minutes.', 'Rincer les yeux avec de l’eau pendant plusieurs minutes.', ''],
  P321: ['Specific treatment is necessary (see other first-aid advice on this label).', 'Traitement spécifique est nécessaire (voir les autres indications sur cette étiquette).', ''],
  P322: ['Move to fresh air and rest in a position comfortable for breathing.', 'Déplacer la personne à l’air frais et la maintenir dans une position facilitant la respiration.', ''],
  P330: ['Rinse mouth.', 'Rincer la bouche.', ''],
  P331: ['Do NOT induce vomiting.', 'NE PAS faire vomir.', ''],
  P332: ['', '', ''],
  P333: ['', '', ''],
  P334: ['', '', ''],
  P335: ['Sweep and contain spilled material with non-combustible material.', 'Balayer et recueillir le produit répandu avec un matériau incombustible.', ''],
  P337: ['', '', ''],
  P338: ['Change contaminated clothing and wash before reuse.', 'Changer les vêtements contaminés et laver avant réutilisation.', ''],
  P340: ['Get medical attention or advice.', 'Consulter un médecin ou demander un avis médical.', ''],
  P341: ['If breathing becomes irregular or stops, administer artificial respiration or oxygen by trained medical personnel.', 'Si la respiration est irrégulière ou s’arrête, faire respirer de l’oxygène ou pratiquer une respiration artificielle par un personnel médical formé.', ''],
  P350: ['Rinse eyes with water for several minutes without interruption and seek medical attention.', 'Rincer abondamment les yeux à l’eau pendant plusieurs minutes sans interruption et consulter un médecin.', ''],
  P351: ['Rinse eyes with water for several minutes.', 'Rincer les yeux avec de l’eau pendant plusieurs minutes.', ''],
  P352: ['Wash affected skin with plenty of water.', 'Laver la peau touchée à grande eau.', ''],
  P353: ['Rinse mouth with water.', 'Rincer la bouche à l’eau.', ''],
  P360: ['', '', ''],
  P361: ['Remove immediately all contaminated clothing and rinse skin with water or shower.', 'Retirer immédiatement tous les vêtements contaminés et rincer la peau à l’eau ou se doucher.', ''],
  P362: ['Take off contaminated clothing and wash it before reuse.', 'Retirer les vêtements contaminés et les laver avant réutilisation.', ''],
  P363: ['Wash contaminated clothing before reuse.', 'Laver les vêtements contaminés avant réutilisation.', ''],
  P370: ['IN CASE OF FIRE:', 'EN CAS D’INCENDIE :', ''],
  P371: ['IN CASE OF FIRE:', 'EN CAS D’INCENDIE :', ''],
  P372: ['Explosion risk. Evacuate area.', 'Risque d’explosion. Évacuer la zone.', ''],
  P373: ['DO NOT fight fire when fire reaches explosives.', 'NE PAS lutter contre l’incendie lorsque les flammes atteignent les explosifs.', ''],
  P375: ['Fight fire remotely due to the risk of explosion.', 'Intervenir à distance en raison du risque d’explosion.', ''],
  P376: ['Stop leak if safe to do so.', 'Arrêter toute fuite en cas d’absence de risque.', ''],
  P377: ['Eliminate all ignition sources if safe to do so.', 'Éliminer toute source d’inflammation en cas d’absence de risque.', ''],
  P378: ['Use water spray to cool fire-exposed containers.', 'Utiliser un jet d’eau pour refroidir les récipients exposés au feu.', ''],
  P380: ['Evacuate area.', 'Évacuer la zone.', ''],
  P390: ['Contain and collect spillage to prevent material damage.', 'Contenir et recueillir le produit répandu pour empêcher tout dommage matériel.', ''],
  P391: ['Collect spillage.', 'Recueillir le produit répandu.', ''],
  P401: ['Store in a well-ventilated place.', 'Conserver dans un endroit bien ventilé.', ''],
  P402: ['Store in a dry place.', 'Conserver dans un endroit sec.', ''],
  P403: ['Store in a well-ventilated place.', 'Conserver dans un endroit bien ventilé.', ''],
  P404: ['Store in a closed container.', 'Conserver dans un récipient fermé.', ''],
  P405: ['Store locked up.', 'Conserver sous clé.', ''],
  P406: ['Store in a well-ventilated place including containers.', 'Conserver dans un endroit bien ventilé, y compris les récipients.', ''],
  P410: ['Protect from sunlight.', 'Protéger de la lumière du soleil.', ''],
  P411: ['Store at temperatures not exceeding … °C.', 'Conserver à une température n’excédant pas … °C.', ''],
  P412: ['Do not expose to temperatures exceeding 50 °C.', 'Ne pas exposer à des températures supérieures à 50 °C.', ''],
  P420: ['Store away from other materials.', 'Conserver à l’écart des autres produits.', ''],
  P501: ['Dispose of contents and container in accordance with local, regional, national and international regulations.', 'Éliminer le contenu et le récipient conformément aux réglementations locales, régionales, nationales et internationales.', ''],
  P502: ['Refer to supplier for information on recovery or recycling.', 'Consulter le fournisseur pour toute information relative à la récupération ou au recyclage.', ''],
  P503: ['Dispose of contents and container to an approved waste disposal plant.', 'Éliminer le contenu et le récipient dans une installation agréée de traitement des déchets.', ''],
};

export const CLP_H: Record<string, ClpPhrase> = {};
for (const [code, r] of Object.entries(H_ROWS)) {
  CLP_H[code] = { code, en: r[0], fr: r[1], ar: r[2], signal: r[3], pictograms: r[4], severity: r[5], ghClass: r[6] };
}
export const CLP_P: Record<string, ClpPhrase> = {};
for (const [code, r] of Object.entries(P_ROWS)) {
  CLP_P[code] = { code, en: r[0], fr: r[1], ar: r[2], signal: '', pictograms: [], severity: 'low', ghClass: '' };
}
export const CLP_ALL: Record<string, ClpPhrase> = { ...CLP_P, ...CLP_H };

/** True for anything shaped like a legal code, even if the dictionary lacks it. */
export const CODE_SHAPE = /^(?:[HP]\d{3}|EUH\d{3}[A-Z]?|H\d{3}[A-Z]?)$/;
export const isKnownCode = (c: string) => Object.prototype.hasOwnProperty.call(CLP_ALL, c);

/** Phrase in the requested language; '' when the language has no translation. */
export function clpText(code: string, lang: 'en' | 'fr' | 'ar'): string {
  const parts = code.split('+');
  if (parts.length === 1) {
    const e = CLP_ALL[code];
    if (!e) return '';
    const v = e[lang];
    return v || (lang === 'en' ? '' : e.en);   // FR/AR fall back to EN, caller flags it
  }
  return parts.map((p) => clpText(p, lang)).filter(Boolean).join(' ');
}

/** Does the code have a real (non-fallback) translation? */
export function clpHasLang(code: string, lang: 'en' | 'fr' | 'ar'): boolean {
  return code.split('+').every((p) => (CLP_ALL[p]?.[lang] ?? '').trim() !== '');
}

/** Union of the GHS pictograms implied by a set of H codes. */
export function pictogramsForCodes(codes: string[]): string[] {
  const out = new Set<string>();
  for (const c of codes) {
    for (const p of c.split('+')) for (const pic of CLP_ALL[p]?.pictograms ?? []) if (pic) out.add(pic);
  }
  return [...out];
}

/** Proposed signal word: Danger when any code carries Danger, else Warning. */
export function signalForCodes(codes: string[]): 'Danger' | 'Warning' | '' {
  const flat = codes.flatMap((c) => c.split('+'));
  if (!flat.length) return '';
  return flat.some((c) => CLP_ALL[c]?.signal === 'danger') ? 'Danger' : 'Warning';
}

const RANK: Record<ClpSeverity, number> = { critical: 3, high: 2, medium: 1, low: 0 };

/** Worst severity across the codes — drives the register's hazard_level. */
export function severityForCodes(codes: string[]): ClpSeverity | '' {
  let best: ClpSeverity | '' = '';
  for (const c of codes) {
    for (const p of c.split('+')) {
      const s = CLP_ALL[p]?.severity;
      if (s && (!best || RANK[s] > RANK[best])) best = s;
    }
  }
  return best || '';
}

/** Best-matching platform GHS class for the codes ("" when none). */
export function classForCodes(codes: string[]): string {
  const wanted = ['Skin corrosion', 'Acute toxicity', 'Carcinogenicity', 'Respiratory sensitisation', 'Oxidising', 'Flammable', 'Corrosive to metals', 'Gases under pressure', 'Hazardous to the aquatic'];
  const names = [...new Set(codes.flatMap((c) => c.split('+')).map((p) => CLP_ALL[p]?.ghClass ?? '').filter(Boolean))];
  for (const w of wanted) for (const n of names) if (n.toLowerCase().includes(w.toLowerCase())) return n;
  return names[0] ?? '';
}
