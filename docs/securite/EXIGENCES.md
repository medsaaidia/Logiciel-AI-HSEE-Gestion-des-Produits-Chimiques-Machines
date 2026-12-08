# Exigences de sécurité logicielle — plateforme HSEE LEONI Tunisie

Document d'ingénierie, version 1.0. Périmètre : `src/lib/ai.ts`, les trois routes
`/api/ai/*`, le moteur d'alertes `src/lib/alerts.ts`, les écritures de stock
(`src/app/api/inventory/**`, `src/app/api/chemicals/[id]`), l'import Excel
(`src/lib/excel-import.ts`), la génération de la FDS simplifiée (`src/lib/fds-simple.ts`) et la
configuration de persistance (`src/lib/db.ts`), et les pièces jointes (`src/app/api/sds/**`).

## 1. Référentiel : ce qui est revendiqué, et ce qui ne l'est pas

**ISO 26262 ne s'applique pas à ce logiciel.** Sa partie 1 réserve son champ d'application aux
systèmes électriques/électroniques de véhicules routiers produits en série ; une application IT de
gestion de produits chimiques n'est ni un item, ni un élément de véhicule, et aucune ASIL ne peut
lui être attribuée. Écrire « conforme ISO 26262 » serait une affirmation fausse — c'est-à-dire,
dans un audit, un écart de plus.

**La méthode est en revanche transposable, et c'est ce document.** Ce qui est repris d'ISO 26262
parties 4 à 8 : une exigence numerotée et vérifiable, une analyse des modes de défaillance, une
preuve par essai pour chaque exigence, un comportement explicite en mode dégradé, un registre des
dérogations. Les référentiels réellement applicables à un outil de ce type sont plutôt :

