/**
 * Module 1 — parc machines : taxonomie, validation et référentiel normatif.
 *
 * Le cahier des charges demande un registre des équipements (nom, code interne, type/famille,
 * site et emplacement exact, fabricant, modèle, année de première installation, état/statut),
 * leur gestion documentaire, et la génération de deux documents HSEE à partir du manuel :
 * la fiche de sécurité au poste et la checklist de sécurité machine.
 *
 * Ce fichier ne calcule rien à partir de la base : il fixe **le vocabulaire** (familles, statuts,
 * criticités), **la liste des dangers** que l'analyseur peut reconnaître, et **la source normative**
 * de chaque famille de dangers et de chaque contrôle. Un risque ou un point de contrôle sans clé de
 * reconnaissance dans le manuel n'est pas proposé : une fiche qui invente un danger en fait oublier un
 * vrai.
 *
 * Référentiels cités (libellés courts, repris tels quels dans les documents générés) :
 *   EN ISO 12100:2010   sécurité des machines — principes généraux de conception, appréciation du risque
 *   EN ISO 13849-1:2023 parties relatives à la sécurité des fonctions de commande (niveau de performance)
 *   EN ISO 14120:2015   protections (dispositifs de protection fixes/mobiliers)
 *   EN ISO 14119:2013   dispositifs de verrouillage associés aux protections
 *   EN ISO 14118:2017   séquence de démarrage et choix des modes de fonctionnement
 *   EN ISO 13850:2015   fonction d'arrêt d'urgence — principes de conception
 *   EN ISO 13851:2019   commandes bidextiles   ·   EN ISO 13857:2019 distances de sécurité
 *   EN ISO 14122-1/-4   moyens d'accès permanents (échelles, plateformes, garde-corps)
 *   IEC 60204-1:2016    matériel électrique des machines — §5.6 isolement, §5.7 énergies résiduelles,
 *                       §5.8 mise à la terre, §18 informations données à l'utilisateur
 *   ISO 4413:2010 / ISO 4414:2010  hydraulique / pneumatique — règles générales et exigences de sécurité
 *   ISO 9927-1:2013     appareils de levage — inspections
 *   ISO 11228-1:2021    manutention manuelle par les opérateurs
 *   IEC 60825-1         sécurité des appareils à laser
 *   Directive 2006/42/CE (machines) — Règlement (UE) 2023/1230 applicable au 20 janvier 2027
 *   Directive 2003/10/CE (bruit) · Directive 2002/44/CE (vibrations) · Directive 1999/92/CE (ATEX)
 *   Directive 2014/68/UE (équipements sous pression) · Règlement (UE) 2016/425 (EPI)
 *   ISO 7010:2017+A:2023 symboles de sécurité (les pictogrammes de la plateforme viennent de tools/iso7010)
 */

/* ────────────────────────────────────────────────────────── vocabulaire */

export const MACHINE_FAMILIES = [
  'production', 'convoyeur', 'levage', 'compresseur', 'transformateur', 'poste_soudage',
  'presses', 'moulage', 'decoupe', 'assemblage', 'traitement_surface', 'utilites', 'laboratoire', 'autre',
] as const;
export type MachineFamily = (typeof MACHINE_FAMILIES)[number];

export const FAMILY_FR: Record<string, { label: string; note: string }> = {
  production: { label: 'Machine de production', note: 'ligne d’assemblage, bobinage, sertissage, test…' },
  convoyeur: { label: 'Convoyeur / manutention continue', note: 'bandes, rouleaux, tables élévatrices' },
  levage: { label: 'Équipement de levage', note: 'pont roulant, palan, potence, chariot élévateur' },
  compresseur: { label: 'Compresseur / air comprimé', note: 'utilité pneumatique, sécheur, réservoir' },
  transformateur: { label: 'Transformateur / poste électrique', note: 'HT/BT, armoire de puissance' },
  poste_soudage: { label: 'Poste de soudage', note: 'MIG/TIG, points par résistance, laser' },
  presses: { label: 'Presse / formage', note: 'presse excentrique, hydraulique, plieuse' },
  moulage: { label: 'Moulage / extrusion', note: 'injecteur, extrudeur, moule chaud' },
  decoupe: { label: 'Découpe / usinage', note: 'scie, poinçonneuse, CNC, meuleuse' },
  assemblage: { label: 'Assemblage / vissage', note: 'visseuse, riveteuse, presse à insérer' },
  traitement_surface: { label: 'Traitement de surface', note: 'bacs, nettoyage, phosphatation, séchoir' },
  utilites: { label: 'Utilité', note: 'groupe froid, chaudière, pompage, traitement d’air' },
  laboratoire: { label: 'Équipement de laboratoire / mesure', note: 'balancier, étuve, machine d’essai' },
  autre: { label: 'Autre équipement', note: 'à préciser dans la notice' },
};

export const MACHINE_STATUSES = ['active', 'standby', 'maintenance', 'out_of_service', 'retired'] as const;
export type MachineStatus = (typeof MACHINE_STATUSES)[number];

export const STATUS_FR: Record<string, string> = {
  active: 'En service', standby: 'Sous tension / en attente', maintenance: 'En maintenance',
  out_of_service: 'À l’arrêt', retired: 'Retirée / à réformer',
};

export const MACHINE_CRITICALITY = ['normal', 'high', 'safety_critical'] as const;
export const CRITICALITY_FR: Record<string, string> = {
  normal: 'Courante', high: 'Importante', safety_critical: 'Critique pour la sécurité',
};

/** Documents attendus autour d'une machine — le cahier des charges les nomme explicitement. */
export const MACHINE_DOC_KINDS = [
  'manual', 'job_sheet', 'notice', 'plan', 'photo', 'video', 'certificate', 'maintenance', 'other',
] as const;
export type MachineDocKind = (typeof MACHINE_DOC_KINDS)[number];

export const DOC_KIND_FR: Record<string, { label: string; mime: string[]; ext: string[]; analysable: boolean }> = {
  manual: { label: 'Manuel d’utilisation', mime: ['application/pdf'], ext: ['.pdf'], analysable: true },
  job_sheet: { label: 'Fiche de poste', mime: ['application/pdf'], ext: ['.pdf'], analysable: true },
  notice: { label: 'Notice / consigne', mime: ['application/pdf'], ext: ['.pdf'], analysable: true },
  plan: { label: 'Plan / schéma', mime: ['application/pdf', 'image/png', 'image/jpeg'], ext: ['.pdf', '.png', '.jpg', '.jpeg'], analysable: false },
  photo: { label: 'Photo', mime: ['image/png', 'image/jpeg', 'image/webp'], ext: ['.png', '.jpg', '.jpeg', '.webp'], analysable: false },
  video: { label: 'Vidéo', mime: ['video/mp4', 'video/webm'], ext: ['.mp4', '.webm'], analysable: false },
  certificate: { label: 'Certificat / procès-verbal', mime: ['application/pdf'], ext: ['.pdf'], analysable: false },
  maintenance: { label: 'Carnet / gamme de maintenance', mime: ['application/pdf'], ext: ['.pdf'], analysable: true },
  other: { label: 'Autre document', mime: ['application/pdf'], ext: ['.pdf'], analysable: false },
};

