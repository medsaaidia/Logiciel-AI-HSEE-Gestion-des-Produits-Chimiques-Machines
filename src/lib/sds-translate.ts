/*
 * Translation of SDS narrative text.
 *
 * Two layers, in this order:
 *
 *  1. `SDS_SENTENCES` — a library of the *formulaic* sentences supplier sheets
 *     actually contain: the standard first-aid, fire-fighting, spill and disposal
 *     wording (the P-statements come from the CLP dictionary itself). SDS language
 *     is legal boilerplate, so an exact-match library translates most of a sheet,
 *     offline, with wording a regulator recognises — and never invents a phrase.
 *     Sentences the library does not know are returned verbatim and counted, so
 *     the UI can say "23/40 phrases translated" instead of pretending.
 *
 *  2. an optional translation engine, for the residual free text. Configured by
 *     environment only (off by default, so an intranet install never dials out):
 *       HSEE_TRANSLATE_URL    OpenAI-compatible endpoint, e.g. http://10.0.0.9:8080/v1/chat/completions
 *       HSEE_TRANSLATE_KEY    bearer token (optional)
 *       HSEE_TRANSLATE_MODEL  model name (optional)
 *     Results are cached in the `translation_memory` table (see
 *     /api/chemicals/[id]/translate), so each sentence costs one call ever.
 *
 * Arabic is deliberately not auto-filled from a guessed phrase: the ISO 7010 sign
 * captions and the H/P statements have AR text, prose does not, and an unchecked
 * safety translation is worse than a visible "to translate" flag.
 */

export type SdsLangCode = 'en' | 'fr' | 'de' | 'ar' | 'es' | 'it';

interface Entry { fr: string; ar?: string; en?: string; de?: string; es?: string; it?: string }

