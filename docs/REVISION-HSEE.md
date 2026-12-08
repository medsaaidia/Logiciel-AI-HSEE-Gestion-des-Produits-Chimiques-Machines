# Révision HSEE — lecture métier et lecture code

**Objet.** Revue détaillée de la plateforme (affichage, visualisation, gestion des données, traduction,
accès), menée à double titre : le regard d'un responsable HSEE qui doit pouvoir produire une preuve le
jour d'un audit, et celui d'un développeur qui doit pouvoir maintenir l'application dans deux ans.

**Méthode.** Rien ici n'est déduit de la bonne facture du code : chaque constat vient d'une mesure sur
l'application **réelle** — base de 731 machines et 104 produits, serveur démarré, 23 écrans appelés un
par un au curl, 59 routes d'API relues une par une, plans d'exécution SQLite lus sur la base en service.
Ce qui a pu être corrigé l'a été dans la foulée, avec la preuve qui va avec (`npm run test:pages`,
nouvelle suite de 24 contrôles), et rien n'a été déclaré fait sans avoir été relu.

> Build de référence : `next start` sur `0.0.0.0:3000`, build du `18:43:44` (passe « détection à l'import »), base
> `data/hsee.db` — 731 machines · 104 produits · 96 FDS · 7 171 lignes de piste d’audit · 386 sessions
> dont 0 expirée · 169 messages en file d'envoi.
> Suites après la correction, lancées d'un seul geste par `npm run test:all` (exit 0) : `test:pages` 24 ·
> `test:machines` 385 · `test:parc` 137 · `test:sds` 70 · `check:detection` 78 · `test:zones`, `test:safety`, `test:report` (39),
> `test:ai`, `test:scope`, `test:fds` (19), `test:signs` (39 tracés, 0 échec) — **tous verts** ;
> `check:quantities` écart 0 ; `check:sds-files` rien à réparer ; les deux `tsc -p` sans erreur.

---

## 1. Ce que l'audit a trouvé, par gravité

| # | Constat | Axe | Gravité | État |
|---|---|---|---|---|
| 1 | **Deux écrans sur vingt-trois rendaient une erreur 500** pour tous les comptes : `/sds` et `/compliance`. La cause est un hook client (`useLang()`) appelé dans un composant serveur — ça compile, ça passe en `next dev`, ça meurt au premier rendu en production. | affichage | **bloquant** | **corrigé** + garde `test:pages` §A |
| 2 | **Un registre tronqué après la moindre écriture.** `/api/machines` rend 500 lignes par réponse ; l'écran du parc relisait `?limit=500` une seule fois. Sur un parc de 731 machines, après un import ou une suppression, 231 machines disparaissaient de l'écran — recherche et filtres compris, sans message. | données · affichage | **bloquant** | **corrigé** (`fetchPages`) + garde §A |
| 3 | **La piste d'audit était lisible jusqu'à 300 lignes sur 7 171.** `/api/audit` ne connaissait pas de décalage : l'écran paginait la fenêtre reçue, pas le journal. Un auditeur demandant « qui a modifié ce lot en mars » obtenait « aucun résultat ». | données | **bloquant** pour la preuve réglementaire | **corrigé** (`page` + `OFFSET` à la route, pagination serveur à l'écran) |
| 4 | **Aucun contrôle d'origine sur les écritures**, avec un cookie posé `SameSite=None; Secure` (nécessaire à l'iframe d'aperçu et au portail de l'établissement) : n'importe quelle page ouverte dans un autre onglet pouvait POSTER avec la session du poste. 43 routes d'écriture concernées. | accès | **majeur** | **corrigé** (garde dans `secured()`, point de passage des 59 routes) + 6 contrôles §C |
| 5 | **Des droits affichés à l'écran mais pas exigés par l'API.** « Renvoyer » / « Marquer envoyé » d'un message d'alerte sont masqués à un opérateur par le client… et l'API les acceptait de n'importe quelle session. Masquer n'est pas interdire. | accès | **majeur** | **corrigé** (`STOCK_EDIT_ROLES` sur `POST /api/alerts/mail/[id]`) + preuve §C |
| 6 | **La règle du mot de passe ne disait pas ce qu'elle vérifiait** : deux routes refusaient moins de 6 caractères en annonçant « au moins 8 ». | accès | moyen | **corrigé** (les deux routes exigent 8) |
| 7 | **Aucun écran de secours** : zéro `loading.tsx`, zéro `error.tsx`, zéro `not-found.tsx`. Une page lente ne le dit pas, une page qui lève rend du brut, une adresse mal tapée répond en anglais. C'est le manque n°1 pour expliquer la panne n°1 : sans filet, rien ne disait que deux écrans étaient morts — ils ont été découverts à cette revue, pas à l'usage. | affichage | moyen | **corrigé** (fichier posé sur le groupe `(app)` + `src/app/not-found.tsx`) |
| 8 | **Les listes de produits étaient plafonnées en silence.** `/api/chemicals` écrête `limit` à 200 ; l'écran produits demandait 200 et celui du stock demandait **300** — donc 200. À 260 produits (deux sites qui fusionnent), le catalogue et la liste déroulante du stock deviennent faux sans un mot. | données · affichage | moyen (latent) | **corrigé** (`fetchPages` aux deux endroits) |
| 9 | **Échéances de contrôlement : plein balayage.** Le filtre `next_check_at <= …` des alertes et du tableau de bord lisait les 731 lignes à chaque appel, sans index. | données | moyen | **corrigé** (index de migration, plan vérifié : `SCAN machines` → `SEARCH … USING COVERING INDEX`) |
| 10 | **Sessions expirées qui s'empilent** : 386 lignes pour un jeton de 7 jours ; le ménage ne se faisait qu'à la déconnexion. | accès · données | faible | **corrigé** (purge à la connexion ; `test:pages` §C vérifie 0 expirée) |
| 11 | **Tableaux injouables au clavier et mal annoncés aux lecteurs d'écran** : 136 en-têtes de colonnes, 2 `scope` ; un en-tête triable cliquable à la souris seule ; deux lignes cliquables sans tabindex ; dialogue sans nom accessible ni piège à tabulation ; notifications jamais annoncées (`aria-live` 0). | affichage (a11y) | moyen | **corrigé** (scope partout, bouton + `aria-sort`, lignes atteignables, `aria-labelledby` + focus piégé et rendu, région `aria-live`) |
| 12 | **Traduction : le chrome est bilingue, des libellés d'écrans étaient restés en anglais.** 29 chaînes écrites en clair dans le JSX (chimie, stock, FDS, audit, graphiques) ne passaient par `tr()` ; 57 autres dorment dans des attributs (`placeholder`, `title`, `description`). Le sélecteur FR/EN était pourtant là, et le dictionnaire aussi. | traduction | moyen | **partiellement corrigé** : 29 passés par `tr()` + paires ajoutées ; les 57 restants sont inventoriés en §5 |
| 13 | **Un titre d'onglet pour vingt-deux écrans.** Toute la navigation se faisait avec le même onglet ; trois écrans ouverts = trois onglets identiques, et un signet qui ne dit rien. | affichage | faible | **corrigé** (gabarit `… · HSEE` + 19 titres de page posés) |
| 14 | **Suppressions physiques, sans corbeille.** `DELETE FROM chemicals` emporte lots, mouvements, ingrédients et dérogations FDS par cascade ; `SET active = 0` n'apparaît **nulle part** dans le code. Une erreur de manip efface l'historique qui permettait de la prouver. | données | **majeur** | **non corrigé** — conception à trancher, plan en §4.1 |
| 15 | **Grandes écritures non journalisées à l'API.** `logAudit` est appelé dans 21 des 43 routes d'écriture et 18 fois dans les services ; l'import Excel de produits, l'analyse de FDS et l'import du parc n'écrivent qu'une ligne globale. On sait *qu'une campagne a eu lieu*, pas *quelle ligne a changé quoi*. | données | moyen | **non corrigé** — §4.2 |
| 16 | **Aucune contrainte de domaine en base.** 20 colonnes `NOT NULL` sur `machines`, **0 `CHECK`** : un `status` inventé par une écriture manuelle ou un import mal mappé passe, et le tri/les compteurs le propagent. | données | moyen | **non corrigé** — §4.3 |
| 17 | **Le premier rendu du parc pèse 3,36 Mo** (médiane des écrans : 37 Ko). Le serveur embarque les 731 lignes, puis le client les recargue si l'écran a changé d'état. | affichage · données | moyen | **non corrigé** — choix de conception, §4.4 |
| 18 | **Aucun linter, aucune CI, pas d'agrégat de tests.** `eslint` n'est pas installé (le build a `ignoreDuringBuilds: true` par-dessus), `next lint` répond en demandant comment configurer ESLint ; il n'existe pas de `npm test` unique, donc rien ne dit « tout est vert » d'un seul geste. | hygiène | moyen | **partiellement corrigé** (`test:all`, `test:all:offline`) — l'outillage CI reste à décider, §4.5 |
| 19 | **Deux scripts de retouche jetables traînaient dans `scripts/`** — et donc dans l'archive livrée, où on aurait pu les relancer par mégarde. | hygiène | faible | **corrigé** (supprimés ; `verify:zip` refuse désormais toute entrée `_patch`) |
| 20 | **Le pied de page annonce « Demo seed data » alors que le parc, lui, est réel** — 731 machines viennent de l'inventaire de la plante, et ce sont elles qui impriment les A4 au poste. Un auditeur qui lit « démonstration » rejette le document sourcé. | affichage · données | moyen (avant présentation) | **non corrigé** — §4.8, une demi-heure |
| 21 | **L'import d'une FDS ou d'un manuel laissait tomber ce que le document disait.** La couleur n'était jamais lue — le libellé français `Couleur` ne figurait pas dans la recherche d'`aspect`, et c'est cette seule ligne que la fiche imprimée découpe pour sa case couleur. Les énoncés H et P étaient manqués dès que le code n'était pas collé à sa lettre (`H 225`, `H-225`, `H225, 315, 336`, `H` seul dans sa cellule, colonnes recollées) ; les conseils de prudence n'avaient aucun repli sur tout le document et coupaient silencieusement à 24 ; deux cases du registre (`plage de stockage`, `code déchet`) n'étaient jamais remplies — **0 sur 104 produits**. | données · visualisation | **majeur** (la donnée de sécurité est dans le document, pas dans la base) | **corrigé** — §4.9, corpus de 78 assertions branché dans `test:all` |