/** Ce que l'analyseur cherche dans le manuel, par danger. Les clés sont minuscules et accentuées :
 *  le texte du manuel est normalisé avant comparaison. */
/** EPI référencés par les familles de risques, avec leur norme — la fiche les cite tels quels. */
export const MACHINE_PPE: Record<string, { label: string; standard: string; sign: string; short: string }> = {
  goggles: { label: 'Lunettes de protection contre particules et projections', standard: 'EN 166 · filtre EN 170 si UV', sign: 'eyes', short: 'Lunettes' },
  face_shield: { label: 'Écran facial complet', standard: 'EN 166 (classe optique 1)', sign: 'face_shield', short: 'Écran facial' },
  gloves: { label: 'Gants de protection contre les coupures et projections', standard: 'EN 388 (niveau selon l’organe) · EN ISO 21420', sign: 'hands', short: 'Gants' },
  apron: { label: 'Tablier de protection', standard: 'EN ISO 11611 (soudage) · EN 14605 (chimique)', sign: 'apron', short: 'Tablier' },
  ear_protection: { label: 'Bouchons ou casque anti-bruit', standard: 'EN 352-1 / EN 352-2 ; portée dès 80 dB(A) — directive 2003/10/CE', sign: 'ears', short: 'Protection auditive' },
  safety_shoes: { label: 'Chaussures de sécurité à semelle anti-perforation', standard: 'EN ISO 20345 : S3', sign: 'feet', short: 'Chaussures' },
  respiratory: { label: 'Appareil de protection respiratoire anti-poussières', standard: 'EN 149 (FFP2) ou demi-masque EN 140 + filtre', sign: 'respiratory', short: 'Voies respiratoires' },
  welding_eyes: { label: 'Cagoule de soudage avec filtre adapté au procédé', standard: 'EN 175 · EN 379 (teinte selon le courant)', sign: 'welding', short: 'Cagoule de soudage' },
  insulating_gloves: { label: 'Gants isolants électriques, vérifiés et datés', standard: 'IEC 60903 (classe selon la tension)', sign: 'hands', short: 'Gants isolants' },
  harness: { label: 'Harnais antichute avec absorbeur d’énergie', standard: 'EN 361 · EN 355 (à utiliser par du personnel formé)', sign: 'harness', short: 'Harnais antichute' },
};

export interface RiskFamily {
  key: string;
  fr: string;
  /** dangers mentionnés dans le texte ; la ligne complète devient la citation du document généré */
  keys: string[];
  /** mesures de prévention proposées quand le danger est confirmé par le manuel */
  prevention: string[];
  ppe: string[];
  source: string;
  check: string;
  /** Cases de la grille « Risque / danger » de la fiche au poste : un danger unitaire par case. */
  hazards: string[];
}

