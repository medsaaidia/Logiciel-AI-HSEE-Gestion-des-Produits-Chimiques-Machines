# Plateforme HSEE — livraison à l’équipe IT

## 1. Contenu et confidentialité

Cette archive contient le code source, la base SQLite `data/hsee.db` et les pièces jointes `data/uploads/` de l’environnement de livraison. Elle ne contient ni `node_modules`, ni le build `.next`, ni `.env.local` : ils doivent être préparés sur le serveur cible. Le contenu comporte des données et des comptes ; transmettre et stocker l’archive par un canal interne sécurisé.

**Attention :** le contenu de l’archive est un instantané de l’environnement de livraison. Il ne représente pas nécessairement les dernières données saisies sur un autre poste ou sur le serveur cible. Ne pas le copier par-dessus la base en service sans décision explicite du propriétaire des données.

## 2. Sauvegarder et préserver l’installation existante

1. Identifier l’installation cible, le répertoire effectif de l’application et la base de référence à conserver.
2. Prévoir une fenêtre de maintenance, arrêter toutes les instances de l’application et les tâches qui écrivent en base. Sauvegarder intégralement le dossier `data/` et la configuration locale, hors de l’arborescence de déploiement ; vérifier que la sauvegarde et une procédure de restauration sont utilisables. La base est en mode SQLite WAL : ne jamais supprimer ou ignorer des fichiers `hsee.db-wal` et `hsee.db-shm` pendant qu’une instance tourne. À défaut d’arrêt complet, utiliser l’API de sauvegarde SQLite et une sauvegarde cohérente des fichiers joints.
3. Installer le code dans un nouveau dossier. Pour une mise à jour, **conserver la base cible et l’intégralité de son `data/uploads/`**, ainsi que la configuration cible ; ne pas les remplacer par les copies présentes dans l’archive. Tester une copie de cette base avec le nouveau code avant bascule. Le schéma comporte des migrations automatiques non destructives au démarrage ; conserver le backup pour un retour arrière.
4. Pour une nouvelle installation, faire valider par HSEE et IT le choix de la base à utiliser. L’archive contient des données existantes et des copies FDS de démonstration ; elle ne constitue pas une base vierge ni une preuve de conformité des données.

**Ne pas exécuter `npm run seed`, `npm run seed:demo`, `npm run seed:roles` ni les scripts de peuplement de démonstration sur les données de production.** Les scripts seed peuvent remplacer la base et les fichiers joints. Ne jamais utiliser `--force` sur une base à préserver.

## 3. Installation et démarrage

- Prévoir Node.js 20, 22 ou 24 avec npm, selon les standards de l’IT. La compilation et les tests de cette livraison ont été exécutés sous Node 20, dans un environnement Linux ; une validation sur le système et la version cibles reste nécessaire, notamment sous Windows.
- Extraire l’archive, préparer le dossier de données choisi, puis, depuis la racine `hsee-platform` :

```sh
npm ci
npm run build
npm start -- -p 3000
```

`npm ci` nécessite l’accès au registre npm ou à un miroir interne approuvé. Le processus doit être démarré depuis la racine de l’application : les chemins `data/` sont relatifs à ce répertoire. Configurer un service géré par l’IT, une URL interne HTTPS et, si nécessaire, un reverse proxy. Adapter port, pare-feu, stockage persistant, sauvegardes et supervision à l’environnement cible.

- Créer une configuration locale à partir de `.env.example` seulement si nécessaire, sans l’inclure dans l’archive ou les journaux. Les paramètres de messagerie, d’assistant IA et d’origines supplémentaires sont facultatifs et doivent être approuvés par l’IT. Configurer les secrets et le relais SMTP uniquement dans l’environnement cible ; vérifier les politiques de sortie de données avant d’activer un service IA externe.
- Contrôler l’accès HTTPS, l’authentification et les droits par site/rôle. Le fichier README et des scripts de démonstration décrivent des comptes/mots de passe initiaux connus : **avant toute ouverture aux utilisateurs, désactiver les comptes non nécessaires et modifier tous les mots de passe par défaut**, puis appliquer la politique d’identité de l’entreprise. Ne pas transmettre des secrets dans ce guide.

## 4. Recette avant mise en service

1. Vérifier, sur une copie de données, l’ouverture des écrans, les rôles et l’isolation par site, les fichiers joints et la conservation des données existantes.
2. Tester l’inventaire et l’export Luxshare par site ; contrôler le classeur dans la version cible d’Excel.
3. Vérifier une FDS PDF et Excel par rapport à la FDS fournisseur, puis une fiche machine PDF et Excel après association de produits. Tester la génération, la validation, les téléchargements et les pictogrammes, y compris le comportement quand la FDS manque.
4. Vérifier sauvegarde/restauration, journalisation, accès aux pièces jointes, redémarrage du service et configuration du proxy. Contrôler l’impression A4 dans les logiciels réellement utilisés.
5. Consulter `RAPPORT-CONTROLE.md` pour les essais effectués et leurs limites. La compilation et les suites hors ligne passent, mais certaines anciennes suites HTTP machines/parc et un test historique FDS présentent encore des échecs ou attentes divergentes décrits dans le rapport. Ne pas interpréter cette livraison comme une validation exhaustive ou une homologation de production.

Toute fiche FDS ou machine est une synthèse à confronter aux documents sources et à faire valider par le service HSEE avant affichage au poste. Le produit 2025-13, notamment, nécessite une FDS officielle fournisseur ; sa copie de démonstration n’est pas une source validée.

## 5. Retour arrière

Conserver l’ancien code, sa configuration et la sauvegarde cohérente de la base et des fichiers joints. En cas d’échec : arrêter la nouvelle instance, restaurer ensemble code compatible, base et `data/uploads/`, puis vérifier l’accès et les documents. La restauration rétablit les données à l’instant de la sauvegarde : organiser avec le métier la reprise éventuelle des écritures intervenues depuis.
