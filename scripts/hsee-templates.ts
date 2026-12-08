/* Trilingual (EN/FR/AR) HSEE content templates shared by the demo seed
   (scripts/seed.ts) and the Drive-workbook importer (scripts/seed-drive.ts). */
export type Tri = { en: string; fr: string; ar: string };
export type Kind = 'flammable' | 'acid' | 'base' | 'oxidizer' | 'gas' | 'low' | 'tox' | 'metal';

export function faFor(kind: Kind, n: Tri): Tri {
  switch (kind) {
    case 'tox':
      return {
        en: `POISON RISK (${n.en}) — call the poison centre (197) IMMEDIATELY, even if the person feels well. Remove from exposure; keep warm and at rest. Eyes: irrigate 15 min. Skin: wash with soap and water. Ingestion: do NOT induce vomiting — hospital transfer required.`,
        fr: `RISQUE D’INTOXICATION (${n.fr}) — appeler immédiatement le centre anti-poison (197), même en l’absence de symptômes. Retirer de l’exposition, maintenir au chaud et au repos. Yeux : rincer 15 min. Peau : laver au savon. Ingestion : NE PAS faire vomir — transfert hospitalier obligatoire.`,
        ar: `خطر التسمم (${n.ar}) — اتصل فورًا بمركز السموم (197) حتى لو لم تظهر أعراض. أبعِد المصاب عن مصدر التعرض وأبقِه دافئًا ومرتاحًا. العين: اشطف 15 دقيقة. الجلد: اغسل بالصابون والماء. البلع: لا تُحَدِّث التقيؤ — نقل إلى المستشفى إلزامي.`,
      };
    case 'acid':
      return {
        en: `Immediately remove contaminated clothing; rinse skin and eyes with water for at least 20 minutes. Inhalation: move to fresh air — call 197 if breathing is difficult. Eye contact: irrigate copiously with lids held open; do NOT attempt to neutralise. Ingestion: rinse mouth, small sips of water if conscious — NEVER give neutralising agents; call the poison centre.`,
        fr: `Retirer immédiatement les vêtements contaminés ; rincer peau et yeux à l’eau pendant au moins 20 minutes. Inhalation : aller à l’air frais — appeler le 197 si gêne respiratoire. Yeux : irrigation abondante, paupières écartées ; NE PAS neutraliser. Ingestion : se rincer la bouche, petites gorgées si conscient — JAMAIS d’agent neutralisant ; appeler le centre anti-poison.`,
        ar: `انزع الملابس الملوثة فورًا واشطف الجلد والعينين بالماء لمدة 20 دقيقة على الأقل. الاستنشاق: انقل المصاب إلى هواء نقي — اتصل بـ197 إذا صعُب التنفس. العين: اشطف بغزارة مع إبقاء الجفون مفتوحة — لا تحاول التحييد. البلع: اشطف الفم ورطّب بجرعات صغيرة إن كان واعيًا — لا تعطِ أي مادة محيِّدة أبدًا؛ اتصل بمركز السموم.`,
      };
    case 'base':
      return {
        en: `Alkali burn — remove contaminated clothing and rinse skin/eyes with water for at least 20 minutes. Inhalation: fresh air; call 197 if irritated. Ingestion: rinse mouth, small sips of water — NEVER induce vomiting or give acid neutralisers; call the poison centre immediately.`,
        fr: `Brûlure alcaline — retirer les vêtements contaminés et rincer peau/yeux à l’eau ≥ 20 min. Inhalation : air frais ; appeler le 197 si irritation. Ingestion : se rincer la bouche, petites gorgées — NE PAS faire vomir ni donner d’acide ; appeler le centre anti-poison.`,
        ar: `حروق قلوية — انزع الملابس الملوثة واشطف الجلد/العينين بالماء لمدة 20 دقيقة على الأقل. الاستنشاق: هواء نقي؛ اتصل بـ197 عند التهيج. البلع: اشطف الفم ورطّب بجرعات صغيرة — لا تُحَدِّث التقيؤ ولا تعطِ أحماضًا للتحييد؛ اتصل فورًا بمركز السموم.`,
      };
    case 'oxidizer':
      return {
        en: `Remove from exposure immediately; rinse skin/eyes with plenty of water for 15 minutes. Inhalation: fresh air and rest. Ingestion: call the poison centre (197) — do NOT induce vomiting. If swallowed by a worker, show this sheet and the SDS to the physician.`,
        fr: `Retirer immédiatement de l’exposition ; rincer peau/yeux abondamment 15 min. Inhalation : air frais et repos. Ingestion : appeler le centre anti-poison (197) — NE PAS faire vomir. Montrer cette fiche et le FDS au médecin.`,
        ar: `أبعِد المصاب فورًا واشطف الجلد/العينين بغزارة لمدة 15 دقيقة. الاستنشاق: هواء نقي وراحة. البلع: اتصل بمركز السموم (197) — لا تُحَدِّث التقيؤ. اعرض هذه الورقة وبطاقة السلامة على الطبيب.`,
      };
    case 'gas':
      return {
        en: `Remove the victim to fresh air immediately; keep warm and at rest. Loosen tight clothing. If not breathing, trained personnel must give artificial respiration and call emergency services (197/198).`,
        fr: `Transporter la victime à l’air frais immédiatement ; maintenir au chaud et au repos. Détendre les vêtements serrés. Si absence de respiration, ventilation artificielle par personne formée et appel des urgences (197/198).`,
        ar: `انقل المصاب إلى هواء نقي فورًا وأبقِه دافئًا ومرتاحًا. فك الملابس الضيقة. إذا توقف التنفس يُجبَر على شخص مدرَّب على إجراء التنفس الاصطناعي والاتصال بالطوارئ (197/198).`,
      };
    case 'flammable':
      return {
        en: `Inhalation: move to fresh air, rest; seek medical advice if symptoms persist. Skin: remove contaminated clothing; wash with soap and plenty of water. Eyes: rinse cautiously with water ≥ 15 min; remove contact lenses if easy. Ingestion: rinse mouth — do NOT induce vomiting; call the poison centre (197).`,
        fr: `Inhalation : aller à l’air frais, se reposer ; consulter en cas de persistance. Peau : retirer les vêtements contaminés ; laver au savon et à l’eau abondante. Yeux : rincer prudemment ≥ 15 min ; retirer les lentilles si facile. Ingestion : se rincer la bouche — NE PAS faire vomir ; appeler le centre anti-poison (197).`,
        ar: `الاستنشاق: انقل المصاب إلى هواء نقي واسترح؛ استشر الطبيب إذا استمرت الأعراض. الجلد: انزع الملابس الملوثة واغسل بالصابون والماء الغزير. العين: اشطف بحذر ≥ 15 دقيقة وأزل العدسات إن كان سهلًا. البلع: اشطف الفم — لا تُحَدِّث التقيؤ؛ اتصل بمركز السموم (197).`,
      };
    case 'metal':
      return {
        en: `Ingestion: call the poison centre (197) immediately — do NOT induce vomiting. Skin: wash with soap and water. Eyes: rinse 15 min. Inhalation of dust: fresh air; seek medical attention if cough persists.`,
        fr: `Ingestion : appeler immédiatement le centre anti-poison (197) — NE PAS faire vomir. Peau : laver au savon et à l’eau. Yeux : rincer 15 min. Inhalation de poussières : air frais ; consulter si la toux persiste.`,
        ar: `البلع: اتصل فورًا بمركز السموم (197) — لا تُحَدِّث التقيؤ. الجلد: اغسل بالصابون والماء. العين: اشطف 15 دقيقة. استنشاق الغبار: هواء نقي؛ استشر الطبيب إذا استمر السعال.`,
      };
    default: // low — oils, adhesives, coolant
      return {
        en: `No special first-aid measures expected under normal use. Eyes: rinse with water for 15 minutes. Skin: wash with soap and water. If irritation persists, seek medical attention. Inhalation of fumes: fresh air.`,
        fr: `Aucune mesure spéciale attendue en usage normal. Yeux : rincer à l’eau 15 min. Peau : laver au savon et à l’eau. Si irritation persistante, consulter. Inhalation de vapeurs : air frais.`,
        ar: `لا تُتوقع إجراءات خاصة عند الاستخدام الاعتيادي. العين: اشطف بالماء 15 دقيقة. الجلد: اغسل بالصابون والماء. إذا استمر التهيج استشر الطبيب. استنشاق الأبخرة: هواء نقي.`,
      };
  }
}