export const RISK_FAMILIES: RiskFamily[] = [
  {
    key: 'mechanical', fr: 'Mécanique — écrasement, cisaillement, entraînement, projection',
    hazards: ['Coupure', 'Pincement', 'Écrasement', 'Entraînement', 'Projection de matière'],
    keys: ['parties mobiles', 'parties movibles', 'moving parts', 'entraînement', 'nip point', 'pinch', 'pincement', 'écrasement', 'crushing',
      'cisaillement', 'shearing', 'enchevêtrement', 'entanglement', 'rotation', 'rotating', 'courroie', 'belt', 'cardan',
      'projectile', 'projection', 'éjection', 'ejection', 'meule', 'grinding wheel', 'lame', 'blade', 'cut', 'coupure'],
    prevention: [
      'Carters et protections fixes démontposables uniquement avec outil (EN ISO 14120)',
      'Dispositif de verrouillage sur chaque accès mobile, avec contrôle de la séquence d’arrêt (EN ISO 14119)',
      'Arrêt d’urgence à réarmement manuel, accessible sans entrer dans la zone dangereuse (EN ISO 13850)',
      'Distances de sécurité aux ouvertures vérifiées selon EN ISO 13857',
    ],
    ppe: ['safety_shoes', 'goggles'],
    source: 'EN ISO 12100:2010 annexe A (listes de dangers) · EN ISO 14120:2015 · EN ISO 14119:2013 · EN ISO 13857:2019',
    check: 'Carter présent, fixé, aucun accès possible à la zone de travail, machine arrêtée. Verrou de protection testé',
  },
  {
    key: 'electrical', fr: 'Électrique — contact direct ou indirect, arc électrique',
    hazards: ['Contact direct', 'Contact indirect', 'Arc électrique'],
    keys: ['tension', 'voltage', 'électrique', 'electric', 'arc', 'court-circuit', 'short circuit', 'mise à la terre',
      'earthing', 'grounding', 'armoire', 'cabinet', 'ip', 'isolation', 'high voltage', 'ht/bt', 'live parts'],
    prevention: [
      'Isoler au sectionneur d’origine et condamner (IEC 60204-1 §5.6), puis vérifier l’absence de tension',
      'Continuité du conducteur de protection mesurée, circuits de protection différentielle essayés',
      'Indice de protection de l’armoire maintenu (IP indiqué sur la plaque), aucun câblage provisoire',
      'Accès réservé au personnel habilité, consignation électrique selon la procédure interne',
    ],
    ppe: ['gloves', 'safety_shoes', 'goggles'],
    source: 'IEC 60204-1:2016 §5.6 à §5.8 et §18 · habilitation électrique selon la procédure interne',
    check: 'Serrure d’armoire fermée, aucun conducteur apparent, étiquette de condamnation en place si intervention',
  },
  {
    key: 'stored_energy', fr: 'Énergies résiduelles — pression, ressort, gravité, thermique',
    hazards: ['Pression résiduelle', 'Ressort débloqué', 'Chute de la partie soulevée'],
    keys: ['pression', 'pressure', 'hydraulique', 'hydraulic', 'pneumatique', 'pneumatic', 'accumulateur', 'accumulator',
      'ressort', 'spring', 'gravité', 'gravity', 'énergie stockée', 'stored energy', 'vide', 'vacuum', 'chaleur résiduelle',
      'résiduel', 'purge', 'bleed'],
    prevention: [
      'Consignation avec purge des énergies résiduelles avant toute intervention (IEC 60204-1 §5.7)',
      'Brides et supports anti-chute sur tout élément soulevable ; le vérin est calé ou maintenu mécaniquement',
      'Soupapes de sécurité et manomètres accessibles, tarage tracé dans le carnet de maintenance',
      'Refroidissement / mise à température ambiante vérifié avant ouverture d’un circuit chaud',
    ],
    ppe: ['gloves', 'goggles', 'apron'],
    source: 'IEC 60204-1:2016 §5.7 · ISO 4413:2010 (hydraulique) · ISO 4414:2010 (pneumatique) · Directive 2014/68/UE',
    check: 'Manomètres à zéro avant intervention, purge ouverte, énergie résiduelle nulle — consignation posée',
  },
  {
    key: 'thermal', fr: 'Thermique — brûlures, surfaces chaudes, projection de matière en fusion',
    hazards: ['Brûlure au contact', 'Rayonnement chaud', 'Projection en fusion'],
    keys: ['surface chaude', 'hot surface', 'brûlure', 'burn', 'température', 'temperature', 'chaud', 'heated',
      'moule chaud', 'molten', 'fusion', 'soudure', 'welding', 'étincelle', 'spatter', 'rayonnement', 'steam', 'vapeur'],
    prevention: [
      'Écran ou carter thermique, signalisation de la zone chaude (ISO 7010 W017)',
      'Temps de refroidissement imposé avant intervention, mentionné dans la gamme de maintenance',
      'Gants et manches anti-chaleur adaptés au risque identifié, vêtements fermés sans partie pendante',
      'Extraction des fumées et airs chauds maintenue en service',
    ],
    ppe: ['gloves', 'apron', 'face_shield'],
    source: 'EN ISO 12100:2010 (danger thermique) · ISO 7010:2017 (W017 surface chaude) · Directive 2003/10/CE pour le bruit associé',
    check: 'Marquage de zone chaude visible, extraction en fonctionnement, EPI anti-chaleur disponibles au poste',
  },
  {
    key: 'noise_vibration', fr: 'Bruit et vibrations — exposition de l’opérateur',
    hazards: ['Bruit', 'Vibrations main-bras'],
    keys: ['bruit', 'noise', 'dB', 'décibel', 'vibration', 'acoustique', 'sonore', 'casque', 'ear'],
    prevention: [
      'Niveau d’exposition mesuré et consigné, valeur limite et valeur déclencheur appliquées',
      'Protection auditive mise à disposition et portée en zone signalée (ISO 7010 : M003)',
      'Maintenance des organes bruyants (roulements, courroies, déséquilibres) suivie dans le carnet',
    ],
    ppe: ['ear_protection'],
    source: 'Directive 2003/10/CE (bruit) · Directive 2002/44/CE (vibrations) · ISO 7010:2017',
    check: 'Bouchons ou casque anti-bruit au poste, affichage de la zone de bruit, mesure à jour au registre',
  },
  {
    key: 'ergonomics', fr: 'Ergonomie — manutention manuelle, postures, troubles musculo-squelettiques',
    hazards: ['Manutention manuelle', 'Geste répétitif', 'Posture contrainte'],
    keys: ['manutention', 'handling', 'charge', 'lever', 'lift', 'ergonom', 'posture', 'TMS', 'répétitif', 'repetitive',
      'opérateur', 'chargement', 'déchargement', 'reach'],
    prevention: [
      'Aide à la manutention (palan, table élévatrice, équilibreur) dès qu’une masse dépasse le seuil défini par la gamme du poste',
      'Poste réglable, zone d’accès dégagée, cadence examinée avec l’opérateur concerné',
      'Limites de masse signalées, rotation de poste prévue en cas de geste répétitif (ISO 11228-1)',
    ],
    ppe: ['safety_shoes', 'gloves'],
    source: 'ISO 11228-1:2021 (manutention manuelle) · EN ISO 12100:2010 (contraintes ergonomiques)',
    check: 'Aide à la manutention disponible et en état, trajet dégagé, pas de geste forcé au poste',
  },
  {
    key: 'access_fall', fr: 'Accès et chutes — hauteur, plain-pied, moyens d’accès',
    hazards: ['Chute de plain-pied', 'Chute de hauteur', 'Accès par échelle'],
    keys: ['échelle', 'ladder', 'plateforme', 'platform', 'garde-corps', 'handrail', 'chute', 'fall', 'hauteur',
      'accès', 'access', 'marche', 'escabeau', 'harness', 'sol', 'floor', 'glissant', 'slip'],
    prevention: [
      'Moyens d’accès permanents conformes (garde-corps, main courante, nez de marche — EN ISO 14122)',
      'Sol antidérapant, aucune fuite d’huile ou d’air au sol, câbles hors des cheminements',
      'Zone de maintenance balisée ; le travail en hauteur passe d’abord par un moyen de protection collective',
    ],
    ppe: ['safety_shoes'],
    source: 'EN ISO 14122-1/-4:2016 (moyens d’accès permanents) · EN ISO 12100:2010 (glissement, trébuchement)',
    check: 'Garde-corps en place, sol propre et sec, éclairage de la zone d’intervention',
  },
  {
    key: 'substance', fr: 'Substances — lubrifiant, solvant, fumée, poussière, atmosphère explosive',
    hazards: ['Inhalation', 'Contact cutané', 'Projection oculaire'],
    keys: ['lubrifiant', 'lubricant', 'huile', 'oil', 'solvent', 'solvant', 'nettoyant', 'cleaner', 'vapor', 'brouillard',
      'mist', 'poussière', 'dust', 'ATEX', 'inflammable', 'combustible', 'fumée', 'fume', 'ventilation', 'extraction'],
    prevention: [
      'Fiche de données de sécurité du produit concernée consultée dans la plateforme (rubrique 7 et 8)',
      'Stockage des consommables à distance des surfaces chaudes, bidon fermé et étiqueté, bac de rétention',
      'Extraction et ventilation maintenues ; point de rejet contrôlé, EPI chimique porté au poste',
      'Zone classée et matériel ATEX, interdiction de modification du montage sans étude',
    ],
    ppe: ['gloves', 'goggles', 'apron'],
    source: 'Règlement (UE) N° 1272/2013 (CLP) · Directive 1999/92/CE (ATEX) · FDS du produit lue dans la plateforme',
    check: 'Bidon fermé et étiqueté, rétention en place, aspiration fonctionnelle, FDS disponible au poste',
  },
  {
    key: 'control_system', fr: 'Commande et modes — redémarrage inopiné, séquence, mode maintenance',
    hazards: ['Redémarrage intempestif', 'Défaut de séquence', 'Mode maintenance non sélectionné'],
    keys: ['mode', 'manual mode', 'automatic', 'auto', 'démarrage', 'start', 'restart', 'sequence', 'sécurité',
      'safety function', 'capteur', 'sensor', 'light curtain', 'barre immatérielle', 'tapis', 'mat', 'bidextile',
      'two-hand', 'PL', 'cat', 'validate', 'by-pass', 'bypass'],
    prevention: [
      'Sélection de mode avec remise à zéro obligatoire (EN ISO 14118) ; le mode maintenance limite vitesse et énergie',
      'Aucun by-pass permanent de fonction de sécurité : un by-pass est une dérogation écrite, datée, compensée',
      'Fonctions de sécurité essayées selon la période fixée par l’analyse (PLr de EN ISO 13849-1)',
      'Redémarrage impossible sans action volontaire de l’opérateur après consignation levée',
    ],
    ppe: [],
    source: 'EN ISO 13849-1:2023 (parties relatives à la sécurité des fonctions de commande) · EN ISO 14118:2017',
    check: 'Test de l’arrêt d’urgence et du rideau/rampe : arrêt effectif, redémarrage bloqué, aucun by-pass en place',
  },
  {
    key: 'lifting', fr: 'Levage — charge suspendue, élingage, rupture, renversement',
    hazards: ['Charge suspendue', 'Rupture d’élingage', 'Renversement'],
    keys: ['levage', 'lifting', 'grue', 'crane', 'palan', 'hoist', 'élingue', 'sling', 'crochet', 'hook', 'charge',
      'pont roulant', 'capacité', 'wll', 'swl', 'treuil', 'chariot élévateur', 'forklift'],
    prevention: [
      'Capacité nominale lisible, test de charge à jour consigné au registre (ISO 9927-1)',
      'Élingues et accessoires inspectés avant usage, rebut immédiat sur trace d’usure ou de déformation',
      'Interdiction de passer sous la charge, chemin de levée dégagé, commande tenue au plus près de la charge',
      'Anti-chute mécanique sur tout vérin ou bras soulevant une masse',
    ],
    ppe: ['safety_shoes', 'gloves'],
    source: 'ISO 9927-1:2013 (inspections des appareils de levage) · Directive 2006/42/CE · procédure interne d’élingage',
    check: 'PV de vérification périodique valide, élingues marquées et conformes, avertisseur de marche en service',
  },
  {
    key: 'radiation', fr: 'Rayonnements — laser, UV, champs électromagnétiques',
    hazards: ['Laser', 'UV', 'Champs électromagnétiques'],
    keys: ['laser', 'classe', 'class 3b', 'class 4', 'uv', 'rayonnement', 'radiation', 'plasma', 'haute fréquence',
      'champ magnétique', 'electromagnetic'],
    prevention: [
      'Confinement optique ou écrans opaques, classe du laser affichée (IEC 60825-1)',
      'Verres de protection au numéro d’onde du laser utilisé, port obligatoire et contrôlé',
      'Interdiction de porter bijoux ou outils métalliques à proximité d’une source HF',
    ],
    ppe: ['goggles', 'apron'],
    source: 'IEC 60825-1 (sécurité des appareils à laser) · Directive 2013/35/UE (champs électromagnétiques)',
    check: 'Classe et signalisation affichées, lunettes adaptées à la longueur d’onde, capot de protection fermé',
  },
];