---

## 2. Ce qui a été corrigé, et ce qui le prouve

### 2.1 Deux écrans morts, et le garde-fou qui manque

```
Error: Attempted to call useLang() from the server but useLang is on the client
    at .next/server/app/(app)/compliance/page.js:1:11669
```

Les deux pages servaient `useLang()` pour traduire une seule étiquette du bandeau d'assistance. Les
quatre autres écrans qui posent ce bandeau passaient la littérale française — la correction est donc de
s'aligner sur eux, pas de basculer la page en client (ce qui aurait envoyé tout l'écran dans le bundle).

`scripts/test-pages.ts` §A relit aujourd'hui **les 23 fichiers de page** : une page qui n'ouvre pas son
corps par `'use client'` n'a pas le droit d'appeler `useLang`, `useToast`, `useState`, `useEffect`,
`useRef`, `useMemo`, `usePathname` ou `useSearchParams`. Le contrôle est posé pour la classe de panne,
pas pour l'incident. Il vérifie aussi que chaque écran qui lit la base se déclare `force-dynamic` (20 sur
23 ; les trois autres ne lisent rien ou redirigent), pour qu'un build ne vienne pas figer un parc à
l'état d'une heure donnée.

### 2.2 Toutes les pages d'une liste, ou rien

Un nouveau helper, `fetchPages()` dans `src/lib/fetcher.ts`, relit une liste paginée jusqu'à la dernière
page, avec le plafond de la route comme pas de lecture. Il est utilisé par les quatre grands écrans de
liste — parc (731 lignes, deux allers-retours), produits, liste déroulante du stock, et la piste d'audit
par sa propre pagination serveur. La règle d'écriture est la suivante, et `test:pages` la contrôle :

