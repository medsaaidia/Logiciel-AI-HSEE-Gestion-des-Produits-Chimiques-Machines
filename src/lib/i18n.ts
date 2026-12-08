// Multilingual HSEE dictionaries: GHS/CLP hazard & precautionary statements,
// PPE catalogue, pictogram names — in English, French and Arabic.

export type Lang = 'en' | 'fr' | 'ar';
export type Tri = Record<Lang, string>;

export const LANGS: { code: Lang; label: string; native: string }[] = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'fr', label: 'Français', native: 'Français' },
  { code: 'ar', label: 'العربية', native: 'العربية' },
];

/* ---------------------------------------------------------------------------
 * GHS / CLP statement dictionaries.
 *
 * These used to be hand-written lists (35 H-codes, 17 P-codes): anything outside
 * them was reported by the SDS importer as "not in the platform dictionary
 * (ignored)" and dropped — taking its pictogram, signal word and severity with
 * it. Both maps are now generated from `clp-phrases.ts`, which carries the
 * complete CLP Annex III set (113 hazard statements incl. EUH, 102 precautionary
 * statements) with FR text and Arabic where an official translation exists.
 * The curated multi-code entries (P301+P310 …) are kept verbatim below: a
 * combination reads better as one sentence than as the sum of its parts.
 * ------------------------------------------------------------------------- */
import { CLP_H, CLP_P, isKnownCode, clpText } from './clp-phrases';

function triFrom(map: Record<string, { en: string; fr: string; ar: string }>): Record<string, Tri> {
  const out: Record<string, Tri> = {};
  for (const [code, e] of Object.entries(map)) out[code] = { en: e.en, fr: e.fr, ar: e.ar };
  return out;
}

export const H_STATEMENTS: Record<string, Tri> = triFrom(CLP_H);