| Référentiel | Ce qu'il apporte ici |
|---|---|
| ISO 45001 / LEONI HSEE | obligation de fond : le worker doit trouver la bonne information de sécurité |
| IEC 61508-1/-3, ISO 13849 | rigueur sur les données de sécurité, modes de défaillance, systématique de test |
| IEC 62304 (analogie) | processus logiciel : exigences → conception → vérification, maîtrise des modifications |
| ISO/IEC 27001 (analogie) | intégrité et confidentialité des enregistrements (journal, pistes d'audit, sortie de données) |
| UN GHS Rév. 8 / CLP / ISO 7010 | exactitude du contenu affiché (pictogrammes, mentions, EPI) |

Aucune certification n'est revendiquée. Chaque affirmation du tableau ci-dessous est vérifiable en
relançant la commande indiquée.

## 2. Exigences et preuves

| ID | Exigence | Réalisation | Preuve (commande) |
|---|---|---|---|
| SEC-01 | Une écriture de stock ne peut pas perdre de mise à jour : la ligne est relue **dans** l'unité de travail | `tx()` (`src/lib/db.ts`) autour des 3 chemins d'écriture ; lecture + contrôle de zone + écriture sans `await` intermédiaire | `npm run test:safety` §B — 8 retraits parallèles de 1 ⇒ solde exact, 8 mouvements, somme −8 |
| SEC-02 | La quantité d'un produit ne peut pas contredire ses lots : elle en est **dérivée** | `syncChemicalQuantity()` appelée par mouvement, saisie, création et suppression ; suppression du dernier lot ⇒ 0 ; `MAX(0, …)` supprimé (aucune pince silencieuse) | `npm run test:safety` §B/§E ; `npm run check:quantities` |
| SEC-03 | Un refus n'écrit rien : aucun état à moitié construit | écritures groupées dans la transaction ; contrôles avant la première écriture ; `logAudit` et `onWrite` volontairement **hors** de la transaction | `npm run test:safety` §C — retrait > stock ⇒ 409, solde inchangé, aucun mouvement |
| SEC-04 | Aucune sémantique devinée : un ajustement dit s'il vise une valeur finale ou un écart | un champ `mode` obligatoire pour `adjust` (`set` ou `delta`), 400 motivé sinon (remplace le commentaire d'ambiguïté qui traînait dans la route) | `npm run test:safety` §C — refus sans mode, `set` = valeur, `delta` signé, écart nul refusé |
| SEC-05 | Le droit d'écrire est jugé sur la ligne réellement modifiée | `assertZone` re-exécuté **à l'intérieur** de la transaction, sur la ligne relue (et non sur une copie lue avant un `await`) | `npm run test:safety` §E ; `npm run test:zones` (403 sur zone étrangère) |
| SEC-06 | Un enregistrement validé survit à une coupure d'alimentation ; un second rédacteur attend au lieu de faire échouer l'utilisateur | pragmas épinglés à l'ouverture : WAL, `synchronous = FULL`, `busy_timeout = 8000`, `foreign_keys = ON` ; dérogation possible par `HSEE_DB_SYNCHRONOUS=1` | `npm run test:safety` §A (lus via `getDb()`, donc par le même code que le serveur) |
| SEC-07 | Un contrôle de conformité ne doit pas être tautologique | l'import Excel ne copie plus la capacité déclarée dans la quantité courante (et ne touche plus au seuil des fiches existantes) : `quantity > capacity` et `quantity <= min_quantity` peuvent à nouveau être vrais | `npm run test:safety` §D — une sur-stock réel déclenche et **déclenche puis se calme** ; §E sur le code de l'import |
| SEC-08 | Une incohérence héritée est détectée et réparable, pas masquée | `scripts/check-quantities.ts` : écart fiche/lots, solde non justifié par le grand livre, mouvements dupliqués ; `--fix` aligne sous transaction | `npm run check:quantities` (code de sortie 1 tant qu'un écart subsiste) |
| SEC-09 | L'assistance IA ne peut pas inventer une valeur, et ne peut pas rester muette | `localAnswer()` ne cite que des valeurs lues en base ; `ask()` bascule sur le moteur local avec `degraded: true` et un message explicite en cas de dépassement de `HSEE_AI_TIMEOUT_MS` ou d'erreur du service | `npm run test:ai` §A4 — service injoignable ⇒ repli + avertissement |
| SEC-10 | Une donnée de la base ne devient jamais une instruction | `sanitizeForPrompt()` sur tout champ entrant dans le prompt (balises, URLs, injonctions neutralisées, longueur bornée) ; le message système déclare le dossier comme donnée non fiable | `npm run test:ai` §A2 ; §A3 (aucun HTML brut rendu) |
| SEC-11 | Une question ne peut pas élargir ce que l'appelant a le droit de voir | le dossier est reconstruit côté serveur par les mêmes `own.*` / `assertSite` que l'API, **avant** tout appel au moteur | `npm run test:ai` §B — zone hors périmètre ⇒ 403/404, zéro appel sortant |
| SEC-12 | L'assistance est en lecture seule et tracée | aucune écriture métier dans `/api/ai/*` ; un échange = une ligne `ai_query` (moteur, latence, egress, longueur de réponse) ; sortie Copilot par presse-papiers, `?q=` désactivé par défaut (Reprompt / SearchLeak) | `npm run test:ai` §A6 et §B |
| SEC-13 | Les numéros d'urgence affichés sont ceux du site, jamais une constante | lus dans `site_settings` à chaque rendu (FDS, fiche, PDF) ; les documents générés par `buildSdsPdf` reçoivent le `site` du produit — sans cela, la FDS d’une autre usine portait l’en-tête et les numéros de WTNSB ; `test:fds` échoue si un numéro apparaît en dur dans `src/` | `npm run test:fds` ; `npm run test:safety` §E |
| SEC-14 | Tout symbole de sécurité affiché est rattaché à sa source normative | chemins vectoriels régénérés depuis les SVG UNECE (GHS01–GHS09) et Wikimedia (ISO 7010) par `tools/ghs` et `tools/iso7010` ; phrases CLP/H-P issues des tableaux officiels (`check:clp`) | `npm run test:signs`, `npm run test:sds`, `npm run check:clp` |

| SEC-15 | Une commande documentée ne doit pas pouvoir détruire silencieusement les enregistrements | `scripts/seed-guard.ts` : `npm run seed` et `npm run seed:demo` suppriment `data/hsee.db*` **et** `data/uploads` puis réécrivent leurs propres lignes ; les deux scripts appellent le garde avant leur `wipe()`, refusent sur une base peuplée, énumèrent ce qui serait perdu (produits, mouvements, audit, fichiers de FDS) et exigent `-- --force`. Le texte qui présentait la commande comme un rafraîchissement « idempotent » a été corrigé aux deux endroits du README | `npm run test:safety` §F — exécuté sur une copie isolée : refus code 1 et base intacte, puis `--force` qui reconstruit |

| SEC-16 | Un document de sécurité est attaché à **un** produit, jamais à plusieurs | `scripts/fix-sds-files.ts` (et `scripts/seed-benchmark-demo.ts` corrigé) : le seed des plantes satellites réutilisait le `file_path` du document WTNSB, soit 96 lignes de `sds_documents` pour 34 fichiers — ouvrir le « document officiel » d'un fût WTNMH affichait la FDS d'un autre produit. Chaque produit reçoit désormais son propre PDF généré par `buildSdsPdf`, nommé `<plante>-<ref>-<id>-sds-en.pdf` | `npm run check:sds-files` (sortie 1 tant qu'un partage subsiste) ; `npm run test:safety` §G |
| SEC-17 | La référence d’un document joint ne désigne que le dossier des pièces jointes de l’application | `file_path` contenait le **chemin absolu** de la machine qui avait écrit la ligne : une base déplacée (dossier copié sur un autre poste, archive dézippée sous Windows) ne donnait plus que des `410 File missing on disk`, et les routes de téléchargement et de suppression lisaient ce chemin tel quel — un champ altéré aurait pu atteindre n’importe quel fichier du serveur. `uploadPath()` / `uploadFile()` dans `src/lib/db.ts` résolvent désormais le **nom du fichier** dans `data/uploads`, les seeds et `fix-sds-files.ts` n’écrivent plus que ce nom, et `npm run check:sds-files` refuse toute référence non portable | `npm run test:safety` §G (96/96 références portables, lecture confinée, téléchargement réel en HTTP 200) ; `npm run check:sds-files` |
| SEC-18 | Aucun script de contrôle n’échappe au vérificateur de types | `tsconfig.json` du projet **exclut** `scripts/` : `npm run …` pouvait donc porter un import oublié (le seed de démonstration référençait `DEFAULT_SITE` sans l’importer — `ReferenceError` au premier `npm run seed:demo`) ou un type cassé, sans que `tsc --noEmit` ne bronche. `tsconfig.scripts.json` + `npm run typecheck:scripts` couvrent l’ensemble des scripts du projet, et l’assertion est reprise en §E de `test:safety` | `npm run typecheck:scripts` ; `npm run test:safety` §E |
| SEC-19 | Un document généré doit dire d’où il vient et rester en lecture seule | le rapport Excel (`src/lib/report-xlsx.ts`) est scopé sur le compte qui le demande (`assertSite`/`effSite` refusent une autre usine, 403), ne lit aucune donnée non présente en base — une colonne sans source réelle est absente, pas remplie de zéros —, s’identifie en couverture (plante, horodatage, empreinte sha256 du classeur source, référentiel de chaque valeur) et porte la réserve « ne remplace pas la FDS du fournisseur » ; la route écrit une ligne d’audit nommant le fichier remis | `npm run test:report` (36 assertions) ; `npm run report:xlsx` (relecture tierce des compteurs) |

| SEC-20 | Une ligne de fiche de sécurité ne peut pas être inventée : elle cite le manuel ou une norme | `src/lib/machine-gen.ts` : un danger n’est retenu comme **prouvé** que s’il est attesté par une ligne recopiée du manuel (ligne + page stockées) ; un danger attendu pour la famille mais absent du manuel sort « à confirmer sur place », sans preuve ; chaque mesure porte son origine (`manuel` / `famille` / `ia`) ; tout le corpus (`src/lib/machines.ts`) est muni de sa source normative et de sa périodicité | `npm run test:machines` §A (136 lignes de prose contrôlées, 29 items réglementairement sourcés) et §B (19 citations retrouvées dans le manuel, couverture = dangers réellement décrits) |
| SEC-21 | Un document généré ne se valide pas lui-même | `machine_fiches.status = draft` à la génération ; `/review` réservé aux rôles d’encadrement (`MANAGE_ROLES`), refus motivé obligatoire, une fiche déjà tranchée ne se re-valide pas (400) ; regénérer crée `2.0` et laisse `1.0` au dossier avec sa décision | `npm run test:machines` §E (403 opérateur, 200 responsable HSEE, 400 re-validation, 2 fiches conservées — et 0 checklist écrite, la génération ne la produit plus : SEC-42) |
| SEC-22 | L’IA ne peut ni créer un danger ni se faire passer pour une source | l’appel ne reçoit qu’un extrait borné du manuel (dossier reconstruit côté serveur, même `own.*` que l’API) ; ses lignes n’entrent que dans `prevention[]` marquées « proposition IA — à valider », jamais dans `risks[]` ; ses phrases de refus sont filtrées ; le moteur est annoncé dans la fiche et l’avertissement « résultat non reproductible » est écrit ; une indisponibilité est **dite** (`ai: « aucune : génération sur les règles de la plateforme »`) | `npm run test:machines` §B (une mesure marquée, statut inchangé, refus filtré, réponse bornée à douze lignes) ; `npm run test:ai` |
| SEC-23 | Le manuel d’une machine ne se lit que dans sa plante | `own.machine/machineDoc/machineFiche/machineChecklist` (`src/lib/scope.ts`) : 404 si absent, 403 si plante étrangère ; la route de document re-vérifie `machine_id` ; le fichier est servi par `uploadFile()` (nom seul) ; `effSite` borne un compte planté même quand `?site=` demande une autre plante, et un code inconnu retombe sur le périmètre du compte | `npm run test:machines` §E (compte voisin créé pour l’essai : 403 en lecture, 403 à l’export PDF, 0 ligne dans son registre, compte supprimé) |
| SEC-24 | Un export dit la vérité sur ce qu’il contient | `src/lib/machine-export.ts` relit le payload déjà en base (aucune ligne réécrite), annonce ses compteurs depuis le classeur (`dataRows`) et non d’un recompte ailleurs ; le PDF réserve sa hauteur (`minY`), tronque les citations par `clip()` seule, renumérote ses pages à la fin ; chaque classeur porte la mention de non-certification | `npm run test:machines` §D (PDF reparsé : dernière étape de consignation retrouvée, lignes du classeur égales au payload, liste déroulante relue) ; `npm run machines:xlsx` (relecture tierce SheetJS) |
| SEC-25 | Le module ne laisse aucune donnée de test en base | la suite crée sa machine `ZZ-TEST`, la fait vivre (document, génération, quatre exports, décision) puis la supprime, et compare les quatre tables à leur état d’avant test ; le fichier retiré doit disparaître du disque, aucun document orphelin n’est toléré, la main courante doit avoir grossi | `npm run test:machines` §G (0/0/0/0 retrouvé, +20 lignes d’audit, aucun compte de test restant) |

| SEC-26 | La page affichée au poste est exactement la fiche validée, et elle dit ce qu'elle ne sait pas | `gabarit=poste` (`src/lib/machine-export.ts`) reprend le payload `machine_fiches.poste` **enregistré** avec la fiche — rien n'est recalculé à l'impression ; grille à une case par danger, les cases non concernées portant `RAS` ; numéros d'urgence pris dans `site_settings` de la plante, leur absence imprimée en manquement ; hauteur de chaque bloc mesurée avant tracé, un bloc qui déborde passe entier sur la page suivante (aucune ligne tronquée pour faire tenir une page) ; les trois lignes de tête viennent du dossier (constructeur + modèle, note de poste ou titre du document « fiche de poste » joint, plante · zone · position) et une borne de mise en page est annoncée en avertissement, jamais appliquée en silence | `npm run test:machines` §B (règles de grille) et §D bis (A4 unique rechargée, onze rubriques retrouvées dans le texte extrait, dangers et consignes imprimés en entier, numéros de la plante, gabarit inconnu refusé 400, gabarit retiré répondu 410 motivé) ; `npm run machines:demo` (photo réellement embarquée : un objet image sur la page, zéro pour la machine sans photo) |
| SEC-27 | Le parc est classé, et le classement ne s'invente pas | `machine_areas` (une table, pas une chaîne libre) porte deux niveaux : le **sous-site**, propre à la plante, et la **zone de process**, commune à toutes les plantes (`site_code = '*'` — jamais une plante imaginaire). Toute écriture de `machines.subsite_id` / `zone_id` passe par `checkAreaRef()` : l'identifiant existe, le niveau est le bon, le sous-site appartient à la plante de la machine, l'entrée est active — sinon 400. Le référentiel s'édite à l'écran (`/api/machine-areas`) : un compte plante crée et renomme ses sous-sites, les zones communes sont réservées aux rôles d'encadrement pays/admin. Une entrée occupée **ne se supprime pas** (409 avec le nombre de machines rattachées) : elle se désactive, et les machines déjà classées gardent leur rattachement. Une machine non classée est dite trois fois — filtre `non_classees`, colonne « non classée » au registre, avertissements à l'enregistrement — et le registre exporté compte les machines par sous-site avec leurs zones occupées (feuille 4). La ligne « Emplacement » de la page au poste se relit dans le registre **à l'impression** (`posteEmplacement()`, le même calcul qu'à la génération) : une machine qui change de hall n'affiche plus un emplacement périmé, et l'écart avec la fiche est annoncé en pied de ligne | `npm run test:machines` §C bis (17 assertions : référentiel seeded, création par la plante, doublon refusé à l'accent et à la casse près, zone refusée à un opérateur, id inventé / traversant / d'une autre plante refusés 400, filtre par sous-site et par zone, liste « non classées » qui se vide, désactivation qui fige la saisie sans déclasser le passé, 409 à la suppression occupée, renommage qui suit les machines) et §E/§D bis (colonnes de l'export, feuille « Par sous-site », ligne imprimée sur l'A4) ; `npm run machines:demo` (les deux machines de démonstration sont classées et le contrôle relit la base, pas l'objet mémoire) |
| SEC-28 | Les numéros d'urgence ont une seule source pour les deux familles de documents | `src/lib/site-settings.ts::emergencyFor(site)` est lu **à l'impression** par la FDS simplifiée (`fds-simple.ts::emergencyLines`) et par la fiche de sécurité au poste (`machine-gen.ts` → `poste.secours`) ; `src/lib/emergency.ts` tient les libellés (fr/en/ar) et l'ordre des situations ; aucune des deux pages n'a de copie des contacts, aucun numéro n'est écrit dans un gabarit. Editer une ligne de `site_settings` change donc les deux documents à la fois — c'est le comportement demandé, pas une coïncidence | `npm run test:fds` (la FDS, le détail produit et la liste lisent `site_settings`) ; `npm run test:machines` §D bis (les quatre numéros de la plante dans le texte extrait de l'A4, puis les mêmes quatre dans la FDS simplifiée réellement servie par `GET /api/chemicals/[id]/fds` : `4/4 en commun` ; et la même FDS en anglais — libellés traduits, `4/4` numéros inchangés) |
## 3. Analyse des modes de défaillance (fonctions à information de sécurité)

| Fonction | Mode de défaillance envisagé | Effet pour l'opérateur | Détection | Traitement |
|---|---|---|---|---|
| Saisie / retrait de stock | deux opérateurs en parallèle | quantité fausse ⇒ sur-stock ou rupture non signalés | test §B (8 requêtes simultanées) | transaction + relecture (SEC-01) |
| Fiche produit vs lots | total tenu à la main | chiffre affiché contredit l'écran Stock | `check:quantities`, test §B/§E | total dérivé (SEC-02) |
| Import Excel | capacité recopiée dans « quantité courante » | deux contrôles rendus muets, fausse impression de conformité | test §D (un dépassement réel doit alerter) | `quantity` soustraite à l'upsert (SEC-07) |
| Moteur IA distant | service mort ou lent | écran en erreur, ou réponse plausible non fondée | badge de moteur, `degraded` | repli local + avertissement (SEC-09) |
| Contexte de l'IA | texte de base contenant une injonction ou une URL | fuite, ou instruction exécutée par le modèle | test §A2 | assainissement + statut « donnée » (SEC-10) |
| Copilot deep link | `?q=` prérempli | invite exécutée dans la session de l'utilisateur | revue de conception | copie presse-papiers par défaut (SEC-12) |
| Script de contrôle | un `import` manquant dans un seed, non vu par `tsc` (scripts exclus du tsconfig) | le seed échoue à l’exécution, après la destruction de la base | `npm run typecheck:scripts` (§E) | `tsconfig.scripts.json` ajouté (SEC-18) |
| Coupure d'alimentation | WAL + `synchronous=NORMAL` | derniers mouvements perdus | relecture après redémarrage | `FULL` épinglé, dérogation explicite (SEC-06) |
| Commande d’exploitation | `npm run seed` exécuté pour « rafraîchir le classeur » | base de production effacée (stock, FDS téléversées, piste d'audit) | refus sur base peuplée, décompte de ce qui serait perdu | garde `scripts/seed-guard.ts` + README corrigé (SEC-15) |
| Document joint | un même PDF référencé par plusieurs produits | la FDS d'un autre produit est crue, avec d'autres dangers et un autre premier secours | `check:sds-files` : groupement par `file_path` avec `COUNT(DISTINCT chemical_id) > 1` | un fichier par produit, généré à la demande (SEC-16) |
| Document joint | `file_path` stocké en chemin absolu | plus aucun document ouvert après un changement de machine ou de disque ; et une référence altérée lirait un fichier hors du dossier des pièces jointes | `check:sds-files` : `path.isAbsolute` et séparateurs | résolution par le nom dans `data/uploads` (SEC-17) |
| Fiche générée depuis un manuel | un danger attendu mais non décrit présenté comme prouvé | protection absente au poste, ou EPI prescrit à tort | `coverage` et l’origine `famille` affichés, avertissement de manuel court | danger « à confirmer sur place », jamais une preuve inventée (SEC-20) |
| Page au poste imprimée | une case de danger tombée à l'impression pour faire tenir la page | l'opérateur lit une liste plus courte que la fiche validée, le danger absent n'est pas protégé | place mesurée avant tracé, et relecture du texte extrait de la page | le bloc déborde-t-il, il passe entier à la page suivante (SEC-26) |
| Page au poste imprimée | numéro d'urgence codé en dur dans le gabarit | le numéro d'un modèle ou d'une autre plante est composé, la victime est envoyée ailleurs | valeurs lues dans `site_settings` ; une absence s'affiche en rouge sur la page | numéros de la plante contrôlés dans le PDF rechargé (SEC-26) |
| Classement du parc | une machine rangée dans une chaîne libre, recopiée à la main | deux orthographes du même hall, plus aucun comptage par sous-site ni par zone | `checkAreaRef()` à l'écriture + unicité `(kind, site_code, lower(name))` en base | référentiel `machine_areas` édité à l'écran, 400 sur un rattachement impossible (SEC-27) |
| Classement du parc | suppression d'un hall encore occupé pour « faire le ménage » | les machines perdent leur emplacement, y compris dans les documents déjà imprimés | `machine_count > 0` ⇒ 409 | désactivation de l'entrée, le passé reste classé (SEC-27) |
| Numéros d'urgence | une seconde liste de contacts pour les machines | la FDS et la fiche au poste renvoient à deux numéros différents le jour où l'un change | une seule source `site_settings`, contrôle croisé sur les deux PDF relus | libellés centralisés dans `emergency.ts`, éditation unique (SEC-28) |
| Gabarit de l’A4 au poste | une page recomposée « à peu près » comme le modèle de l’établissement | l’opérateur n’a pas ses repères au mur, la fiche est décrochée parce qu’elle ne ressemble à rien de connu | les légendes de l’annexe 5 sont la source des libellés, l’état du modèle est une constante nommée, les repères de suivi viennent des colonnes de la fiche | §I de `npm run test:machines` : texte relu dans le PDF généré, bloc par bloc, dans les deux langues (SEC-30) |
| Langue du compte | une préférence stockée dans le navigateur, ou une traduction automatique du contenu d'une fiche | la langue change en changeant de poste ; une consigne de sécurité mal traduite part au mur | `users.lang` en base, `?lang=` ignoré hors des deux langues servies, libellés imprimés cherchés par leur texte français | §H de `npm run test:machines` : les mêmes pages dans les deux langues, les numéros identiques, aucune clé affichée (SEC-29) |
| Couverture d'écran de la traduction | traduire par dictionnaire de chaînes « au ressenti », ou laisser les écrans du parc en français sous EN | un opérateur anglophone lit une consigne à moitié traduite, et personne ne sait lequel des 200 libellés a été oublié | `SCREEN_EN` indexé par la chaîne française exacte (passage FR prouvé par construction), `tr()` sur tout le JSX des cinq écrans du parc, les valeurs des référentiels traduites elles aussi, §J vérifie table↔code dans les deux sens et relit la page rendue, langue basculée par l'API réelle | §J de `npm run test:machines` : 259 chaînes, zéro absence, zéro orphelin, aller-retour EN/FR sur `/machines`, `/machines/emplacements`, `/alerts`, `/machines/documents` (SEC-31) |
| Fiche générée depuis un manuel | un PDF scanné lu comme un document vide, fiche « propre » produite quand même | fausse impression d’avoir analysé le fabricant | `looksScanned()` ; génération refusée sans document analysable (409) | avertissement interdisant la validation + mention OCR (SEC-20) |
| Validation d’une fiche | le générateur se validerait lui-même | un brouillon affiché au poste comme une consigne | statut `draft` en base, écran qui l’affiche | décision humaine réservée aux rôles d’encadrement, tracée (SEC-21) |
| Export d’une fiche | un compteur d’en-tête calculé ailleurs que le fichier | le registre annoncé ne correspond plus à la réalité du parc | relecture tierce (SheetJS) du classeur écrit | compteurs repris du classeur, écart = sortie 1 (SEC-24) |
| Régime de preuve du document | la fiche générée crue comme une analyse de risques | le poste travaille sans évaluation réelle des risques | mention de non-certification sur la page au poste, son classeur et le README | dérogation assumée, analyse EN ISO 12100 maintenue à part (DEV-09) |

| Concurrence SQLite | erreur `SQLITE_BUSY` renvoyée à l'utilisateur | sauvegarde perçue comme un bug | test §A | `busy_timeout` 8 s (SEC-06) |
| FDS fournisseur périmée | EPI conseillé sur une base obsolète | protection inadaptée | alertes `sds_expired` + échéance citée dans le dossier IA | routage e-mail temps réel, rappel à 7 jours |

## 4. Registre des dérogations (ce qui n'est pas conforme, et pourquoi)

| ID | Dérogation | Impact | Position assumée |
|---|---|---|---|
| DEV-01 | 71 lots dont le solde n'est pas justifié par le grand livre (reprise du classeur et jeu de démonstration) | le historique ne remonte pas à la mise en stock initiale | accepté : insérer des mouvements « d'ouverture » serait fabriquer des preuves. `check:quantities` le signale sans le cacher |
| DEV-02 | `HSEE_DB_SYNCHRONOUS=1` autorise NORMAL (perte possible des derniers commits après coupure d'alimentation) | fenêtres de quelques secondes | accepté, opt-in explicite et documenté, jamais par défaut |
| DEV-03 | limitation de tentatives de connexion en mémoire de processus | un redémarrage remet les compteurs à zéro ; un déploiement multi-instances la rend inopérante | accepté tant qu'un seul serveur ; à reprendre si l'app passe en plusieurs instances |
| DEV-04 | aucune journalisation du contenu des réponses IA (seulement longueur et moteur) | reconstruction partielle de ce qui a été affirmé | voulu : la réponse peut contenir des données de la base, elle n'a pas à être dupliquée dans un journal |
| DEV-05 | le deep link Copilot prérempli reste disponible (`HSEE_AI_DEEPLINK_PREFILL=1`) | invite exécutée dans la session de l'utilisateur si un texte de base est malveillant | accepté en connaissance de cause, éteint par défaut, texte assaini au rendu |
| DEV-06 | aucune signature de code, aucun SBOM, aucune chaîne d'approvisionnement verrouillée par hachage | dépendances `npm` à audit manuel | à traiter avant exposition hors intranet |
| DEV-07 | pas d'authentification à second facteur, sessions de 7 jours | usurpation de session par vol de cookie | à traiter ; le périmètre par plante limite l'effet |
| DEV-08 | l'application n'est pas un moyen de protection contre les EPI, ni un substitut de la FDS fournisseur | un opérateur qui ne lirait que l'écran | rappelé dans l'interface et dans la réponse de l'assistant (« la source réglementaire reste la FDS du fournisseur ») |

## 5. Enregistrement de revue

Revue interne (agent Arena, mode agent) sur l'ensemble des chemins listés en tête de
document : 4 exigences nouvelles ou rectifiées (SEC-01 à SEC-04), 1 défaut de données corrigé
(SEC-07 : `quantity = capacity` à l'import, soit 66 fiches en dérive avec leurs lots, dont 4 en
sur-stock masqué et 2 en rupture masquée), 1 défaut de durabilité corrigé (SEC-06), 1 contrôle de
droit remonté dans la transaction (SEC-05) et 1 commande destructrice rendue explicite (SEC-15 :
`npm run seed` supprimait base et FDS téléversées en étant présentée comme un simple
rafraîchissement) et 62 documents joints dérivés un par produit (SEC-16), enfin 96 références de documents ramenées au nom de fichier et lecture confinée à `data/uploads` (SEC-17). Suites rejouées après correctifs : `test:safety` 62 (sections A à G),
`test:zones` 33, `test:scope` 28, `test:sds` 70, `test:fds` 11, `test:signs`, `check-ppe-ui.py`,
`test-report` 36, `test-country.py`, `test:ai` 57, `check:sds-files`, `check:quantities`, `typecheck:scripts` et `verify:zip` (contrôle de
l’archive livrée : contenu, base relue seule, une pièce jointe par produit, fraîcheur) — toutes vertes. Les suites de test ne laissent plus d’écritures
fictives derrière elles : `test:zones` rétablit la quantité de la ligne pilote qu’elle a entamée,
`test:scope` retire les lignes du journal que ses entités d’essai ont fait écrire, et `test:safety`
supprime ses propres écritures par motif (`note LIKE '%test-securite%'`) et non plus par valeur
exacte — dix-huit mouvements fictifs s’étaient accumulés ainsi dans le grand livre, sans que la
suite croie laisser de trace.

Ajout de dépendance enregistré (SEC-18 et revue) : `exceljs@4.4.0` pour produire un OOXML stylé côté
serveur (le rapport Excel). Verrouillé par `package-lock.json` avec hachages d’intégrité, utilisé
uniquement dans `src/lib/report-xlsx.ts`, aucun code distant, aucune lecture de fichier hors
`data/source` (empreinte sha256 du classeur client, citée en couverture). La route d’export reste en
lecture seule et tracée ; sa sortie est re-vérifiée ligne à ligne par `npm run test:report`.

Matrice machine : `docs/securite/tracabilite.csv` (exigence → fichier → commande → statut).

Ajout « page au poste » du module 1 (SEC-26) : la page A4 affichée devant la machine reprend le gabarit
de l'annexe sécurité de l'établissement — identification et photo en regard de la légende, consignes
générales et particulières en deux colonnes, **grille des dangers à une case par danger** comblée de
`RAS`, risque chimique, rangée d'EPI avec les pictogrammes ISO 7010 dessinés par la plateforme, secours
et incendie avec les **numéros de la plante**, mot de garde `#[Internal]`, et la mention de
non-substitution en pied de page. Deux choix de conception valent d'être écrits : la page se relit sur le
**payload enregistré** avec la fiche (ce qui est affiché au poste est ce qui a été validé, pas une
recomposition de la veille) ; et rien ne la remplit par invention — pas de photo devient un cadre tramé
qui le dit, plante sans numéro d'urgence devient un bandeau rouge, trente consignes deviennent douze
lignes plus l'annonce de la coupure dans les avertissements de la fiche. Suites rejouées après cet ajout :
`test:machines` (384 assertions, dont la section §C bis sur le classement du parc et §D sur le catalogue restreint), `test:report`, `test:safety`, `test:zones`, `test:scope`, `test:ai`,
`test:sds`, `test:fds`, `test:signs`, `check:quantities`, `check:sds-files`, `typecheck:scripts`,
`report:xlsx`, `machines:xlsx`, `machines:demo`, `verify:zip` — toutes vertes.
| Photo du poste reprise du manuel | laisser l'agent retéléverser une photo que le manuel contient déjà, ou remplir le cadre avec une capture de la page | l'image imprimée n'est plus l'image du fabricant : recadrée, recompressée, elle ne permet plus de reconnaître le garde-corps ou l'arête signalée | `src/lib/pdf-figure.ts` lit les XObjects d'image de LA page demandée, recopie le JPEG octet pour octet, rejette ce qu'il ne sait pas décoder ; `machines.photo_doc_id` fige le choix, `ON DELETE SET NULL` le fait retomber sur le dossier ; l'A4 n'imprime que PNG/JPEG, le reste est dit sur la page | §L de `npm run test:machines` : figure retrouvée à ses dimensions, pixels comparés ligne à ligne, page sans image = 409 avec la conduite à tenir, le choix explicite prime sur la pièce jointe la plus récente, l'A4 ne plaint pas d'une photo absente (SEC-32) |
| Pictogrammes de danger de la grille | dessiner des triangles « dans l'esprit » de l'ISO 7010, ou coller un pictogramme générique à tout | un signe de sécurité mal dessiné ou hors contexte est lu comme une consigne fausse, et rien dans le document ne le dit | corpus de 21 signes W généré depuis les SVG Commons (`tools/iso7010/gen-warn.py`), code, phrase FR/EN, licence et page source portés par signe ; bordure noire posée par le moteur de rendu à l'écran et au PDF ; `RISK_WARN_SIGNS` borne le choix, le code cité par le manuel prime, un risque sans signe reste sans signe | §K : artwork, chemins dans le carré 265, licence citée, table sans signe fantôme, listes vides assumées ; §L : le « W012 » cité par le manuel ressort dans `hazard_signs` de la fiche générée (SEC-32) |
| Corriger la page au poste avant impression | imprimer tel quel ce que le manuel ne dit pas, ou laisser un formulaire ouvert sur les numéros de secours et la classification | la page affichée devant l'opérateur porte une information fausse ou modifiée par la mauvaise personne | `editFichePoste` accepte exactement les rubriques imprimées de l'annexe, refuse un pictogramme hors corpus, complète de « RAS » comme le gabarit, trace `poste.edited {at, by, fields}` repris en pied de page ; une fiche tranchée est fermée ; PDF et classeur relisent le même instantané | §L : correction acceptée et relue sur l'A4 et dans le xlsx, repère laissé vide dit « à relever sur le poste », 400 sur signe inconnu, 400 quand la demande ne touche qu'un contact de secours ou la classification (et rien n'est écrit), 409 après validation (SEC-32) |
| Bascule Chimie / Machines au tableau de bord | rendre les deux familles côte à côte sans filtre, ou faire du bouton un nouvel onglet qui duplique les données | l'agent qui ne regarde que sa ligne perd les deux tiers de l'écran en bruit, et un second affichage des mêmes chiffres peut diverger du premier | `partie` local à l'écran (`all | chemicals | machines`), les deux bandeaux et leurs vues restent les composants uniques, seulement rendus l'un ou l'autre ; libellés repris des clés `dash.part_*` des bandeaux | §J relit `/dashboard` rendu, en FR et EN : les trois boutons, aucun mot français sous EN (SEC-32) |

## Garantie 13 · la FDS simplifiée se corrige, et le correctif se lit sur le papier

Six rubriques éditables par produit, une ligne par paragraphe, la rubrique vide rendant la phrase du
fournisseur. Les titres imprimés de ces six rubriques sont une table unique (`FDS_BANDS`, sept bandeaux
portés dont six rubriques) : la page les dessine, le classeur se découpe dessus, l'un ne peut donc pas
décaler l'autre. Le correctif est tracé : la page imprimée nomme les rubriques corrigées, leur auteur et la
date. La classification, les pictogrammes GHS et les numéros d'urgence ne sont pas éditables ici ; ils
restent dérivés de la fiche du produit et des réglages de la plante, et la feuille les relit à chaque
tirage. `?override=0` imprime la fiche non corrigée, pour que la comparaison reste possible au bureau.
Preuve : `npm run test:fds-override` (25 assertions hors ligne, dont le PDF réellement produit) et le
passage HTTP réel sur `/api/chemicals/<id>/fds-override`.

Le tirage anglais ne garde aucun libellé français de la plateforme : `Etat Physique / Couleur / Odeur`,
les sept titres de bandeaux et la ligne de crédit suivent `?lang=`, tandis que la phrase du fournisseur
reste écrite comme elle a été reçue — traduire un libellé n'est pas réécrire une FDS. Le contrôle relit la
page EN (aucun fragment français, six titres anglais présents), puis les deux classeurs : les six
rubriques portent **le même texte** dans les deux langues, ce qui prouve que seul le libellé a bougé.

## Garantie 14 · la page au poste ne montre que ce qui a été observé

La photo est celle du manuel (figure reprise, non ré-encodée) ou celle téléversée au poste ; elle est
légendée de sa source dans le cadre. Les deux repères que l'annexe annotate — arrêt d'urgence, mise en
marche — s'impriment « à relever sur le poste » tant que personne ne les a saisis. Un poste dont la fiche
est validée se refuse à toute correction (409).

## Garantie 15 · la finition ne touche ni au placement ni au sens

Le passage d'aspect porte sur les primitives partagées et une feuille de finition : élévation, rayons,
halo de focus clavier, chiffres tabulaires, animation amortie et `prefers-reduced-motion`. Les mesures de
page sont recontrôlées après coup : `npm run test:fds` confirme la mise en baseline (21,0 pt de réserve sur
841,89) et `npm run test:machines` reste à 384 assertions vertes.

## Garantie 16 · le document imprimé dit qui l'émet et où il en est

La bande de tête de la fiche sécurité au poste porte la marque LEONI, le service HSEE émetteur, la plante
lue au registre, le repère du gabarit (IT TN 3501 · Annexe 5) et l'état de validation du document
(« Brouillon — à valider » tant qu'il n'est pas validé, « Validée » datée ensuite). La bande ne grandit
pas — la page reste mesurée et le titre se réduit à la largeur disponible, contrôlé à l'impression. Le
logotype officiel, s'il est déposé dans `assets/`, est embarqué sans ré-encodage ; sinon la marque tracée
de l'application signe la page, à l'identique de l'écran. `data/uploads/` n'est jamais une source de
signature : téléverser un fichier ne peut pas changer l'émetteur d'un document de sécurité.
Preuve : §L4 bis de `npm run test:machines` (relecture du PDF produit en FR et en EN, découverte du
fichier déposé, repli sur le tracé).

## Garantie 17 · le catalogue des documents tient dans ce que le poste consomme

Un document de sécurité qui ne s'imprime pas ne protège personne, et un catalogue trop long finit par
faire imprimer le mauvais. Sur demande explicite, la plateforme ne génère plus que **trois pièces** :
la **fiche sécurité au poste** (page A4 de l'annexe 5, plus sa grille en classeur — deux formats, une
seule génération, un seul instantané relu à l'impression), la **FDS simplifiée** (page A4, plus son
classeur, et c'est désormais le seul document du produit chimique) et les **rapports d'inventaire**.

Le retrait a été fait dans le code, pas dans le menu : `buildFichePdf`, `buildFicheWorkbook`,
`buildChecklistPdf`, `buildChecklistWorkbook` et `buildChecklist` sont supprimés, avec l'onglet, les
boutons d'export et les huit clés de langue devenus orphelins ; `generatePair` n'écrit plus dans
`machine_checklists`. Trois règles ont tenu pendant l'opération :

- **les données restent** : `machine_checklists` (points de contrôle dans sa colonne `items` en JSON) et
  `safety_sheets` ne sont pas touchées — 5 lignes de fiches chimiques déjà rédigées s'y relisent encore —
  et les libellés historiques (`CHECKLIST_GROUPS`, `LEVEL_FR`, `SEVERITY_FR`) sont conservés pour que ces
  lignes restent lisibles dans leur langue d'origine ;
- **une route retirée répond 410 motivé**, avec le lien qui remplace — pas un 404 qui ferait croire à
  une panne, pas un bouton grisé qui ferait croire à un droit manquant ; un `?fmt=` inconnu reste un 400 ;
- **un format demandé est un format livré** : supprimer la fiche chimique n'a pas supprimé le classeur
  de la FDS, ajout pour l'occasion (`src/lib/fds-xlsx.ts`) — et il est **relu sur la page A4**, donc les
  deux formats ne peuvent pas se contredire.

Preuve : `npm run test:machines` §D (quatre formats relus, 410 sur les deux routes retirées, 400 sur un
`fmt` inventé, rubrique du classeur retrouvée telle quelle sur la page imprimée) — 384 PASS / 0 FAIL, et
`npm run machines:demo` (40 contrôles) dont l'assertion de pagination lit désormais la **règle** du
gabarit — une page, ou deux quand la grille est trop épaisse et le bloc part entier — et non plus un
nombre de pages imposé au fixture.

## Garantie 18 · un libellé d'écran qui ne se lit pas est une information perdue

La fiche produit sert les deux formats de la FDS simplifiée dans sa ligne d'en-tête, aux côtés de la
correction, de l'import du document fournisseur et des traductions. Neuf à dix boutons laissés libres
prennent leur largeur max-content : sans borne, c'est le **nom du produit** qui est tassé à quelques
pixelètres et qui part une lettre par ligne — l'agent ne reconnaît plus la référence qu'il a sous les
yeux. Le bloc d'actions est donc borné en largeur (`xl:max-w-[58%]`, il sature en plusieurs lignes) et le
titre prend le reste (`xl:flex-1 xl:basis-0`, `min-w-0`). Le contrôle lit le composant : borne, élasticité
et présence des deux liens dans le même bloc, et il échoue sur l'ancien marquage.
Preuve : `npm run test:fds` · section catalogue (« the product page header bounds its action row »).