export function spillFor(kind: Kind): Tri {
  switch (kind) {
    case 'acid':
      return {
        en: 'Wear full PPE including face shield. Stop the leak if safe. Absorb directly with dry inert material — do NOT water-dilute a concentrated spill — into ACID-labelled drums. Keep away from alkalis, metals and drains; ventilate the area.',
        fr: 'EPI complet avec écran facial. Bloquer la fuite si possible. Absorber directement avec matière inerte sèche — NE PAS diluer un déversement concentré — dans des fûts ACID. Éloigner des alcalins, métaux et évacuations ; aérer.',
        ar: 'ارتدِ معدات الوقاية كاملة بما فيها درع الوجه. أوقف التسرب إن كان آمنًا. امتص مباشرة بمادة خاملة جافة — لا تخفف التسرب المركّز بالماء — داخل طوابم موسومة ACID. أبعِه عن القلويات والمعادن والمجاري وهوِّ المنطقة.',
      };
    case 'base':
      return {
        en: 'Wear PPE incl. face shield. Stop the leak safely. Absorb with inert material into ALKALI-labelled drums. Prevent entry to drains — alkaline runoff disrupts the treatment plant. Ventilate; wash area with dilute boric solution if advised by HSEE.',
        fr: 'EPI avec écran facial. Bloquer la fuite sans risque. Absorber avec matière inerte dans des fûts ALKALI. Éviter les évacuations — les eaux alcalines perturbent la station. Aérer ; rincer au borax si conseillé par l’HSEE.',
        ar: 'ارتدِ معدات الوقاية مع درع وجه. أوقف التسرب بأمان. امتص بمادة خاملة داخل طوابم موسومة ALKALI. منع دخول المجاري — المياه القلوية تُعطّل محطة المعالجة. هوِّ المنطقة واغسل بمحلول بوراكس إن نصح HSEE.',
      };
    case 'oxidizer':
      return {
        en: 'Isolate the area and eliminate ALL combustible materials (paper, rags, solvents) from the vicinity. Absorb with non-combustible material into OXIDISER-labelled drums. Rinse area with plenty of water afterwards. Report the release to HSEE.',
        fr: 'Isoler la zone et ÉCARTER toute matière combustible (papier, chiffons, solvants). Absorber avec matière incombustible dans des fûts OXYDANT. Rincer abondamment ensuite. Déclarer le rejet à l’HSEE.',
        ar: 'اعزل المنطقة وأبعد كل المواد القابلة للاحتراق (ورق، خرق، مذيبات). امتص بمادة غير قابلة للاحتراق داخل طوابم موسومة OXIDISER. اشطف المنطقة بعدها بالماء الغزير وأبلغ HSEE.',
      };
    case 'gas':
      return {
        en: 'Evacuate and isolate the area if a leak cannot be stopped. Close the cylinder valve only if it can be done without risk. Do not repair the leak yourself. ventilate; eliminate ignition sources; call HSEE and the supplier.',
        fr: 'Évacuer et isoler la zone si la fuite ne peut être stoppée. Fermer la vanne uniquement sans risque. Ne pas réparer soi-même. Aérer ; supprimer les sources d’allumage ; appeler l’HSEE et le fournisseur.',
        ar: 'أخلِ المنطقة واعزلها إذا تعذّر إيقاف التسرب. أغلق صمام الأسطوانة فقط إن كان ذلك بلا خطر. لا تصلح التسرب بنفسك. هيِّ وأبعد مصادر الاشتعال واتصل بـHSEE والمورد.',
      };
    case 'metal':
      return {
        en: 'Heavy-metal spill: avoid dust generation (do not dry-sweep). Wet-wipe or HEPA-vacuum into labelled heavy-metal waste. Prevent all discharge to drains and soil; wash hands after cleanup; report to HSEE.',
        fr: 'Déversement métal lourd : éviter la poussière (ne pas balayer sec). Essuyer humide ou aspirateur HEPA vers déchet métal lourd. Aucun rejet égouts/sol ; se laver les mains ; déclarer à l’HSEE.',
        ar: 'تسرب معادن ثقيلة: تجنب توليد الغبار (لا تكنس جافًا). امسح مبللًا أو استخدم مكنسة HEPA نحو نفايات المعادن الثقيلة. لا إفراج في المجاري أو التربة، اغسل يديك بعد التنظيف وأبلغ HSEE.',
      };
    case 'flammable':
      return {
        en: 'Evacuate unnecessary personnel and ventilate. Stop the leak safely with non-sparking tools. Absorb with inert material (vermiculite, dry sand) into labelled SOLVENT drums. Keep away from ignition sources; never wash into drains.',
        fr: 'Évacuer le personnel superflu et aérer. Bloquer la fuite sans risque (outillage anti-étincelles). Absorber avec vermiculite/sable sec dans des fûts SOLVANT. Éloigner des sources d’allumage ; ne jamais rejeter aux éviers.',
        ar: 'أخلِ غير الضروريين وهيِّ المنطقة. أوقف التسرب بأدوات لا تُحدث شررًا. امتص بمادة خاملة (فيرميكيولايت أو رمل جاف) داخل طوابم موسومة SOLVENT. أبقِه بعيدًا عن مصادر الاشتعال ولا تُفرِغه في المجاري أبدًا.',
      };
    default: // low
      return {
        en: 'Wipe or absorb with inert material and place in the labelled waste stream. Avoid draining to sewer. Large spills: contain with trays, collect and notify HSEE.',
        fr: 'Essuyer ou absorber avec matière inerte et déposer dans le flux de déchets étiqueté. Éviter les éviers. Grand déversement : contenir, collecter et prévenir l’HSEE.',
        ar: 'امسح أو امتص بمادة خاملة وضعه في مسار النفايات الموسوم. تجنب المجاري. في حالات التسرب الكبيرة: احصره بصواني واجمعه وأبلغ HSEE.',
      };
  }
}