const P_LEGACY: Record<string, Tri> = {
  P101: { en: 'If medical advice is needed, have product container or label at hand.', fr: 'En cas de consultation médicale, garder la récipient ou l’étiquette à disposition.', ar: 'في حال الحاجة إلى استشارة طبية، أبقِ العبوة أو الملصق في متناول اليد.' },
  P102: { en: 'Keep out of reach of children.', fr: 'Tenir hors de portée des enfants.', ar: 'أبقِ بعيدًا عن متناول الأطفال.' },
  P103: { en: 'Read label before use.', fr: 'Lire l’étiquette avant utilisation.', ar: 'اقرأ الملصق قبل الاستخدام.' },
  P210: { en: 'Keep away from heat, hot surfaces, sparks, open flames and other ignition sources. No smoking.', fr: 'Tenir à l’écart de la chaleur, des surfaces chaudes, des étincelles, des flammes ouvertes et de toute autre source d’allumage. Ne pas fumer.', ar: 'أبقِ بعيدًا عن الحرارة والأسطح الساخنة والشرر واللهب المفتوح ومصادر الاشتعال الأخرى. ممنوع التدخين.' },
  P260: { en: 'Do not breathe dust/fume/gas/mist/vapours/spray.', fr: 'Ne pas respirer les poussières/fumées/gaz/brumes/vapeurs/aérosols.', ar: 'لا تستنشق الغبار/الدخان/الغاز/الرذاذ/الأبخرة/الرش.' },
  P261: { en: 'Avoid breathing dust/fume/gas/mist/vapours/spray.', fr: 'Éviter de respirer les poussières/fumées/gaz/brumes/vapeurs/aérosols.', ar: 'تجنّب استنشاق الغبار/الدخان/الغاز/الرذاذ/الأبخرة/الرش.' },
  P264: { en: 'Wash skin thoroughly after handling.', fr: 'Laver la peau soigneusement après manipulation.', ar: 'اغسل الجلد جيدًا بعد المناولة.' },
  P271: { en: 'Use only outdoors or in a well-ventilated area.', fr: 'Utiliser uniquement à l’extérieur ou dans un endroit bien ventilé.', ar: 'استخدم فقط في الخارج أو في مكان جيد التهوية.' },
  P273: { en: 'Avoid release to the environment.', fr: 'Éviter le rejet dans l’environnement.', ar: 'تجنّب الإفراج إلى البيئة.' },
  P280: { en: 'Wear protective gloves/protective clothing/eye protection/face protection.', fr: 'Porter des gants/vêtements de protection/protection oculaire/protection du visage.', ar: 'ارتدِ قفازات واقية/ملابس واقية/حماية للعينين/حماية للوجه.' },
  P284: { en: 'Wear respiratory protection.', fr: 'Porter une protection respiratoire.', ar: 'ارتدِ وسيلة حماية للتنفس.' },
  'P301+P310': { en: 'IF SWALLOWED: Immediately call a POISON CENTER or doctor/physician.', fr: 'EN CAS D’INGESTION : Appeler immédiatement un CENTRE ANTI-POISON ou un médecin.', ar: 'عند البلع: اتصل فورًا بمركز السموم أو الطبيب.' },
  'P302+P334': { en: 'IF ON SKIN: Wash with plenty of water.', fr: 'EN CAS DE CONTACT AVEC LA PEAU : Laver abondamment à l’eau.', ar: 'عند ملامسة الجلد: اغسل بماء غزير.' },
  'P302+P352': { en: 'IF ON SKIN: Wash with plenty of water and soap.', fr: 'EN CAS DE CONTACT AVEC LA PEAU : Laver abondamment à l’eau et au savon.', ar: 'عند ملامسة الجلد: اغسل بماء غزير وبصابون.' },
  'P303+P361+P353': { en: 'IF ON SKIN (or hair): Take off immediately all contaminated clothing. Rinse skin with water/shower.', fr: 'EN CAS DE CONTACT AVEC LA PEAU (ou les cheveux) : Retirer immédiatement tout vêtement contaminé. Rincer la peau à l’eau / se doucher.', ar: 'عند ملامسة الجلد (أو الشعر): انزع فورًا كل الملابس الملوثة. اشطف الجلد بالماء أو خذ دُشًا.' },
  'P304+P340': { en: 'IF INHALED: Remove person to fresh air and keep comfortable for breathing.', fr: 'EN CAS D’INHALATION : Transporter la personne à l’air frais et la maintenir dans une position confortable pour la respiration.', ar: 'عند الاستنشاق: انقل الشخص إلى هواء نقي وأبقِه في وضعية مريحة للتنفس.' },
  'P305+P351+P338': { en: 'IF IN EYES: Rinse cautiously with water for several minutes. Remove contact lenses if present and easy to do. Continue rinsing.', fr: 'EN CAS DE CONTACT AVEC LES YEUX : Rincer prudemment à l’eau pendant plusieurs minutes. Retirer les lentilles de contact si présent et si facile à faire. Continuer à rincer.', ar: 'عند التلامس مع العينين: اشطف بحذر بالماء لعدة دقائق. انزع العدسات اللاصقة إن وجدت وسهولة الاستخلاص. واصل الشطف.' },
  'P308+P313': { en: 'IF exposed or concerned: Get medical advice/attention.', fr: 'EN CAS d’exposition ou de doute : Consulter un médecin.', ar: 'عند التعرض أو عند الشعور بأعراض: احصل على نصيحة/رعاية طبية.' },
  P310: { en: 'Immediately call a POISON CENTER or doctor/physician.', fr: 'Appeler immédiatement un CENTRE ANTI-POISON ou un médecin.', ar: 'اتصل فورًا بمركز السموم أو الطبيب.' },
  P312: { en: 'Call a POISON CENTER or doctor/physician if you feel unwell.', fr: 'Appeler un CENTRE ANTI-POISON ou un médecin en cas de malaise.', ar: 'اتصل بمركز السموم أو الطبيب إذا شعرت بالتوعك.' },
  P321: { en: 'Seek specific treatment (see on label).', fr: 'Chercher un traitement spécifique (voir sur l’étiquette).', ar: 'اطلب علاجًا محددًا (انظر على الملصق).' },
  'P332+P313': { en: 'If skin irritation occurs: Get medical advice/attention.', fr: 'En cas d’irritation de la peau : Consulter un médecin.', ar: 'في حال حدوث تهيج للجلد: احصل على نصيحة/رعاية طبية.' },
  'P362+P364': { en: 'Take off contaminated clothing and wash it before reuse.', fr: 'Retirer les vêtements contaminés et les laver avant réutilisation.', ar: 'انزع الملابس الملوثة واغسلها قبل إعادة الاستخدام.' },
  'P370+P378': { en: 'In case of fire: Use water, dry chemical, foam or carbon dioxide to extinguish.', fr: 'En cas d’incendie : Éteindre avec eau, poudre sèche, mousse ou dioxyde de carbone.', ar: 'في حال الحريق: استخدم الماء أو المادة الكيميائية الجافة أو الرغوة أو ثاني أكسيد الكربون للإطفاء.' },
  P391: { en: 'Collect spillage.', fr: 'Rassembler le produit répandu.', ar: 'اجمع مادة التسرب.' },
  'P403+P233': { en: 'Store in a well-ventilated place. Keep container tightly closed.', fr: 'Stocke dans un endroit bien ventilé. Maintenir le récipient soigneusement fermé.', ar: 'خزّن في مكان جيد التهوية. أبقِ الوعاء مغلقًا بإحكام.' },
  P405: { en: 'Store locked up.', fr: 'Conserver sous clé.', ar: 'خزّن محتجزًا/مغلقًا بمفتاح.' },
  P501: { en: 'Dispose of contents/container in accordance with local regulation.', fr: 'Éliminer le contenu/le récipient conformément à la réglementation locale.', ar: 'التخلص من المحتوى/العبوة وفقًا للوائح المحلية.' },
};