> un écran qui appelle `/api/…?limit=NNN` une seule fois est une faute, sauf s'il passe par `fetchPages`.

Contrôlé en mutation : retirer `scope` ou le `fetchPages` d'un écran fait échouer la suite.

### 2.3 La piste d'audit se parcourt enfin

`GET /api/audit` accepte `page`, renvoie `page`/`limit`/`total`, et l'écran pagine sur le journal entier
(`total` affiché, plus « N sur cette page »). Le filtre qui ramène à la page 1 existait déjà pour les
sélecteurs ; il a été ajouté à la recherche, où il manquait — on restait page 4 d'un résultat filtré.

### 2.4 Une écriture vient de l'application

Le garde est dans `secured()`, donc sur les 59 routes : méthode non sûre + en-tête `Origin` présent +
nom d'hôte différent du nôtre = **403**. Trois renoncements assumés, écrits dans le code pour ne pas être
« optimisés » plus tard :

* une requête **sans** `Origin` passe — `curl`, la tâche planifiée Windows, les intégrations au jeton ;
* le **port** est ignoré, le nom d'hôte fait foi — un TLS monté en amont ou un passeur d'atelier sinon
  l'application se fermerait à elle-même ; une origine d'un autre nom, même sur le même poste, reste
  refusée ;
* `HSEE_ALLOWED_ORIGINS` (documenté dans `.env.example`) nomme les alias admis par le portail de
  l'établissement, et `HSEE_APP_URL` — déjà requis pour les liens des courriels d'alerte — est admise
  comme origine par la même règle. Mesuré sur une seconde instance lancée avec ces deux variables :
  origine déclarée **200**, `HSEE_APP_URL` **200**, hôte appelé **200**, origine non déclarée **403**.
  Une exception donc **se déclare, elle n'est pas déduite** — un montage derrière un passeur muet qui
  réécrit l'hôte doit la nommer, sinon l'écriture est refusée (c'est le comportement voulu).

`test:pages` §C prouve les six comportements d'origine sur le serveur réel, plus trois qui ne se déduisent
pas de la lecture du code :
`GET` reste ouvert à une autre origine (les liens d'export, les `.eml`), et `POST` avec un id inexistant
renvoie **403 à un opérateur / 404 à l'encadrement** — la seule façon de montrer que c'est le rôle qui a
parlé avant la base.

### 2.5 Les écrans de secours

* `src/app/(app)/loading.tsx` — squelette de table, posé sur le groupe : les vingt-deux écrans de
  travail le partagent. Utile ici pour une raison mesurée : `/machines` met environ 0,5 s à rendre son premier octet (0,493 s mesuré au dernier
  redémarrage, 0,57 s serveur froid), les autres de 15 à 115 ms.
* `src/app/(app)/error.tsx` — client, propose **Réessayer**, affiche le message et le `digest` (ce que
  l'administrateur retrouve dans les journaux), et renvoie au tableau de bord. Il n'emprunte pas la
  route du fournisseur de langue : `useLang()` a une valeur de repli, donc un écran cassé reste traduit.
* `src/app/(app)/not-found.tsx` **et** `src/app/not-found.tsx` — le second n'est pas un doublon : une
  adresse qui n'appartient à aucun segment du groupe ne peut pas être rattrapée par le fichier du groupe,
  et Next rendait son « 404: This page could not be found. » Mesuré sur `/xyz-inexistant` et sur
  l'ancienne orthographe `/chemical/1`.

### 2.6 Le tableau se lit sans souris

* 136 en-têtes, **tous** avec `scope` — dont un passage à `scope="row"` pour l'en-tête de ligne de la
  grille de compatibilité, qui n'est pas une colonne.
* L'en-tête triable des produits est devenu un `<button>` avec `aria-sort` (l'icône pivote enfin selon
  le sens, au lieu de rester figée) ; les deux lignes cliquables (conformité, tableau de bord) prennent
  `tabIndex` + Entrée/Espace.
* `Modal` : `aria-labelledby` branché sur son titre, focus posé dans le panneau à l'ouverture (ou sur son
  premier champ), Tab retenu à l'intérieur, focus rendu à l'appelant à la fermeture.
* Notifications : région `role="status" aria-live="polite"`.
* `test:pages` §A2 contrôle les deux premières familles dans tout `src/`, pour qu'elles ne se
  dégradent pas.

### 2.7 Ce que la plateforme imprime sur chaque onglet

Gabarit `%s · HSEE`, titres posés sur 19 écrans. Trois pages volontairement sans titre à elles :
la racine (redirige), la connexion et la grille de compatibilité (composants clients, `metadata` interdit
par Next). Un onglet n'est pas un libellé d'écran : il n'est pas passé par `tr()`, et ne le sera qu'avec
`generateMetadata` si l'onglet doit suivre la langue du compte (§4.6).

---

## 3. Ce qui va bien (et qu'il faut ne pas casser)

Une revue qui ne dit que le mauvais sert le mauvais. Ces points sont vérifiés, et méritent d'être traités
comme des invariants :

* **Le cloisonnement par site est tenu.** `assertSite`/`effSite` sont appliqués, et la passe d'essai de
  l'import du parc a été écrite pour ne jamais pouvoir toucher une machine réelle — un `LIKE` sur une
  note d'import avait suffi à en détruire quatre.
* **Une donnée de sécurité cite sa source.** Une fiche au poste enregistre le passage du manuel dont elle
  sort ; l'import du parc enregistre fichier, feuille, ligne. C'est ce qui rend un document opposable.
* **L'écriture est durable par construction** : `synchronous = FULL` par défaut, `busy_timeout`,
  `foreign_keys = ON` (vérifié en pragma), WAL. Un poste qui redémarre ne perd pas un lot validé.
* **La langue du compte vit en base**, pas dans le navigateur : le premier octet du document porte déjà
  `<html lang>`, et un document imprimé suit la langue de l'écran qui l'a déclenché.
* **Une pièce jointe absente est signalée, pas masquée.** `check:sds-files` tient l'invariant *un seul
  document par produit, et son fichier existe* — mesuré : 96 documents pour 96 produits qui en ont un,
  0 orphelin, 0 doublon. Les 8 autres produits sont couverts par l'écran FDS, pas par un faux positif.
* **Les suites sont denses et lisibles** : 385 + 137 + 70 assertions, avec le français comme langue de
  l'assertion — un agent d'atelier peut lire ce qui est vérifié. C'est rare, et c'est à protéger.

---

## 4. Reste à faire, par ordre d'intérêt métier

Chaque point est chiffré et situé ; aucun n'est une opinion non mesurée.

### 4.1 Ne plus détruire un historique — *le plus important des trois non corrigés*

**État mesuré.** 12 tables subissent un `DELETE FROM` physique ; `SET active = 0` n'apparaît **0 fois**.
`DELETE FROM chemicals` (après `assertSite`) cascade sur `inventories`, `movements`, `ingredients`,
`fds_overrides`, et met `NULL` sur `sds_documents`. Un produit rayé par erreur emporte les quantités qui
prouvaient qu'il était confiné hier.

**Proposition, en deux temps, sans casser l'existant :**
1. `users`, `chemicals`, `machines`, `locations`, `machine_areas` : ajouter `archived_at TEXT` +
   `archived_by INTEGER`, rendre la suppression *écrite* (`UPDATE … SET archived_at = datetime('now')`)
   et ajouter `AND archived_at IS NULL` aux lectures. Le `DELETE` physique reste atteignable par un
   admin, avec confirmation typée, et devient l'exception journalisée.
2. Écran « corbeille » par liste (filtre existant à réutiliser), avec restauration — une restauration
   sans les lots et mouvements est une fiche vidée : la reprise doit être **déclarative** (le produit
   revient, les mouvements aussi, sinon on dit qu'ils sont perdus).

**Effort.** Une migration par table + un point d'écriture par route de suppression + une section de
recette. Une à deux journées, et un choix de la direction sur le délai de purge (légitime : 5 ans).

### 4.2 Journaliser les écritures de masse, pas seulement la campagne

**État mesuré.** `logAudit` inline dans 21 routes sur 43 ; 18 appels dans `src/lib` dont 10 dans
`machines-db.ts`. `machine-attachments.ts`, `fds-override.ts`, `sds-parse.ts` : 0. L'import du parc
n'écrit qu'une ligne pour 731 machines.

**Proposition.** Pour les importateurs, une ligne d'audit **par objet réellement modifié**, avec l'identifiant
de campagne (`import « Inventaire SB.xlsx » · 2026-11-28 09:12`), écrite en lot dans la même
transaction — 731 lignes d'audit pour 731 machines est un coût dérisoire (la table en porte déjà 7 171)
et c'est ce qu'un auditeur demande : *qui a mis quoi sur cette machine*.

**Garde-fou à poser en même temps :** un contrôle qui refuse une route d'écriture dont le corps ne
comporte ni `logAudit` ni appel à un service qui en écrit — la distribution actuelle (22 routes sans
exigence de rôle) montre que ce sont les angles morts de relecture, pas les méchants, qui créent les
trous.

### 4.3 Dire en base ce qui est interdit à l'écran

**État mesuré.** `machines` : `ref` UNIQUE, 20 `NOT NULL`, **0 `CHECK`**. Les énumérations (famille, état,
criticité, statut de fiche) ne tiennent que côté TypeScript.

**Proposition.** Ajouter les `CHECK` sur les colonnes d'énumération à la création de table (les bases
existantes gardent leur contenu : la contrainte s'applique aux écritures suivantes), plus un contrôle de
cohérence daté — `next_check_at` non nul si `status='active'` — énoncé comme règle, pas comme donnée.
Avant cela, un `check:constraints` qui **liste** les lignes déjà hors domaine (aujourd'hui : 731 machines
sans famille autre que `autre`, ce qui est licite ; rien de cassé, mais on doit le savoir).

### 4.4 Le poids du premier rendu du parc

**État mesuré.** 3,35 Mo de HTML pour `/machines` — trois passes : 3 353 933 · 3 354 834 · 3 355 618 octets — la
  taille variant avec l'état de la base — contre 37 Ko de médiane sur les vingt-deux autres ; les quatre autres
grosses pages (produits, stock, audit, FDS) tiennent entre 32 et 53 Ko. L'écran reçoit les 731 lignes du
serveur, puis les recharge s'il a changé d'état.

**Trois options, par ordre de préférence :**
1. **Servir la page courante** (50 lignes) avec les compteurs agrégés, et laisser `fetchPages` remplir en
   arrière-plan quand l'utilisateur ouvre les groupes. Coût : le groupement par sous-site doit être
   calculé côté serveur ; bénéfice : division par ~30 du premier octet sur un poste d'atelier en Wi-Fi.
2. **Garder l'embarquement, couper le doublon** : ne pas recharger quand `initial` est frais (le test
   `dirty` le fait déjà à juste titre — le rechargement ne se déclenche qu'après une écriture ; c'est donc
   surtout la taille qu'on paie).
3. **Rien**, en l'écrivant : 3,4 Mo sur un LAN d'usine est une gêne, pas une panne.

La recette `test:pages` imprime les deux nombres à chaque exécution pour que cette taille ne dérive pas
en silence — elle est mesurée, pas codée en dur, donc personne n'est tenté de faire « passer » le test.

### 4.5 Outillage : lint, CI, agrégat

Fait : `npm run test:all` (onze suites) et `npm run test:all:offline` (trois suites + `typecheck:scripts`)
— un seul geste pour « tout est vert », ce qui manquait.

Reste, à décider hors code :
* **ESLint** n'est pas installé. Le poser (`eslint` + `eslint-config-next`, règle `react-hooks/*`,
  `jsx-a11y/*`) ferait tomber la panne n°1 à la compilation, et les 4 lignes `eslint-disable` du projet
  deviendraient des commentaires justifiés. Contrepartie : `ignoreDuringBuilds: true` devrait être retiré,
  donc un premier passage de mise à niveau du code sur les règles — une journée, à caler avant une
  livraison, pas pendant.
* **Une CI** (GitHub Actions ou un crochet de dépôt local) qui lance `test:all:offline` à chaque
  pousse : les suites en ligne ont besoin d'un serveur, la moitié hors ligne se suffit d'elle-même et
  couvre déjà langue, écrans, plans de documents et formats.

### 4.6 Traduction : finir la passe, puis l'arabe à énoncer

* **Finir le français/anglais** : après la passe de cette revue, il reste **16 chaînes anglaises** que le
  cliquet retient, réparties en huit fichiers — détail produit (5), FDS (3), sites (2), connexion (2),
  conformité, stock, utilisateurs, téléversement de FDS (1 chacun). L'inventaire complet, fichier par
  fichier, est imprimé à chaque exécution de `npm run test:pages` (§A3) et le plafond est inscrit dans le
  test : une chaîne ajoutée le fait rougir, une chaîne traduite autorise à le descendre. Une première
  grille, plus large (n'importe quelle prose anglaise dans un attribut ou un libellé), en signalait une
  centaine — dont beaucoup de texte d'aide en anglais assumé. La mécanique à reproduire est celle des 29
  libellés passés cette fois-ci : `tr("français")` + paire dans `SCREEN_EN`, §J refusant une clé orpheline
  dans les deux sens. Estimation pour les 16 : deux heures, zéro risque de régression, aucune logique
  touchée. Le formulaire de connexion (`src/app/login/page.tsx`, composant client) mérite son propre
  passage : c'est le premier écran vu par un nouveau compte.
* **L'arabe** est un choix à écrire, pas à deviner : `src/lib/i18n.ts` porte le texte réglementaire CLP en
  français, anglais **et arabe** ; l'interface (`UI_LANGS`) ne connaît que `fr|en`, et les deux documents
  générés par le module machines — l'A4 au poste (`machine-export.ts`) et la FDS simplifiée
  (`fds-simple.ts`) — ne portent aucune chaîne arabe ni gestion RTL. Autrement dit : *le texte légal est
  trilingue, la plateforme est bilingue, l'affiche au poste est bilingue*. Si l'établissement veut
  l'arabe sur l'affiche, la ligne à bouger est le gabarit imprimable (un écran RTL de bout en bout est un
  projet, l'A4 arabe est une maquette).
* **Les titres d'onglet** (`metadata`) ne suivent pas la langue du compte : `generateMetadata` par page le
  permet, mais c'est un export asynchrone sur 19 fichiers pour un bénéfice faible — à faire si l'écran
  d'accueil devient un portail multi-sites.

### 4.7 Divers, mesuré, non bloquant

| Constat | Preuve | Position |
|---|---|---|
| Le jeton de session peut transiter par `?sid=<64 hex>` et un cookie `Partitioned` est alors posé ; le 307 de reprise lit le `Referer`. | `src/middleware.ts` | conçu pour l'iframe ; à documenter comme **solution de repli** dans la procédure d'exploitation (un lien collé dans un courriel porte le jeton). Un jeton de session ne devrait jamais être partagé — c'est le compte de celui qui le reçoit. |
| `GET /api/alerts/run` se protège par `x-hsee-token` comparé à `HSEE_ALERT_TOKEN`. | `src/app/api/alerts/run/route.ts` | correct pour une tâche planifiée ; vérifier que la variable est non vide à l'install (un `check:` le ferait). |
| Pas de table `sites` : les codes de plante sont du texte libre sur `users.site_code`. | `PRAGMA table_info`, 14 `locations`, aucune table `sites` | tant qu'il y a 7 plantes tenues à la main, c'est un choix ; le jour où un site se renomme, la donnée se fractionne. À mettre au cahier, pas en urgence. |
| `fiches` = 0, `machine_documents` = 0 sur un parc de 731 machines importées. | lecture de base | le parc est importé **à l'état brut** : aucun manuel, donc aucune fiche au poste possible. C'est la vraie ligne de travail du site, pas un défaut du logiciel — et le tableau de bord le dit déjà (`731 sans manuel`). |
| 8 produits sur 104 n'ont pas de FDS jointe. | `SELECT` : 96 produits avec document, 0 orphelin, 0 doublon | à demander au site (le classeur chimique fourni en couvre 96) ; la plateforme ne doit pas inventer le document manquant — l'écran `/sds` l'affiche, `check:sds-files` veille sur l'autre moitié. |
| Quota d'appels à l'assistant IA. | `secured([])` sur `/api/ai/chat`, `ai_query` journalisé | lecture seule et cloisonnée par `scope.ts` : le risque est le coût, pas la fuite. Un compteur par compte et par heure suffit si le fournisseur est payant. |

---

### 4.8 Ce que l'écran dit de lui-même

**État mesuré.** Le pied de page de tous les écrans porte, en français et en anglais, la mention
« *GHS/CLP · OSHA 29 CFR 1910.1200 · LR99-11 (Tunisie) · **Demo seed data*** ». Elle est aujourd'hui
moitié fausse : les 104 produits chimiques viennent bien du jeu de démonstration (`npm run seed`), mais
les 731 machines du registre viennent de l'inventaire réel de la plante, importé le 2026-11-26 — et
c'est précisément ce parc qui sert à imprimer les A4 au poste.

**Pourquoi ce n'est pas cosmétique.** Un auditeur qui lit « données de démonstration » sur l'interface
conclut que les documents qu'elle produit le sont aussi ; c'est le moyen le plus court de faire rejeter
une fiche au poste pourtant bien sourcée. Inversement, laisser croire que le chimique est réel serait
pire.

**Proposition.** Deux mentions distinctes, dans l'ordre de ce que la base contient :
`Données chimiques : jeu de démonstration · Parc machines : inventaire WTNSB importé le 2026-11-26
(731 machines, 0 manuel joint)`. Le chiffre se lit en base, pas en dur — la clé `footer.note` de
`src/lib/ui-lang.ts` est l'unique endroit à toucher, plus sa paire anglaise.

**Effort.** Une demi-heure, y compris la relecture des deux langues. À faire avant la prochaine
présentation à la direction, pas après.

### 4.9 Détection à l'import : la couleur, les énoncés H/P, le rangement et le déchet

**Symptôme rapporté par le service HSEE.** « La couleur n'est jamais détectée pour les produits
chimiques », et « les mentions de danger et de prudence sont mal détectées parce que le code n'est
parfois pas reconnu ». Les deux se lisent dans le code, et les deux étaient vrais.

**Ce que le détecteur savait faire avant.** Un code était cherché comme `\bH[234]\d{2}\b` ou
`\bP\d{3}\b`, groupes `+` de quatre au plus. Les conseils de prudence n'étaient lus que dans les
rubriques 2/7/8 **alignées**, sans repli sur le document (les énoncés H, eux, en avaient un), puis
tranchés à 24 sans un mot. La ligne d'aspect était cherchée sous
`appearance|physical form|aspect|zustandsform|colou?r|aspekt|aspetto|uiterlijk|wygląd` — **le mot
français `couleur` n'y était pas**.

**Pourquoi la couleur était perdue deux fois.** `chemicals` n'a pas de colonne couleur, et ce n'est pas
un oubli : la fiche imprimée déduit sa case « Couleur » de la seule ligne `appearance`, en ôtant les mots
d'état (`fds-simple.ts`, `COLOUR_FR`). Une FDS qui écrit « Couleur : brun à noir » ne pouvait donc pas
être lue ; et même lue, la projection française retombait à « — » dès que le mot ne figurait pas parmi les
soixante-deux couleurs du dictionnaire de projection (`COLOUR_FR`, 62 clés à ce jour). La correction garde
la décision de conception (une seule ligne `appearance`,
que le formulaire annonce par son exemple `Clear colourless liquid`) et répare les deux moitiés : lecture
sous le libellé `Couleur`/`Farbe`/`Kleur`/`اللون`, recollée **avant** l'état dans `appearance`
(« brun à noir, liquide »), et dictionnaires de projection qui laissent passer le français déjà écrit.

**Ce qui est lu maintenant.** `collectCodes` reconnaît la lettre espacée, le tiret, le point, le libellé
« Code H225 », la liste où la lettre n'est écrite qu'une fois (`H225, 315, 336`), la cellule de tableau
réduite à sa lettre (`H` puis `225` à la ligne suivante), les colonnes recollées
(`ClassificationH225H315`) et les groupes `P301+P310+P330`. Deux garde-fous tiennent la tolérance : la
**classe de centaines du CLP** — le premier chiffre doit être 2 à 4 pour H, 1 à 5 pour P, ce qui suffit à
écarter les instructions d'emballage ADR `P002`/`P012` de la rubrique 14, dont le premier chiffre est 0 —
et, pour un code collé à un
mot, un **contexte de classification** sur la ligne. Un nombre seul n'est jamais un code. Les conseils de
prudence ont leur repli tout-document, la coupe à 24 est **annoncée** en note, et `codesFromPhrases`
récupère les énoncés que le fournisseur écrit sans code en retrouvant le libellé officiel du dictionnaire
CLP (index inverse, vingt signes minimum) — un libellé officiel est une preuve, pas une déduction, et la
note dit lequel.

**Les valeurs de nature à ne pas être crues.** `Odeur : Aucune` et `Aspect : Néant` étaient stockés comme
des mesures ; `Seuil d'odeur : non déterminé` pouvait devenir l'odeur du produit ; un libellé suivi d'une
case vide (`Aspect / Couleur :`) attirait la ligne d'en dessous. Désormais un libellé ne vaut que s'il
annonce une valeur (deux-points, majuscule collée, ou cellule du dessous), une valeur qui n'est qu'un
autre libellé est refusée, un renvoi (« See product label », « Refer to GHS classification ») n'est pas
une mesure, et une odeur absente devient « Inodore »/« Odourless » — qui s'imprime — plutôt que « Aucune ».
La mention d'avertissement lue sur le document prime sur celle que les codes impliquent, en français
(« Attention » → Warning), en allemand, en espagnol, en italien, en néerlandais, en polonais et en arabe.

**Deux cases qui n'existaient pas pour l'import.** Le registre a `temp_min`, `temp_max` et `waste_code` ;
la fiche de poste et le rapport Excel les impriment ; le parseur ne les produisait jamais, et la base
mesurait **0/104** sur les deux. Ils sont maintenant lus : plage de conservation en rubrique 7 ou 9
(« 10–30 °C », « entre 10 °C et 30 °C », « 10 °C to 30 °C », bornes seules « max 30 °C » /
« store below 86 °F », « protéger du gel » → 0 °C), Fahrenheit converti en Celsius **et annoncé**, plage
incohérente refusée avec son avertissement ; code déchet EWC à six chiffres avec son astérisque, cherché
sous son libellé en rubrique 13.

**Côté machines, la plaque n'était lue que ponctuée.** `readNameplate` ne reconnaissait qu'un libellé en
début de ligne suivi de `:` ou `-` — soit la notice, pas la plaque. Une plaque gravée (`TYPE F4-400`,
`Ue 400 V~ 3 ph 50 Hz`, `Pe 11 kW`, `LpA 78 dB(A)`, `m 2 400 kg`), un tableau à deux colonnes (libellé
seul, valeur à la ligne suivante) ou un libellé rappelé en milieu de ligne (« Table 3 — Rated power:
5.5 kW ») ne donnaient rien. Trois lectures se succèdent maintenant, de la plus sûre à la plus
tolérante, et la tolérante n'est ouverte qu'aux champs dont la valeur porte une **unité** (tension,
puissance, pression, bruit, masse, année) ou une **forme** (modèle, n° de série, constructeur) :
« La pression de service doit être contrôlée tous les six mois » ne propose toujours aucune valeur, et
c'est contrôlé. Les libellés gagnent les variantes de plaque (`N° usine`, `Werknummer`, `Gesamtleistung`,
`Leergewicht`, `Schalldruckpegel` — l'alternative allemande était inutilisable, son `| Schalldruckpegel`
portait une espace), et chaque proposition garde sa preuve : page, ligne citée, et pour la cellule du
dessous les deux lignes recopiées ensemble.

**Deux fuites de colonne vues à la relecture des 96 copies.** En vérifiant ligne à ligne ce que la
plage « 10 / 30 °C » allait chercher, deux défauts sont apparus, du même genre que ceux qu'on
corrigeait : la ligne du document est en réalité `Safe handling: … Storage conditions: … Incompatible
materials: …` — trois libellés sur une seule ligne — et `draft.storage_notes` recopiait le bloc tout
entier, faisant entrer les consignes de manipulation dans la case « rangement » du registre. Depuis, la
note retient le segment annoncé par son libellé de rangement et s'arrête au libellé suivant.
Même cause pour le point d'éclair : sur `Flash point / boiling point: Refer to product-specific
information`, la capture démarrait au libellé voisin et le détecteur annonçait fièrement « Point d'éclair
lu dans la FDS : / boiling point: Refer to product-specif ». Une valeur qui commence par un autre libellé
de propriété (liste `PHYS_STOP_LABELS`, où `boiling` / `bullition` ont rejoint `flash point`) n'est pas
une mesure : rien n'est porté, rien n'est annoncé. Et la plage 10–30 °C, elle, est bien réelle — les 96
copies portent littéralement « Store in original tightly-closed container, in the assigned chemical store,
at 10–30 °C unless specified otherwise », ce qui explique une valeur identique d'un fichier à l'autre.
Un piège de fabrique au passage : écrire `\s` dans une *chaîne* (et non dans un littéral `/…/`) ne
figure rien du tout — la chaîne garde un simple `s`, et le filtre construit s'est retrouvé à chercher un
`s` suivi d'un deux-points. Dans un `new RegExp(...)` alimenté par un gabarit de chaînes, chaque
antislash doit donc être doublé ; c'est la suite de contrôle qui a rattrapé la garde muette.

**La mesure, pas l'avis.** `scripts/check-detection.ts` (`npm run check:detection`, branché dans
`test:all`) aligne **onze FDS et cinq manuels**, un piège différent chacun, exige du parseur ce que le
document dit — y compris ce qu'il doit refuser, jusqu'au contenu de la case de rangement — et
ajoute une garde structurelle : toute clé produite
par le brouillon d'import doit avoir sa colonne dans `chemicals`, sinon la donnée est perdue à
l'enregistrement sans un mot. **Avant la correction : 21 réussites, 20 échecs. Après : 78/78.**

**Et ce que le parc stocké contient vraiment.** Sur les 96 FDS de `data/uploads`, le même detecteur rend
désormais H 57/96 (inchangé — c'est le plafond du document), **plage de stockage 96/96** (0 avant),
aspect 0, couleur 0, odeur 0, P 0. Lecture des fichiers : **39 des 96 copies portent une ligne
« Hazard statements: » vide**, **aucune** ne porte de ligne de conseils de prudence ni de ligne
« Couleur », et celles qui décrivent l'aspect écrivent `Appearance/odour: See product label and platform
record.` Ce sont les copies de travail générées depuis le classeur d'inventaire, et le document le dit
lui-même : « reference copy generated from the WTNSB workbook (upload the official supplier SDS to
replace) ». Pour ces 96-là, aucun parseur ne peut restituer ce qui n'y est pas : la FDS du fournisseur
doit être téléversée (rubrique 3 de la revue — un document par produit, `check:sds-files`). Le gain porte
donc sur les imports à venir ; le corpus de 78 assertions empêche qu'il se perde.


---

## 5. Comment relire ce travail

```bash
cd hsee-platform && npm install --no-audit --no-fund   # node_modules n'est pas dans l'archive
bash scripts/dev-restart.sh --build                    # le serveur testé est celui de la revue
npm run test:all                                       # onze suites, dont test:pages (24 contrôles)
npm run test:all:offline                               # sans serveur : langue, écrans, scripts
```

Deux pièges de relecture, écrits parce qu'ils font perdre une heure : le serveur doit rester vivant
**au-delà** de la commande qui l'a lancé (`bash scripts/dev-restart.sh` dans un shell court tue le
`next start` avec lui — les suites en ligne répondent alors `000`/0 octet, ce qui ne ressemble à rien de
parlant) ; et `login` renvoie 429 après six échecs, donc une relecture qui tape dans un mot de passe
erroné se ferme toute seule pendant le créneau d'attente.

`test:pages` est la suite neuve de cette revue ; sa moitié hors ligne (`test:pages:offline`) se suffit
d'un dépôt sans serveur, sa moitié en ligne demande l'application démarrée. Les lignes `info` qu'elle
imprime (poids du premier rendu par écran) sont des mesures, pas des assertions : elles ne peuvent pas
« passer » artificiellement.

*Document écrit le 2026-11-28, révisé après les corrections de la même passe. Les chiffres de taille, de
comptage et de plan d'exécution ont été obtenus sur l'installation de revue décrite en tête.*