export const RISK_BY_KEY = new Map(RISK_FAMILIES.map(r => [r.key, r]));

/* ------------------------------------------------------------------ fiche au poste (format annexe) */

/**
 * Consignes générales du poste : les règles d'établissement, identiques d'une machine à l'autre.
 * La fiche au poste les sépare des consignes particulières (celles qui viennent du manuel de CETTE
 * machine) parce que l'annexe 5 du modèle LEONI est construite ainsi — et parce que ce qui change
 * quand la machine change doit rester lisible en un coup d'œil.
 */
export const GENERAL_CONSIGNES: { text: string; source: string }[] = [
  { text: 'Seul le personnel formé et autorisé utilise la machine.', source: 'consignes générales HSEE de l’établissement' },
  { text: 'Assurer l’auto-maintenance de premier niveau prévue par la gamme.', source: 'consignes générales HSEE de l’établissement' },
  { text: 'Ne pas manger, boire ni fumer au poste.', source: 'consignes générales HSEE de l’établissement' },
  { text: 'Signaler au responsable de service tout besoin, écart ou presque-accident.', source: 'consignes générales HSEE de l’établissement' },
  { text: 'Avant intervention, appliquer la procédure de consignation validée pour les énergies présentes.', source: 'IEC 60204-1:2016 §5.6 · consignes générales HSEE' },
  { text: 'Retirer bijoux, vêtements amples et tout objet présentant un risque d’entraînement ; attacher les cheveux longs.', source: 'EN ISO 12100:2010 §5.5 · consignes générales HSEE' },
  { text: 'Ne jamais neutraliser un dispositif de sécurité, même pour quelques pièces.', source: 'EN ISO 14119:2013 · consignes générales HSEE' },
];

/** Conduite à tenir au poste, dans l'ordre où l'opérateur doit agir (modèle annexe 5). */
export const SECOURS_ACTIONS: { text: string; source: string }[] = [
  { text: 'Arrêter la machine (ARRÊT D’URGENCE).', source: 'EN ISO 13850:2015' },
  { text: 'Condamner avant toute intervention : cadenas personnel + étiquette nominative.', source: 'IEC 60204-1:2016 §5.6 · procédure interne de consignation' },
  { text: 'Prévenir votre responsable en cas d’accident : signaler toute blessure, même bénigne.', source: 'consignes générales HSEE de l’établissement' },
  { text: 'En cas de feu d’origine électrique : couper l’alimentation avant d’utiliser l’extincteur du poste.', source: 'consignes incendie du site' },
  { text: 'Ne pas déplacer la victime d’un traumatisme grave sauf danger immédiat.', source: 'consignes de premiers secours de l’établissement' },
];

/** Contrôles opérationnels attendus sur une machine, indépendamment du manuel.
 *  Un contrôle est conservé dans la checklist s’il est confirmé par le manuel **ou** s’il relève des
 *  fonctions de sécurité déclarées sur la fiche machine — jamais par simple conjecture. */