export const P_STATEMENTS: Record<string, Tri> = { ...triFrom(CLP_P), ...P_LEGACY };

/** Phrase for a (possibly combined) hazard code; falls back to EN, never to "". */
export function hStatementText(code: string, lang: Lang): string {
  const e = H_STATEMENTS[code];
  if (e) {
    const v = e[lang] || e.en;
    if (v) return lang === 'fr' || lang === 'en' ? v : v;
  }
  if (code.includes('+')) return code.split('+').map((c) => hStatementText(c, lang)).join(' ');
  return clpText(code, lang) || code;
}

/** Phrase for a precautionary code; falls back to EN, never to "". */
export function pStatementText(code: string, lang: Lang): string {
  const e = P_STATEMENTS[code];
  if (e) {
    const v = e[lang] || e.en;
    if (v) return v;
  }
  if (code.includes('+')) return code.split('+').map((c) => pStatementText(c, lang)).join(' ');
  return clpText(code, lang) || code;
}

/** True when the code has real text in that language (else the UI marks it "to translate"). */
export function statementHasLang(code: string, lang: Lang): boolean {
  const e = H_STATEMENTS[code] ?? P_STATEMENTS[code];
  if (!e) return isKnownCode(code) ? false : false;
  return (e[lang] ?? '').trim() !== '';
}

/** GHS pictogram keys → labels */
export const PICTOGRAMS: Record<string, { label: Tri; symbol: string }> = {
  flame: { label: { en: 'Flammable', fr: 'Inflammable', ar: 'قابل للاشتعال' }, symbol: 'flame' },
  flame_over_circle: { label: { en: 'Oxidizing', fr: 'Comburant', ar: 'موقّد' }, symbol: 'flame_over_circle' },
  corrosion: { label: { en: 'Corrosive', fr: 'Corrosif', ar: 'أكّال' }, symbol: 'corrosion' },
  skull: { label: { en: 'Acute toxicity', fr: 'Toxicité aiguë', ar: 'سام حاد' }, symbol: 'skull' },
  exclamation: { label: { en: 'Irritant / Harmful', fr: 'Irritant / Nocif', ar: 'مُهيّج / ضار' }, symbol: 'exclamation' },
  gas_cylinder: { label: { en: 'Gas under pressure', fr: 'Gaz sous pression', ar: 'غاز تحت ضغط' }, symbol: 'gas_cylinder' },
  health: { label: { en: 'Health hazard', fr: 'Danger pour la santé', ar: 'خطر صحي' }, symbol: 'health' },
  environment: { label: { en: 'Hazardous to the environment', fr: 'Danger pour l’environnement', ar: 'ضار بالبيئة' }, symbol: 'environment' },
  explosive: { label: { en: 'Explosive', fr: 'Explosif', ar: 'متفجر' }, symbol: 'explosive' },
};