export function fireFor(kind: Kind): Tri {
  switch (kind) {
    case 'acid':
      return {
        en: 'Dry chemical, CO2 or water spray. Never use a direct water jet on concentrated acid — it may spatter violently. Wear self-contained breathing apparatus and acid-resistant suit; cool containers from maximum distance.',
        fr: 'Poudre sèche, CO2 ou eau en brouillard. Jamais de jet direct sur un acide concentré — risque d’éclaboussures violentes. ARI + combinaison acide ; refroidir les récipients à distance maximale.',
        ar: 'مادة جافة أو ثاني أكسيد الكربون أو رذاذ الماء. لا تستخدم خرطومًا مباشرًا مع حمض مركّز — قد يتناثر بعنف. ارتدِ جهاز تنفس مستقل وبدلة مقاومة للحمض وبرّد الحاويات من أقصى مسافة.',
      };
    case 'base':
      return {
        en: 'Water spray, dry chemical or CO2. Wear SCBA and alkali-resistant suit. Move unexposed containers from the fire area if safe.',
        fr: 'Eau en brouillard, poudre sèche ou CO2. ARI + combinaison résistante aux alcalins. Déplacer les récipients non exposés si possible.',
        ar: 'رذاذ الماء أو مادة جافة أو ثاني أكسيد الكربون. ارتدِ جهاز تنفس مستقل وبدلة مقاومة للقلويات وانقل الحاويات البعيدة عن الحريق إن كان آمنًا.',
      };
    case 'oxidizer':
      return {
        en: 'Water spray, dry chemical or CO2. REMOVE all combustible material — oxidisers intensify fire and may sustain combustion. Wear SCBA; cool exposed cylinders with spray from maximum distance.',
        fr: 'Eau en brouillard, poudre sèche ou CO2. ÉCARTER toute matière combustible — un comburant intensifie l’incendie et peut l’entretenir. ARI ; refroidir les bouteilles exposées à distance.',
        ar: 'رذاذ الماء أو مادة جافة أو ثاني أكسيد الكربون. أبعد كل المواد القابلة للاحتراق — المادة الموقدة تشعل النار وقد يدوم الاحتراق. ارتدِ جهاز تنفس مستقل وبرّد الأسطوانات من أقصى مسافة.',
      };
    case 'gas':
      return {
        en: 'Shut off the gas supply if safe. Water spray to cool exposed cylinders from cover. Evacuate a wide radius if a cylinder is damaged or the fire is not controlled. Wear SCBA; fight from upwind.',
        fr: 'Couper l’alimentation gaz si possible. Eau en brouillard pour refroidir les bouteilles exposées depuis un abri. Évacuer un large périmètre si bouteille endommagée. ARI ; combattre depuis le vent.',
        ar: 'أوقف إمداد الغاز إن كان ذلك آمنًا. استخدم رذاذ الماء لتبريد الأسطوانات المكشوفة من خلف حاجز. أخلِ نطاقًا واسعًا إذا تضررت الأسطوانة أو لم يُسيطر على الحريق. ارتدِ جهاز تنفس مستقل وقاتل الحريق من جهة الريح.',
      };
    case 'flammable':
      return {
        en: 'Water spray, dry chemical, foam or CO2. Do NOT use a direct water jet on burning liquid (splash risk). Wear SCBA and full PPE; move containers from the fire area if safe. Fight from upwind — combustion products are toxic.',
        fr: 'Eau en brouillard, poudre sèche, mousse ou CO2. NE PAS utiliser de jet direct sur le liquide en feu (éclaboussures). ARI + EPI complets ; déplacer les récipients si possible. Combattre contre le vent — fumes toxiques.',
        ar: 'رذاذ الماء أو مادة جافة أو رغوة أو ثاني أكسيد الكربون. لا تستخدم خرطومًا مباشرًا على سائل مشتعل (خطر التناثر). ارتدِ جهاز تنفس مستقل وكامل المعدات وانقل الحاويات إن كان آمنًا. قاتل من جهة الريع — منتجات الاحتراق سامة.',
      };
    default:
      return {
        en: 'Dry chemical, CO2, foam or water spray. Wear SCBA as a precaution. Prevent runoff into drains.',
        fr: 'Poudre sèche, CO2, mousse ou eau en brouillard. ARI par précaution. Empêcher les eaux de ruissellement vers les éviers.',
        ar: 'مادة جافة أو ثاني أكسيد الكربون أو رغوة أو رذاذ ماء. ارتدِ جهاز تنفس مستقل احترازيًا. منع جريان المياه نحو المجاري.',
      };
  }
}