export const OPERATIONAL_CHECKS: { group: string; label: string; needs?: string; source: string; cadence: string }[] = [
  { group: 'Arrêt d’urgence', label: 'Test de chaque bouton d’arrêt d’urgence : coupure effective et réarmement manuel', needs: 'e-stop', source: 'EN ISO 13850:2015', cadence: 'mensuel' },
  { group: 'Protection', label: 'Carters et protections en place, aucun accès à la zone dangereuse machine arrêtée', source: 'EN ISO 14120:2015', cadence: 'à chaque prise de poste' },
  { group: 'Protection', label: 'Verrouillage des portes et capots : la séquence arrêt → autorisation d’accès est respectée', needs: 'interlock', source: 'EN ISO 14119:2013', cadence: 'mensuel' },
  { group: 'Protection', label: 'Dispositif sensible (rideau, rampe, tapis) : arrêt à la détection, aucune zone morte', needs: 'light_curtain', source: 'EN ISO 13849-1:2023', cadence: 'hebdomadaire' },
  { group: 'Commande', label: 'Commande bimanuelle : arrêt si un seul des deux boutons est actionné', needs: 'two_hand', source: 'EN ISO 13851:2019', cadence: 'mensuel' },
  { group: 'Commande', label: 'Sélection de mode et remise à zéro obligatoires avant redémarrage après intervention', source: 'EN ISO 14118:2017', cadence: 'à chaque intervention' },
  { group: 'Énergie', label: 'Consignation posée et énergies résiduelles purgées avant toute intervention', source: 'IEC 60204-1:2016 §5.6-§5.8', cadence: 'à chaque intervention' },
  { group: 'Énergie', label: 'Fuites d’huile, d’air ou d’eau : aucune au sol, niveaux dans la plage du carnet', source: 'ISO 4413:2010 · ISO 4414:2010', cadence: 'à chaque prise de poste' },
  { group: 'Électricité', label: 'Armoire fermée, IP maintenu, aucun câblage provisoire, conducteurs apparents absents', source: 'IEC 60204-1:2016', cadence: 'trimestriel' },
  { group: 'Environnement du poste', label: 'Éclairage, sol sec, dégagements et issues accessibles, extincteur et couverture anti-feu à proximité', source: 'consignes du site · ISO 7010:2017', cadence: 'à chaque prise de poste' },
  { group: 'Environnement du poste', label: 'Manuel d’utilisation et consignes de sécurité disponibles et à la version en vigueur au poste', source: 'IEC 60204-1:2016 §18', cadence: 'à chaque prise de poste' },
  { group: 'Maintenance', label: 'Carnet de maintenance à jour, graissage et serrage au programme, aucun organe bruyant neuf', source: 'ISO 9927-1:2013 · gamme interne', cadence: 'selon gamme' },
];

/**
 * Items réglementaires : dépendent de la famille, pas de l’humeur de l’analyseur. `needs`
 * conditionne la ligne à une fonction de sécurité réellement déclarée sur la machine, pour
 * ne jamais exiger le contrôle d’un équipement que l’établissement n’a pas.
 */
export const REGULATORY_CHECKS: Record<string, { label: string; source: string; cadence: string; needs?: string }[]> = {
  production: [
    { label: 'Déclaration / mise en service de la machine et dossier technique conservés', source: 'Directive 2006/42/CE — Règlement (UE) 2023/1230 au 20.01.2027', cadence: 'à la mise en service' },
    { label: 'Marquage CE, plaque signalétique lisible (fabricant, modèle, n° de série, années, pressions, tensions)', source: 'Directive 2006/42/CE · IEC 60204-1:2016 §18', cadence: 'annuel' },
    { label: 'Vérification périodique des installations électriques du poste', source: 'IEC 60204-1:2016 · procédure interne de vérification', cadence: 'annuel' },
  ],
  levage: [
    { label: 'Registre de sécurité de l’appareil de levage et procès-verbal de vérification générale périodique', source: 'ISO 9927-1:2013 · Directive 2006/42/CE', cadence: 'semestriel' },
    { label: 'Capacité nominale marquée, test de charge documenté, accessoires d’élingage tracés et rebutés', source: 'ISO 9927-1:2013', cadence: 'annuel' },
  ],
  compresseur: [
    { label: 'Épreuve et vérification du réservoir d’air, soupape de sécurité essayée, purge fonctionnelle', source: 'Directive 2014/68/UE (équipements sous pression) · ISO 4414:2010', cadence: 'annuel' },
    { label: 'Analyse d’air des réseaux de respiration ou d’air de process, le cas échéant', source: 'exigence process · ISO 4414:2010', cadence: 'semestriel' },
  ],
  transformateur: [
    { label: 'Vérification du matériel HT/BT, propreté des isolements, serrage des connexions, fonction des protections', source: 'IEC 61936-1 · IEC 60204-1:2016', cadence: 'annuel' },
    { label: 'Habilitation à jour du personnel d’exploitation, consignation et EPI adaptatifs disponibles', source: 'procédure interne d’habilitation électrique', cadence: 'annuel' },
  ],
  poste_soudage: [
    { label: 'Extraction des fumées mesurée et maintenue, écran anti-UV en bon état, absence de matériau combustible à proximité', source: 'Directive 2009/104/CE (équipements de travail au lieu de travail) · EN ISO 12100:2010', cadence: 'annuel' },
    { label: 'Permis de feu pour tout travail à chaud hors poste, signé avant le démarrage', source: 'consignes incendie du site', cadence: 'à chaque travail à chaud' },
  ],
  moulage: [
    { label: 'Protection contre les surfaces chaudes et les projections de matière en fusion, moule et canon en conformité', source: 'EN ISO 12100:2010 annexe A', cadence: 'à chaque prise de poste' },
    { label: 'Vérification des circuits de refroidissement et des fuites d’huile hydraulique sous le moule', source: 'ISO 4413:2010', cadence: 'mensuel' },
  ],
  decoupe: [
    { label: 'Dispositif de protection des mains (laser, rampe, pousse-piece) et meuleuse protégée, carter à la vitesse maximale', source: 'EN ISO 14120:2015 · EN ISO 13857:2019', cadence: 'hebdomadaire' },
    { label: 'Aspiration des poussières et copeaux, absence de projection au-delà du périmètre de la machine', source: 'Directive 2009/104/CE · EN ISO 12100:2010', cadence: 'mensuel' },
  ],
  traitement_surface: [
    { label: 'Ventilation et captage à la source mesurés, rétention des bacs, FDS consultables au poste', source: 'Règlement (UE) N° 1272/2013 (CLP) · Directive 98/24/CE (agents chimiques)', cadence: 'annuel' },
    { label: 'Rétention et état des bacs, détection de niveau, absence de mélange incompatible (acides / bases / cyanures)', source: 'consignes du site · tableau de compatibilité de la plateforme', cadence: 'à chaque prise de poste' },
  ],
  utilites: [
    { label: 'Vérification des appareils sous pression, chaudière et échangeurs, tenues de sécurité essayées', source: 'Directive 2014/68/UE', cadence: 'annuel' },
    { label: 'Détection gaz et ventilation du local technique fonctionnelles, registre de visite à jour', source: 'procédure interne · ISO 4414:2010', cadence: 'mensuel' },
  ],
  presses: [
    { label: 'Contrôle des dispositifs de sécurité par une personne compétente (bimanuel, rideau, arrêts d’urgence), rapport daté classé', source: 'EN ISO 13849-1:2023 (niveau de performance requis) · EN ISO 13851:2019', cadence: 'annuel', needs: 'light_curtain' },
    { label: 'Circuit hydraulique : pression de service maîtrisée, limiteur de pression essayé, flexible sans fuite ni cloque', source: 'ISO 4413:2010 · Directive 2014/68/UE si accumulation d’énergie', cadence: 'annuel' },
    { label: 'Exposition au bruit au poste mesurée et comparée au niveau d’action', source: 'directive 2003/10/CE · ISO 9612:2009', cadence: 'annuel' },
  ],
  convoyeur: [
    { label: 'Arrêt d’urgence à tirant testé sur toute la longueur, redémarrage seulement après réarmement manuel', source: 'EN ISO 13850:2015 · EN 620:2019 (convoyeurs à bande)', cadence: 'semestriel' },
    { label: 'Zones d’enchevêtrement (tambours, galets, courroies) protégées ; mise à l’arrêt et condamnation possibles pour l’intervention', source: 'EN 620:2019 · EN ISO 14120:2015', cadence: 'annuel' },
  ],
  assemblage: [
    { label: 'Vérification électrique du poste : continuité du conducteur de protection, différentiels essayés, serrage des bornes', source: 'IEC 60204-1:2016 §5 à §8 et §18', cadence: 'annuel' },
    { label: 'Étalonnage des visseuses et clés dynamométriques tracé, quand le couple conditionne la sécurité de l’assemblage', source: 'ISO 6789-1:2016 · gamme interne de contrôle', cadence: 'annuel' },
  ],
  autre: [
    { label: 'Analyse de risques documentée, protections et EPI validés par le responsable HSEE avant la mise en service', source: 'EN ISO 12100:2010 · Directive 2006/42/CE', cadence: 'à la mise en service' },
    { label: 'Vérifications périodiques exigées par la nature de l’équipement (électrique, sous pression, levage) tracées au registre', source: 'exigences légales locales et consignes du site', cadence: 'annuel' },
  ],
  laboratoire: [
    { label: 'Étalonnage et vérification des moyens de mesure, traçabilité conservée', source: 'ISO 10012 (management des mesures)', cadence: 'annuel' },
  ],
};