/** PPE catalogue */
export const PPE_ITEMS: Record<string, Tri> = {
  goggles: { en: 'Chemical splash goggles (EN 166)', fr: 'Lunettes anti-éclats chimiques (EN 166)', ar: 'نظارات واقية من الرذاذ الكيميائي (EN 166)' },
  face_shield: { en: 'Face shield', fr: 'Écran facial', ar: 'درع واقٍ للوجه' },
  nitrile_gloves: { en: 'Nitrile chemical gloves (EN 374)', fr: 'Gants chimiques nitrile (EN 374)', ar: 'قفازات كيميائية من النتريل (EN 374)' },
  neoprene_gloves: { en: 'Neoprene gloves (EN 374)', fr: 'Gants néoprène (EN 374)', ar: 'قفازات نيوبرين/بوتيل (EN 374)' },
  butyl_gloves: { en: 'Butyl gloves', fr: 'Gants en butyle', ar: 'قفازات بوتيل' },
  viton_gloves: { en: 'Viton gloves', fr: 'Gants en Viton', ar: 'قفازات فيتون' },
  pvc_gloves: { en: 'PVC gloves', fr: 'Gants en PVC', ar: 'قفازات PVC' },
  latex_gloves: { en: 'Latex gloves', fr: 'Gants en latex', ar: 'قفازات لاتكس' },
  coverall: { en: 'Protective coverall', fr: 'Combinaison de protection', ar: 'بدلة واقية' },
  respiratory_general: { en: 'Respiratory protection', fr: 'Protection respiratoire', ar: 'حماية تنفسية' },
  hearing_protection: { en: 'Hearing protection', fr: 'Protection auditive', ar: 'حماية السمع' },
  welding_shield: { en: 'Welding shield', fr: 'Écran de soudage', ar: 'واقي لحام' },
  chemical_apron: { en: 'Chemical-resistant apron', fr: 'Tablier résistant aux produits chimiques', ar: 'مريلة مقاومة للكيماويات' },
  half_mask: { en: 'Half-mask respirator + ABEK/Vapour cartridges (EN 140)', fr: 'Demi-masque + filtres ABEK/vapeur (EN 140)', ar: 'قناع تنفيصي + فلاتر ABEK/بخار (EN 140)' },
  full_mask: { en: 'Full-face respirator (EN 136)', fr: 'Masque complet (EN 136)', ar: 'قناع وجه كامل (EN 136)' },
  safety_shoes: { en: 'Chemical-resistant safety shoes', fr: 'Chaussures de sécurité résistantes aux chimiques', ar: 'حذاء أمان مقاوم للكيماويات' },
  gloves_general: { en: 'General work gloves', fr: 'Gants de travail généraux', ar: 'قفازات عمل عامة' },
  dust_mask: { en: 'Particulate respirator (FFP2)', fr: 'Masque anti-poussières (FFP2)', ar: 'قناع ضد الجسيمات (FFP2)' },
  lab_coat: { en: 'Lab coat / coverall', fr: 'Blouse / combinaison', ar: 'معطف مختبر / بدلة واقية' },
  cryo_gloves: { en: 'Cryo gloves', fr: 'Gants cryogéniques', ar: 'قفازات منخفضة الحرارة' },
};