export function envFor(kind: Kind): Tri {
  switch (kind) {
    case 'acid':
      return {
        en: 'Acidifies soil and watercourses and is toxic to aquatic life at low pH. Prevent ANY discharge to drains or soil; neutralise releases only as directed by HSEE; report incidents to the environmental officer.',
        fr: 'Acidifie sol et cours d’eau et est toxique pour la vie aquatique à faible pH. Aucun rejet égouts/sol ; neutraliser uniquement selon consigne HSEE ; déclarer à l’agent environnement.',
        ar: 'حمضي يرفع حمضية التربة ومجرى المياه وسام للحياة المائية عند انخفاض الأس الهيدروجيني. مانع كل إفراج في المجاري أو التربة؛ يُحيَّد فقط تحت إشراف HSEE وتُبلَّغ الحوادث للمسؤول البيئي.',
      };
    case 'base':
      return {
        en: 'Alkalis raise the pH of water and harm aquatic organisms and treatment bacteria. Prevent discharge to drains and soil; collect residues for authorised treatment.',
        fr: 'Les alcalins élèvent le pH et nuisent aux organismes aquatiques et aux bactéries de station. Empêcher tout rejet égouts/sol ; collecter les résidus pour traitement agréé.',
        ar: 'القلويات ترفع الأس الهيدروجيني وتضر بالكائنات المائية وكائنات محطة المعالجة. منع الإفراج في المجاري والتربة واجمع الرواسب لمعالجة مرخصة.',
      };
    case 'oxidizer':
      return {
        en: 'Oxidising to the environment — depletes reducing substances in water and may harm treatment microbes. Prevent release; collect residues for licensed treatment; never pour to drains.',
        fr: 'Comburant pour l’environnement — consomme les substances réductrices de l’eau et nuit aux bactéries de station. Éviter tout rejet ; collecter pour traitement agréé ; jamais aux éviers.',
        ar: 'موقد للبيئة — يستنزف المواد المختزلة في الماء ويضر بدائنات محطة المعالجة. منع الإفراج واجمع الرواسب لمعالجة مرخصة ولا تُفرِغ في المجاري أبدًا.',
      };
    case 'gas':
      return {
        en: 'Prevent uncontrolled release: recover or return cylinders to the supplier. R-134a is a potent greenhouse gas (GWP ≈ 1430) — leak-test equipment regularly. Not classified as aquatic-toxic but must not be ventoured routinely.',
        fr: 'Éviter tout rejet incontrôlé : récupérer ou retourner les bouteilles au fournisseur. R-134a est un gaz à effet de serre puissant (PGP ≈ 1430) — tester régulièrement les circuits. Non toxique aquatique, ne pas purgeer systématiquement.',
        ar: 'منع الانبعاث غير المسيطر عليه: أعد الأسطوانات للمورد. غاز R-134a قوي الأثر على الاحتباس الحراري (GWP ≈ 1430) — اختبر التوصيلات بانتظام. غير سام للمياه لكن لا يُفرَّغ اعتياديًا.',
      };
    case 'metal':
      return {
        en: 'TOXIC TO AQUATIC LIFE with long-lasting effects — heavy metal. Never discharge to drains or soil; collect all residues and rinsates as heavy-metal waste for licensed treatment.',
        fr: 'TOXIQUE POUR LA VIE AQUATIQUE avec effets durables — métal lourd. Jamais aux égouts/sol ; collecter résidus et rinçures en déchet métal lourd.',
        ar: 'سام للحياة المائية مع تأثيرات طويلة الأمد — معدن ثقيل. لا تُفرِغ في المجاري أو التربة أبدًا؛ اجمع كل الرواسب والمياه الغسلة كنفايات معادن ثقيلة.',
      };
    case 'flammable':
      return {
        en: 'Highly volatile VOC — prevents biodegradation at high concentration and contributes to smog. Do not evaporate to the atmosphere; prevent entry to drains; collect for licensed solvent recovery.',
        fr: 'COV hautement volatil — empêche la biodégradation à forte concentration et contribue au smog. Ne pas évaporer à l’atmosphère ; éviter les éviers ; collecter pour valorisation agréée.',
        ar: 'كائنات عضوية سهل التبخر — تمنع التحلل الحيوي عند التركيز العالي وتُساهم في الضباب الدخاني. لا تُبخِّر في الجو وامنع دخول المجاري واجمعه لاسترجاع مرخص.',
      };
    default:
      return {
        en: 'Low aquatic toxicity expected; oils may form films on water surfaces — collect and dispose via the licensed contractor. Prevent release to drains and soil.',
        fr: 'Toxicité aquatique faible attendue ; les huiles peuvent filmer l’eau — collecter et éliminer via le sous-traitant agréé. Aucun rejet égouts/sol.',
        ar: 'تُتوقع سمية مائية منخفضة؛ الزيوت قد تكوّن طبقات على سطح الماء — اجمعه وتخلص منه عبر المقاول المرخص. مانع الإفراج في المجاري والتربة.',
      };
  }
}

export function dispFor(kind: Kind, drum: string, catLabel: string): Tri {
  const en = `Collect in the labelled container (${drum}) for ${catLabel} and dispose via LEONI's licensed hazardous-waste contractor. Triple-rinse empty original containers into the same stream. Comply with LR99-11 / Decree 98-278 — never discharge to drains or ordinary landfill.`;
  const fr = `Collecter dans le récipient étiqueté (${drum}) — flux ${catLabel} — et éliminer via le sous-traitant agréé LEONI. Rincer trois fois les emballages vides dans le même flux. Conformément à la LR99-11 / Décret 98-278 — jamais aux éviers ni en décharge ordinaire.`;
  const ar = `اجمعه في العبوة الموسومة (${drum}) لمسار ${catLabel} وتخلص منه عبر مقاول النفايات الخطرة المرخص لشركة LEONI. اشطف العبوات الأصلية الفارغة ثلاث مرات في نفس المسار. التزم بالقانون 99-11 / المرسوم 98-278 — لا تُفرِغ في المجاري أو مرافق النفايات العادية.`;
  return { en, fr, ar };
}