/** Normalise for matching: no accents, no case, no punctuation, single spaces. */
export function trKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SDS_SENTENCES: Entry[] = [
  { en: 'If swallowed: rinse mouth. Do NOT induce vomiting.', de: 'Nach Verschlucken Mund ausspülen. KEIN Erbrechen herbeiführen.', fr: 'EN CAS D’INGESTION : rincer la bouche. NE PAS faire vomir.', ar: 'عند البلع: مضمض بالفم. لا تحث على القيء.' },
  { en: 'If swallowed: call a POISON CENTER or doctor/physician immediately.', de: 'Nach Verschlucken sofort einen Arzt aufsuchen.', fr: 'EN CAS D’INGESTION : appeler immédiatement un CENTRE ANTIPOISON ou un médecin.', ar: 'عند البلع: اتصل فوراً بمركز السموم أو بالطبيب.' },
  { en: 'If on skin (or hair): take off immediately all contaminated clothing. Rinse skin with water/shower.', de: 'Bei Berührung mit der Haut (oder dem Haar): alle beschmutzten, getränkten Kleidungsstücke sofort ausziehen. Haut abspülen und/duschen.', fr: 'EN CAS DE CONTACT AVEC LA PEAU (ou les cheveux) : retirer immédiatement tous les vêtements contaminés. Rincer la peau à l’eau ou se doucher.', ar: 'عند ملامسة الجلد (أو الشعر): انزع فوراً كل الملابس الملوثة. اغسل الجلد بالماء أو استحم.' },
  { en: 'If on skin: wash with plenty of water.', de: 'Bei Berührung mit der Haut: mit viel Wasser abwaschen.', fr: 'EN CAS DE CONTACT AVEC LA PEAU : laver abondamment à l’eau.', ar: 'عند ملامسة الجلد: اغسل بكمية وفيرة من الماء.' },
  { en: 'If in eyes: rinse cautiously with water for several minutes. Remove contact lenses, if present and easy to do. Continue rinsing.', de: 'Bei Kontakt mit den Augen: einige Minuten lang behutsam mit Wasser ausspülen. Eventuell vorhandene Kontaktlinsen nach Möglichkeit entfernen. Weiter ausspülen.', fr: 'EN CAS DE CONTACT AVEC LES YEUX : rincer avec précaution à l’eau pendant plusieurs minutes. Enlever les lentilles de contact si la victime en porte et si elles peuvent être facilement enlevées. Continuer à rincer.', ar: 'عند ملامسة العينين: اغسل بحذر بالماء لبضع دقائق. انزع العدسات اللاصقة إن أمكن وواصل الغسل.' },
  { en: 'If inhaled: remove person to fresh air and keep comfortable for breathing.', de: 'Nach Einatmen: die Person an die frische Luft bringen und in Ruhelage lagern.', fr: 'EN CAS D’INHALATION : transporter la personne à l’air frais et la maintenir dans une position où elle peut confortablement respirer.', ar: 'عند الاستنشاق: نقل الشخص إلى الهواء الطلق وإبقاؤه في وضعية مريحة للتنفس.' },
  { en: 'Get medical attention/advice.', de: 'Ärztliche Behandlung durchführen.', fr: 'Consulter un médecin.', ar: 'احصل على رعاية طبية.' },
  { en: 'If you feel unwell, seek medical advice (show the label where possible).', de: 'Bei Unwohlsein ärztlichen Rat einholen (mögetikett vorzeigen).', fr: 'En cas de malaise, consulter un médecin (si possible, lui montrer l’étiquette).', ar: 'عند الشعور بتوعك، استشر طبيباً (أرِه الملصق إن أمكن).' },
  { en: 'Rinse mouth.', de: 'Mund ausspülen.', fr: 'Rincer la bouche.', ar: 'مضمض بالفم.' },
  { en: 'Do NOT induce vomiting.', de: 'KEIN Erbrechen herbeiführen.', fr: 'NE PAS faire vomir.', ar: 'لا تحث على القيء.' },
  { en: 'Wash skin thoroughly after handling.', de: 'Nach dem Umgang Haut gut waschen.', fr: 'Se laver soigneusement la peau après manipulation.', ar: 'اغسل الجلد جيداً بعد المناولة.' },
  { en: 'Wash hands thoroughly after handling.', de: 'Nach dem Umgang Hände gut waschen.', fr: 'Se laver soigneusement les mains après manipulation.', ar: 'اغسل اليدين جيداً بعد المناولة.' },
  { en: 'In case of fire: use dry chemical, foam, carbon dioxide or water spray for extinction.', de: 'Löschungsmittel: Pulver, Schaum, Kohlendioxid, Wassernebel.', fr: 'En cas d’incendie : utiliser une poudre, une mousse, du dioxyde de carbone ou un jet d’eau pour éteindre.', ar: 'في حال الحريق: استخدم البودرة أو الرغوة أو ثاني أكسيد الكربون أو رذاذ الماء للإطفاء.' },
  { en: 'In case of fire, use water spray, dry chemical, alcohol-resistant foam or carbon dioxide.', de: 'Bei Feuer: Wassernebel, Pulver, alkoholbeständiger Schaum oder Kohlendioxid verwenden.', fr: 'En cas d’incendie, utiliser un jet d’eau, une poudre chimique, une mousse résistant à l’alcool ou du dioxyde de carbone.', ar: 'عند نشوب حريق استخدم رذاذ الماء أو البودرة الكيميائية أو الرغوة المقاومة للكحول أو ثاني أكسيد الكربون.' },
  { en: 'Fight fire remotely due to the risk of explosion.', de: 'Aufgrund der Explosionsgefahr aus sicherer Entfernung löschen.', fr: 'Intervenir à distance en raison du risque d’explosion.', ar: 'أطفئ من بعيد بسبب خطر الانفجار.' },
  { en: 'Do not fight fire when fire reaches explosives.', de: 'KEINE Brandbekämpfung, wenn das Feuer explosives Material erreicht.', fr: 'NE PAS lutter contre l’incendie lorsque les flammes atteignent les explosifs.', ar: 'لا تطفئ الحريق إذا وصلت النيران إلى المواد المتفجرة.' },
  { en: 'Evacuate area.', de: 'Bereich räumen.', fr: 'Évacuer la zone.', ar: 'أخلِ المنطقة.' },
  { en: 'Explosion risk.', de: 'Explosionsgefahr.', fr: 'Risque d’explosion.', ar: 'خطر الانفجار.' },
  { en: 'Stop leak if safe to do so.', de: 'Leck wenn möglich verschließen.', fr: 'Arrêter toute fuite si cela peut être fait sans risque.', ar: 'أوقف التسرب إذا كان ذلك آمناً.' },
  { en: 'Eliminate all ignition sources if safe to do so.', de: 'Alle Zündquellen wenn möglich entfernen.', fr: 'Éliminer toutes les sources d’inflammation si cela peut être fait sans risque.', ar: 'أزل كل مصادر الاشتعال إذا كان ذلك آمناً.' },
  { en: 'Collect spillage.', de: 'Verschüttete Substanz aufnehmen.', fr: 'Recueillir le produit répandu.', ar: 'اجمع المادة المنسكبة.' },
  { en: 'Absorb spillage to prevent material damage.', de: 'Verschüttetes aufnehmen um Sachschäden zu verhindern.', fr: 'Absorber le produit répandu pour empêcher tout dommage matériel.', ar: 'امتص المادة المنسكبة لمنع الأضرار المادية.' },
  { en: 'Avoid breathing dust/fume/gas/mist/vapours/spray.', de: 'Einatmen von Staub/Rauch/Gas/Nebel/Dampf/Aerosol vermeiden.', fr: 'Éviter de respirer les poussières, fumées, gaz, brouillards, vapeurs ou aérosols.', ar: 'تجنب استنشاق الغبار أو الدخان أو الغاز أو الضباب أو الأبخرة أو الرذاذ.' },
  { en: 'Do not breathe dust/fume/gas/mist/vapours/spray.', de: 'Staub/Rauch/Gas/Nebel/Dampf/Aerosol nicht einatmen.', fr: 'Ne pas respirer les poussières, fumées, gaz, brouillards, vapeurs ou aérosols.', ar: 'لا تستنشق الغبار أو الدخان أو الغاز أو الضباب أو الأبخرة أو الرذاذ.' },
  { en: 'Provide exhaust ventilation where required.', de: 'Für gute Belüftung sorgen.', fr: 'Assurer une ventilation adéquate, surtout si les vapeurs peuvent se répandre en dessous de la zone de respiration.', ar: 'وفّر تهوية مناسبة عند الاقتضاء.' },
  { en: 'Ventilate.', de: 'Lüften.', fr: 'Ventiler.', ar: 'هوِّ.' },
  { en: 'Do not allow product to reach sewage system or surface water.', de: 'Nicht in die Kanalisation oder in Oberflächengewässer gelangen lassen.', fr: 'Empêcher toute pénétration dans les égouts ou les eaux de surface.', ar: 'لا تدع المنتج يصل إلى المجاري أو المياه السطحية.' },
  { en: 'Prevent further leakage or spillage if safe to do so.', de: 'Weitere Leckage oder Verschütten wenn möglich verhindern.', fr: 'Empêcher toute fuite ou tout déversement supplémentaire si cela peut être fait sans risque.', ar: 'امنع أي تسرب إضافي إذا كان ذلك آمناً.' },
  { en: 'Store in a well-ventilated place. Keep container tightly closed.', de: 'An einem gut belüfteten Ort aufbewahren. Behälter dicht verschlossen halten.', fr: 'Conserver dans un endroit bien ventilé. Maintenir le récipient fermé de manière étanche.', ar: 'يُحفظ في مكان جيد التهوية. تُبقى العبوة مغلقة بإحكام.' },
  { en: 'Store locked up.', de: 'Unter Verschluss aufbewahren.', fr: 'Conserver sous clé.', ar: 'يُحفظ في مكان مقفل.' },
  { en: 'Keep container in a well-ventilated place.', de: 'Behälter an einem gut belüfteten Ort aufbewahren.', fr: 'Conserver le récipient dans un endroit bien ventilé.', ar: 'أبقِ العبوة في مكان جيد التهوية.' },
  { en: 'Protect from sunlight.', de: 'Vor Sonnenlicht schützen.', fr: 'Protéger de la lumière du soleil.', ar: 'احمِه من ضوء الشمس.' },
  { en: 'Keep cool.', de: 'Kühl halten.', fr: 'Conserver au frais.', ar: 'يحفظ بارداً.' },
  { en: 'Store away from oxidizing agents.', de: 'Getrennt von oxidierend wirkenden Stoffen aufbewahren.', fr: 'Conserver à l’écart des agents comburants.', ar: 'يحفظ بعيداً عن المواد المؤكسدة.' },
  { en: 'Store away from incompatible substances.', de: 'Getrennt von unvereinbaren Stoffen aufbewahren.', fr: 'Conserver à l’écart des matières incompatibles.', ar: 'يحفظ بعيداً عن المواد غير المتوافقة.' },
  { en: 'Keep only in original container.', de: 'Nur im Originalbehälter aufbewahren.', fr: 'Ne conserver le produit que dans son récipient d’origine.', ar: 'لا تحتفظ بالمنتج إلا في عبوته الأصلية.' },
  { en: 'Do not eat, drink or smoke when using this product.', de: 'Beim Gebrauch des Produktes nicht essen, trinken oder rauchen.', fr: 'Ne pas manger, boire ou fumer en manipulant ce produit.', ar: 'لا تأكل أو تشرب أو تدخن عند استعمال هذا المنتج.' },
  { en: 'Use only outdoors or in a well-ventilated area.', de: 'Nur im Freien oder in gut belüfteten Räumen verwenden.', fr: 'Utiliser uniquement à l’extérieur ou dans un lieu bien ventilé.', ar: 'استعمله في الهواء الطلق أو في مكان جيد التهوية فقط.' },
  { en: 'Wear protective gloves/protective clothing/eye protection/face protection.', de: 'Schutzhandschuhe/Schutzkleidung/Augenschutz/Gesichtsschutz tragen.', fr: 'Porter des gants de protection, des vêtements de protection, un équipement de protection des yeux et du visage.', ar: 'ارتد قفازات واقية وملابس واقية وواقي عينين وواقي وجه.' },
  { en: 'Keep away from heat, hot surfaces, sparks, open flames and other ignition sources. No smoking.', de: 'Von Hitze, heißen Oberflächen, Funken, offenen Flammen und anderen Zündquellen fernhalten. Nicht rauchen.', fr: 'Tenir à l’écart de la chaleur, des surfaces chaudes, des étincelles, des flammes nues et de toute autre source d’inflammation. Ne pas fumer.', ar: 'أبقِه بعيداً عن الحرارة والأسطح الساخنة والشرر واللهب المكشوف وكل مصادر الاشتعال. التدخين ممنوع.' },
  { en: 'In case of inadequate ventilation, wear respiratory protection.', de: 'Bei unzureichender Belüdung Atemschutz tragen.', fr: 'En cas de ventilation insuffisante, porter un appareil respiratoire approprié.', ar: 'عند عدم كفاية التهوية، ارتد جهاز حماية تنفسية.' },
  { en: 'Dispose of contents/container in accordance with local, regional, national and international regulations.', de: 'Inhalt/Behälter gemäß lokalen, regionalen, nationalen und internationalen Vorschriften entsorgen.', fr: 'Éliminer le contenu et le récipient conformément aux réglementations locales, régionales, nationales et internationales.', ar: 'تخلّص من المحتوى والعبوة وفقاً للأنظمة المحلية والإقليمية والوطنية والدولية.' },
  { en: 'Empty containers should be taken to a licensed waste site for recycling.', de: 'Leere Behälter einem zugelassenen Recyclinghof zuführen.', fr: 'Les récipients vides doivent être apportés dans une installation agréée de traitement des déchets pour recyclage.', ar: 'تُرسل العبوات الفارغة إلى موقع معتمد لإعادة التدوير.' },
  { en: 'Description of first aid measures', de: 'Angaben zur Ersten Hilfe', fr: 'Description des mesures de premiers secours' },
  { en: 'Notes for the physician', de: 'Hinweise für den Arzt', fr: 'Notes à l’intention du médecin' },
  { en: 'Most important symptoms and effects, both acute and delayed', de: 'Wichtigste akute und verzögert auftretende Symptome und Wirkungen', fr: 'Principaux symptômes et effets, aigus et différés', ar: 'أهم الأعراض والآثار الحادة والمتأخرة' },
  { en: 'Fire-fighting measures', de: 'Maßnahmen zur Brandbekämpfung', fr: 'Mesures de lutte contre l’incendie' },
  { en: 'Accidental release measures', de: 'Maßnahmen bei unbeabsichtigter Freisetzung', fr: 'Mesures en cas de dispersion accidentelle' },
  { en: 'Handling and storage', de: 'Handhabung und Lagerung', fr: 'Manipulation et stockage' },
  { en: 'Precautions for safe handling', de: 'Schutzmaßnahmen für die sichere Handhabung', fr: 'Précautions pour la manipulation en toute sécurité' },
  { en: 'Conditions for safe storage, including any incompatibilities', de: 'Sichere Aufbewahrungsbedingungen einschließlich etwaiger Unverträglichkeiten', fr: 'Conditions d’entreposage sûr, y compris les incompatibilités' },
  { en: 'Storage compatibility', de: 'Lagerkompatibilität', fr: 'Compatibilité de stockage' },
  { en: 'Exposure controls/personal protection', de: 'Begrenzung und Überwachung der Exposition/persönliche Schutzausrüstungen', fr: 'Contrôles de l’exposition/protections individuelles' },
  { en: 'Disposal considerations', de: 'Hinweise zur Entsorgung', fr: 'Informations relatives à l’élimination' },
  { en: 'This material and its container must be disposed of as hazardous waste.', de: 'Dieses Material und sein Behälter sind als gefährlicher Abfall zu entsorgen.', fr: 'Ce produit et son récipient doivent être éliminés comme déchets dangereux.', ar: 'يجب التخلص من هذه المادة وعبوتها كنفايات خطرة.' },
];