export const GH_CLASSES: Record<string, Tri> = {
  'Health hazard': { en: 'Carcinogenicity & specific organ toxicity', fr: 'Cancérogénité & toxicité organique spécifique', ar: 'خطورة السرطانية وسمية الأعضاء المحددة' },
  'Flammable liquids': { en: 'Flammable liquids', fr: 'Liquides inflammables', ar: 'سوائل قابلة للاشتعال' },
  'Flammable solids': { en: 'Flammable solids', fr: 'Solides inflammables', ar: 'مواد صلبة قابلة للاشتعال' },
  'Oxidizing liquids': { en: 'Oxidizing liquids', fr: 'Liquides comburants', ar: 'سوائل موقدة' },
  'Corrosive to metals': { en: 'Corrosive to metals', fr: 'Corrosif pour les métaux', ar: 'أكّال للمعادن' },
  'Skin corrosion': { en: 'Skin corrosion / serious eye damage', fr: 'Corrosion cutanée / lésions oculaires graves', ar: 'تآكل جلدي / إضرار خطير بالعينين' },
  'Acute toxicity': { en: 'Acute toxicity', fr: 'Toxicité aiguë', ar: 'سامية حادة' },
  'STOT': { en: 'Specific target organ toxicity', fr: 'Toxicité spécifique pour les organes cibles', ar: 'سامية محددة للأعضاء المستهدفة' },
  'Hazardous to the environment': { en: 'Hazardous to the environment', fr: 'Danger pour l’environnement', ar: 'ضار بالبيئة' },
  'Gases under pressure': { en: 'Gases under pressure', fr: 'Gaz sous pression', ar: 'غازات تحت ضغط' },
  'Irritant': { en: 'Skin/eye irritation & sensitisation', fr: 'Irritation cutanée/oculaire & sensibilisation', ar: 'تهيج الجلد/العين والتحسس' },
  'Not classified': { en: 'Not classified', fr: 'Non classé', ar: 'غير مصنف' },
};

export const GROUP_LABELS: Record<string, Tri> = {
  acids: { en: 'Acids', fr: 'Acides', ar: 'أحماض' },
  bases: { en: 'Bases / Alkalis', fr: 'Bases / Alcalins', ar: 'قواعد / قلويات' },
  oxidizers: { en: 'Oxidizers', fr: 'Comburants', ar: 'مواد موقدة' },
  flammables: { en: 'Flammable liquids', fr: 'Liquides inflammables', ar: 'سوائل قابلة للاشتعال' },
  solvents: { en: 'Organic solvents', fr: 'Solvants organiques', ar: 'مذيبات عضوية' },
  water_reactive: { en: 'Water-reactive', fr: 'Réactifs à l’eau', ar: 'تفاعل مع الماء' },
  gases: { en: 'Compressed gases', fr: 'Gaz comprimés', ar: 'غازات مضغوطة' },
  oils: { en: 'Oils & lubricants', fr: 'Huiles & lubrifiants', ar: 'زيوت ومواد تشحيم' },
  adhesives: { en: 'Adhesives & sealants', fr: 'Adhésifs & mastics', ar: 'مواد لاصقة ومعتمة' },
  salts: { en: 'Salts & solutions', fr: 'Sels & solutions', ar: 'أملاح ومحاليل' },
};

export const WASTE_CATEGORIES: Record<string, Tri> = {
  'non_halogenated_solvent': { en: 'Non-halogenated solvent waste', fr: 'Solvants non-halogénés', ar: 'نفايات مذيبات غير هالوجينية' },
  'halogenated_solvent': { en: 'Halogenated solvent waste', fr: 'Solvants halogénés', ar: 'نفايات مذيبات هالوجينية' },
  'acid': { en: 'Acid waste', fr: 'Déchets acides', ar: 'نفايات حمضية' },
  'alkaline': { en: 'Alkaline waste', fr: 'Déchets alcalins', ar: 'نفايات قلوية' },
  'oxidizing': { en: 'Oxidizing waste', fr: 'Déchets comburants', ar: 'نفايات موقدة' },
  'oily': { en: 'Oily waste / lubricants', fr: 'Déchets huileux', ar: 'نفايات زيتية' },
  'adhesive': { en: 'Adhesive / paint waste', fr: 'Déchets adhésifs / peintures', ar: 'نفايات لاصقة / طلاء' },
  'heavy_metal': { en: 'Heavy-metal bearing waste', fr: 'Déchets contenant métaux lourds', ar: 'نفايات تحتوي معادن ثقيلة' },
  'coolant': { en: 'Coolant / cutting fluid waste', fr: 'Fluides de coupe', ar: 'سوائل تبريد / قص' },
  'general': { en: 'General hazardous waste', fr: 'Déchets dangereux divers', ar: 'نفايات خطرة عامة' },
};

// No emergency number is hardcoded here any more: the four numbers are per-site data
// (site_settings, edited on /sites) and are formatted by src/lib/emergency.ts.