export const SAFETY_FUNCTIONS = [
  { key: 'e-stop', fr: 'Arrêt d’urgence' },
  { key: 'interlock', fr: 'Verrouillage des protections' },
  { key: 'light_curtain', fr: 'Rideau ou barre immatérielle de sécurité' },
  { key: 'mat', fr: 'Tapis de sécurité' },
  { key: 'two_hand', fr: 'Commande bimanuelle' },
  { key: 'speed_limit', fr: 'Limitation de vitesse / couple' },
  { key: 'pressure_relief', fr: 'Soupape / limiteur de pression' },
  { key: 'guard', fr: 'Protection fixe ou mobile' },
  { key: 'signalling', fr: 'Signalisation lumineuse et sonore' },
  { key: 'none', fr: 'Aucune fonction de sécurité déclarée' },
] as const;

/** Étapes canoniques d’une consignation ; chaque fiche n’affiche que celles confirmées par le manuel
 *  ou par une fonction de sécurité déclarée. */
export const LOTO_STEPS: { label: string; needs?: string; source: string }[] = [
  { label: 'Annoncer la consignation au responsable de poste et remplir la fiche de consignation', source: 'procédure interne HSEE de consignation' },
  { label: 'Séparer l’alimentation électrique au sectionneur d’origine, identifier le dispositif', needs: undefined, source: 'IEC 60204-1:2016 §5.6' },
  { label: 'Condamner par cadenas personnel et étiquette nominative, la clé reste avec l’intervenant', source: 'procédure interne HSEE de consignation' },
  { label: 'Purger ou dissiper les énergies résiduelles (pression, ressorts, gravité, condensateurs, thermique)', source: 'IEC 60204-1:2016 §5.7 · ISO 4413:2010' },
  { label: 'Vérifier l’absence de tension aux bornes de l’équipement', source: 'IEC 60204-1:2016 §5.6' },
  { label: 'Réaliser la mise à la terre et en court-circuit si la zone ou la tension l’exige', source: 'IEC 60204-1:2016 §5.8' },
  { label: 'Empêcher toute descente intempestive de la partie soulevée (cale, butée, élingue tendue)', source: 'ISO 9927-1:2013' },
  { label: 'Essayer la commande pour confirmer l’impossibilité de démarrage, puis laisser l’arrêt d’urgence actionné', source: 'EN ISO 14118:2017' },
  { label: 'À la fin des travaux : dégager la zone, retirer les condamnations dans l’ordre inverse, avertir de la remise sous tension', source: 'procédure interne HSEE de consignation' },
];

/* ────────────────────────────────────────────────────────── validation */

export function normalizeFamily(v: unknown): MachineFamily {
  const s = String(v ?? '').trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
  return (MACHINE_FAMILIES as readonly string[]).includes(s) ? (s as MachineFamily) : 'autre';
}

export function normalizeStatus(v: unknown): MachineStatus {
  const s = String(v ?? '').trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
  return (MACHINE_STATUSES as readonly string[]).includes(s) ? (s as MachineStatus) : 'active';
}

export function normalizeCriticality(v: unknown): string {
  const s = String(v ?? '').trim().toLowerCase();
  return (MACHINE_CRITICALITY as readonly string[]).includes(s) ? s : 'normal';
}