const BY_SOURCE = new Map<string, Entry>();
for (const e of SDS_SENTENCES) {
  for (const lang of ['en', 'de', 'es', 'it', 'ar'] as const) {
    const v = e[lang];
    if (v) {
      const k = trKey(v);
      if (k && !BY_SOURCE.has(k)) BY_SOURCE.set(k, e);
    }
  }
}

export interface TranslateResult {
  text: string;
  covered: number;
  total: number;
  /** segments the library does not know, verbatim */
  missing: string[];
  lang: SdsLangCode;
}

/** Split into translatable segments (sentences, bullet items, label lines). */
export function segments(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.;])\s+(?=[A-ZÀ-Þ\u0600-\u06ff(•])/))
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

/** Offline, library-only translation. Never guesses: unknown text passes through. */
export function translateText(text: string, target: 'fr' | 'ar' = 'fr'): TranslateResult {
  const parts = segments(text);
  let covered = 0;
  const missing: string[] = [];
  const out = parts.map((seg) => {
    const e = BY_SOURCE.get(trKey(seg));
    if (e) {
      const v = target === 'fr' ? e.fr : e.ar;
      if (v) { covered++; return v; }
    }
    missing.push(seg);
    return seg;
  });
  return { text: out.join(' ').replace(/\s+([,.;:])/g, '$1').trim(), covered, total: parts.length, missing, lang: target };
}

/** True when an external engine is configured (env). */
export function translateEngineConfigured(): boolean {
  return !!process.env.HSEE_TRANSLATE_URL;
}

/**
 * Machine-translate residual prose through an operator-provided endpoint
 * (OpenAI-compatible chat completions). Off unless HSEE_TRANSLATE_URL is set.
 * Returns null on any problem — the caller then leaves the text for a human.
 */
export async function translateViaEndpoint(text: string, target: 'fr' | 'ar' = 'fr'): Promise<string | null> {
  const url = process.env.HSEE_TRANSLATE_URL;
  if (!url || !text.trim()) return null;
  const langName = target === 'fr' ? 'French' : 'Modern Standard Arabic';
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 30_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: ac.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.HSEE_TRANSLATE_KEY ? { Authorization: `Bearer ${process.env.HSEE_TRANSLATE_KEY}` } : {}),
      },
      body: JSON.stringify({
        model: process.env.HSEE_TRANSLATE_MODEL || 'default',
        temperature: 0,
        messages: [
          {
            role: 'system',
            content:
              `You translate safety data sheet text into ${langName} for an industrial chemical register. ` +
              'Use the official CLP/UNECE terminology (signal words, hazard statements, PPE names). ' +
              'Keep numbers, CAS/EC and UN identifiers unchanged. Output only the translation.',
          },
          { role: 'user', content: text },
        ],
      }),
    });
    if (!res.ok) return null;
    const j: any = await res.json();
    const out = j?.choices?.[0]?.message?.content ?? j?.data?.translation ?? '';
    const s = String(out).trim();
    return s.length > 0 && s.length < text.length * 8 ? s : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