export function normalizeDocKind(v: unknown): MachineDocKind {
  const s = String(v ?? '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  return (MACHINE_DOC_KINDS as readonly string[]).includes(s) ? (s as MachineDocKind) : 'other';
}

const YEAR_MIN = 1950;

/** Une année de première installation invraisemblable est une erreur de saisie, pas une donnée :
 *  elle fausse la périodicité des vérifications. Refusée à l’entrée, comme pour le reste. */
export function validateMachine(body: any): { error?: string; values: Record<string, unknown>; warnings: string[] } {
  const name = String(body.name ?? '').trim();
  if (!name) return { error: 'Le nom de la machine est obligatoire (champ « Nom de la machine »).', values: {}, warnings: [] };
  const yearRaw = body.year_installed;
  let year: number | null = null;
  if (yearRaw !== undefined && yearRaw !== null && yearRaw !== '') {
    year = Number(yearRaw);
    if (!Number.isInteger(year) || year < YEAR_MIN || year > new Date().getFullYear() + 1) {
      return { error: `Année de 1re installation invalide : indiquez une année entre ${YEAR_MIN} et ${new Date().getFullYear()}.`, values: {}, warnings: [] };
    }
  }
  const status = normalizeStatus(body.status);
  const family = normalizeFamily(body.family);
  const criticality = normalizeCriticality(body.criticality);
  const values: Record<string, unknown> = {
    name, family, status, criticality,
    ref: String(body.ref ?? '').trim().toUpperCase(),
    manufacturer: String(body.manufacturer ?? '').trim(),
    model: String(body.model ?? '').trim(),
    serial_number: String(body.serial_number ?? '').trim(),
    position: String(body.position ?? '').trim(),
    location_id: body.location_id ? Number(body.location_id) : null,
    // classement du parc (plante -> sous-site -> zone de process) : les identifiants sont contrôlés
    // à l'écriture contre `machine_areas`, pas normalisés ici — ce référentiel est une table, pas un
    // vocabulaire figé du module
    subsite_id: body.subsite_id === null || body.subsite_id === undefined || body.subsite_id === '' ? null : Number(body.subsite_id),
    zone_id: body.zone_id === null || body.zone_id === undefined || body.zone_id === '' ? null : Number(body.zone_id),
    notes: String(body.notes ?? '').trim(),
    // repères d'annexe 5 annotés sur la photo du poste : deux emplacements, en clair
    stop_button_at: String(body.stop_button_at ?? '').trim().slice(0, 160),
    start_button_at: String(body.start_button_at ?? '').trim().slice(0, 160),
    year_installed: year,
    // dossier enrichi : une ligne par valeur, bornée, et la borne est annoncée en avertissement
    // (la page A4 trace chaque valeur en un seul objet de texte — un texte à deux lignes en sortirait)
    ...Object.fromEntries(PLATE_FIELDS.map(f => {
      const { value } = oneLine(body[f.key], f.max);
      return [f.key, value];
    })),
    // provenance des cases du dossier : ce que la plateforme a retenu, pas ce que l'écran envoie
    // en clair — `sanitizeSources` ne garde que les clés connues et borne chaque citation
    field_sources: JSON.stringify(sanitizeSources(body.field_sources, body._by)),
    import_note: String(body.import_note ?? '').trim().slice(0, 300),
    last_check_at: String(body.last_check_at ?? '').trim(),
    next_check_at: String(body.next_check_at ?? '').trim(),
    safety_functions: JSON.stringify(Array.isArray(body.safety_functions) ? [...new Set(body.safety_functions.map((x: unknown) => String(x)))] : []),
    hazard_sources: JSON.stringify(Array.isArray(body.hazard_sources) ? [...new Set(body.hazard_sources.map((x: unknown) => String(x)))] : []),
  };
  const warnings: string[] = [];
  if (year === null && status !== 'retired') {
    warnings.push('année de 1re installation non renseignée : la périodicité des vérifications ne peut pas être calculée');
  }
  if (!values.location_id) warnings.push('emplacement exact non renseigné : rattachez la machine à une zone de la plante');
  if (!values.subsite_id) warnings.push('machine non classée : indiquez le sous-site (Hall 1, LTN2…) pour que le registre puisse grouper le parc plante par plante');
  if (!values.zone_id) warnings.push('machine non classée : indiquez la zone de process (Parc coupe, Montage…) — la fiche au poste affiche ce rattachement');
  if (!values.poste_description) {
    warnings.push('aucune description de poste : la ligne « Description de poste » de la fiche au poste restera à compléter (ou joignez une fiche de poste au dossier)');
  }
  for (const f of PLATE_FIELDS) {
    const raw = String(body[f.key] ?? '').replace(/[\r\n\t]+/g, ' ').trim();
    if (raw.length > f.max) {
      warnings.push(`${f.fr} raccourci à ${f.max} caractères pour tenir sur une ligne de la fiche imprimée — le texte intégral reste dans les remarques du dossier`);
    }
  }
  return { values, warnings };
}

/* ------------------------------------------------ dossier enrichi : plaque et poste */

/**
 * Les cases que le formulaire connaît maintenant, parce que la fiche au poste les imprime et que
 * personne ne les ressaisira dans l'éditeur : description du poste, produits manipulés, grandeurs de
 * la plaque, habilitations, consigne de purge.
 *
 * `max` n'est pas décoratif : une ligne imprimée est un seul tracé (`drawText`) et la page A4 ne
 * accepte qu'une ligne par valeur. Au-delà, la valeur est bornée et la borne est **dite** à
 * l'enregistrement — le texte intégral reste dans les remarques du dossier.
 */
export const PLATE_FIELDS: {
  key: string; fr: string; en: string; hint: string; max: number; groupe: "poste" | "plaque";
}[] = [
  {
    key: "poste_description", groupe: "poste", max: 400,
    fr: "Description de poste", en: "Workstation description",
    hint: "La ligne « Description de poste » de l’annexe 5 : ce que fait l’opérateur à ce poste, en une phrase.",
  },
  {
    key: "products_handled", groupe: "poste", max: 300,
    fr: "Produits chimiques manipulés au poste", en: "Chemical products handled",
    hint: "Noms ou références : la fiche au poste s’appuie sur les FDS de ces produits pour sa case « risque chimique ».",
  },
  {
    key: "required_quals", groupe: "poste", max: 240,
    fr: "Habilitations et qualifications requises", en: "Required authorizations",
    hint: "Ex. B1V/BC, habilitation électrique à jour, formation à la conduite d’un équipement de levage.",
  },
  {
    key: "purge_note", groupe: "poste", max: 300,
    fr: "Particularités de consignation et de purge", en: "Lockout and purge specifics",
    hint: "Ce que la seule condamnation des énergies ne suffit pas à sécuriser : accumulateur à purger, temps d’attente, contre-blocage mécanique.",
  },
  {
    key: "rated_voltage", groupe: "plaque", max: 120,
    fr: "Tension d’alimentation (plaque)", en: "Supply voltage (nameplate)",
    hint: "Recopié de la plaque, unité comprise : « 400 V · 3 ph · 50 Hz ».",
  },
  {
    key: "rated_pressure", groupe: "plaque", max: 120,
    fr: "Pression de service (plaque)", en: "Service pressure (nameplate)",
    hint: "Recopié de la plaque : « 180 bar ».",
  },
  {
    key: "rated_power", groupe: "plaque", max: 120,
    fr: "Puissance installée (plaque)", en: "Installed power (nameplate)",
    hint: "Recopié de la plaque : « 11 kW ».",
  },
  {
    key: "noise_level", groupe: "plaque", max: 120,
    fr: "Niveau sonore (type à vérifier)", en: "Sound level (type to verify)",
    hint: "Tel que déclaré par le fabricant : « 78 dB(A) ». Sans mesure, laisser vide.",
  },
  {
    key: "machine_mass", groupe: "plaque", max: 120,
    fr: "Masse de la machine", en: "Machine mass",
    hint: "Sert au levage et aux plans de maintenance : « 2 400 kg ».",
  },
];

/** Clés du dossier enrichi, dans l'ordre d'impression. */
export const PLATE_KEYS = PLATE_FIELDS.map(f => f.key);

/**
 * Une valeur d'une ligne : retours chariot pliés, espaces réduits, longueur bornée.
 * Renvoie la valeur nette et le drapeau `truncated` — la coupure doit être annoncée, jamais cachée.
 */
export function oneLine(raw: unknown, max: number): { value: string; truncated: boolean } {
  const t = String(raw ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!t) return { value: '', truncated: false };
  if (t.length <= max) return { value: t, truncated: false };
  return { value: t.slice(0, max - 1).trimEnd() + '…', truncated: true };
}

/**
 * D'où vient une valeur du dossier. La plateforme ne retient pas que la valeur, elle retient sa
 * source : une grandeur recopiée de la plaque, une donnée sortie du manuel (avec sa page), une
 * colonne du tableur d'inventaire, ou la main de l'agent. C'est ce qui permet de reprendre une
 * valeur douteuse sans rouvrir le dossier en entier, et c'est ce que la fiche au poste peut afficher.
 *
 * Forme stockée dans `machines.field_sources` :
 *   {"rated_pressure":{"from":"manuel","page":3,"line":"Pression de service : 180 bar","by":"H. Ben Ali","at":"2026-11-25"}}
 * Clé = une case du dossier. Toute autre clé est jetée : la provenance ne doit pas devenir un
 * fourre-tout que l'écran ne saurait plus afficher.
 */
export type FieldSourceFrom = "manuel" | "plaque" | "tableur" | "saisie";

export interface FieldSource { from: FieldSourceFrom; page?: number; line?: string; by?: string; at?: string }

const SOURCE_FROM: FieldSourceFrom[] = ["manuel", "plaque", "tableur", "saisie"];

/** Nettoyage de la provenance : clés connues uniquement, lignes bornées, nada si c'est du vent. */
export function sanitizeSources(raw: unknown, by?: string): Record<string, FieldSource> {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const out: Record<string, FieldSource> = {};
  for (const f of PLATE_FIELDS) {
    const v = src[f.key];
    if (!v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const from = SOURCE_FROM.includes(String(o.from) as FieldSourceFrom) ? (String(o.from) as FieldSourceFrom) : "saisie";
    const line = oneLine(o.line, 200).value;
    const page = Number.isFinite(Number(o.page)) && Number(o.page) > 0 ? Math.min(Math.round(Number(o.page)), 2000) : undefined;
    const at = /^\d{4}-\d{2}-\d{2}/.test(String(o.at ?? "")) ? String(o.at).slice(0, 10) : undefined;
    const who = oneLine(o.by ?? by, 80).value;
    out[f.key] = { from, ...(page ? { page } : {}), ...(line ? { line } : {}), ...(who ? { by: who } : {}), ...(at ? { at } : {}) };
  }
  return out;
}

/** Une provenance lisible sur l'écran et sur la fiche : « manuel · p. 3 », « tableur · ligne 42 ». */
export function sourceNote(src: FieldSource | undefined, lang: "fr" | "en" = "fr"): string {
  if (!src) return "";
  const where = lang === "en"
    ? { manuel: "from manual", plaque: "from nameplate", tableur: "from inventory sheet", saisie: "typed in" }
    : { manuel: "manuel", plaque: "plaque signalétique", tableur: "tableur d'inventaire", saisie: "saisie manuelle" };
  const bits = [where[src.from]];
  if (src.page) bits.push(lang === "en" ? `p. ${src.page}` : `p. ${src.page}`);
  if (src.by) bits.push(src.by);
  if (src.at) bits.push(src.at);
  return bits.join(" · ");
}

/** Libellé français d'une case du dossier (vide si la clé n'appartient pas au dossier enrichi). */
export function plateLabel(key: unknown, lang: 'fr' | 'en' = 'fr'): string {
  const f = PLATE_FIELDS.find(x => x.key === String(key));
  return f ? (lang === 'en' ? f.en : f.fr) : '';
}

/* ------------------------------------------------------------------ libellés */

/** Libellé français d'une famille, avec la note du dictionnaire si la famille est inconnue. */
export function familyLabel(key: unknown): string {
  return FAMILY_FR[String(key ?? '').trim()]?.label ?? 'Machine non classée';
}
export function familyNote(key: unknown): string {
  return FAMILY_FR[String(key ?? '').trim()]?.note ?? '';
}
export function statusLabel(key: unknown): string {
  return STATUS_FR[String(key ?? '')] ?? String(key ?? '');
}
export function criticalityLabel(key: unknown): string {
  return CRITICALITY_FR[String(key ?? '')] ?? String(key ?? '');
}
export function docKindLabel(key: unknown): string {
  return DOC_KIND_FR[String(key ?? '')]?.label ?? String(key ?? '');
}
/** Nom complet d'une famille de risque, à partir de sa clé (utilisé par la fiche et la checklist). */
export function riskLabel(key: unknown): string {
  return RISK_FAMILIES.find(r => r.key === String(key))?.fr ?? String(key ?? '');
}

export function machineTitle(m: { ref?: string; name?: string } | null | undefined): string {
  if (!m) return '—';
  return [m.ref, m.name].filter(Boolean).join(' — ');
}

/** Périmètre du poste : une machine rattachée à une zone utilise le nom de cette zone. */
export function locationLabel(loc: { code?: string; name?: string } | null | undefined, position?: string | null): string {
  if (!loc) return 'emplacement non précisé';
  const base = `${loc.code ? `${loc.code} · ` : ''}${loc.name ?? ''}`.replace(/\s·\s$/, '');
  return position ? `${base} (${position})` : base;
}
