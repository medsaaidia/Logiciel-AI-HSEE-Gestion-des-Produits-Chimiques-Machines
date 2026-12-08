# Contrôle de la plateforme — registre machines, FDS et inventaire

## Vérification du produit 2025-13

Le document `2025-13-sds-en.pdf` porte les mentions « reference copy generated from the WTNSB workbook » et « generated for demonstration purposes ». Il ne constitue pas une FDS fournisseur. Les instructions génériques et les EPI qu’il contient ne doivent pas être présentés comme des données fabricant ; la FDS officielle doit être demandée et importée. La fiche affiche maintenant explicitement cette limite, les EPI manquants et l’interdiction d’affichage avant validation. Les quelques mentions issues du registre restent identifiées comme non confirmées. Aucun ajout de source officielle n’a été fait à la base réelle.

L’extraction a été étendue aux rubriques anglaises clairement identifiées. Les extraits sont conservés en anglais, sans traduction inventée, et une validation/traduction humaine est demandée. Une requête inutile du moteur PDF qui pouvait provoquer la perte de la mise en page du texte sous Node 20 a été retirée. Tests isolés : PDF de démonstration, alerte navigateur, synchronisation sans écrasement des données, import d’une FDS anglaise de test et contrôles PDF/Excel ; 70 contrôles d’analyse FDS et tests de parité réussis.

## Correctifs FDS et export Luxshare

L’export Luxshare ne développe plus trois validations du modèle sur plus d’un million de lignes chacune : elles sont limitées aux lignes nécessaires plus 100, avec un minimum de 1 100 lignes. Le délai côté navigateur est porté à trois minutes et les erreurs HTTP sont affichées au lieu d’être téléchargées comme des classeurs. La présentation de la FDS simplifiée reprend les bandeaux bleus, le titre encadré et les pictogrammes à gauche de l’exemple ; la source, les conditions de protection, les corrections revalidées et les avertissements restent présents. PDF et Excel viennent du même classeur : des différences de police ou de dimensions restent possibles.

Tests : export complet par navigateur, fichier relu (neuf feuilles), isolation par site, liste de validation, réponse au-delà de 15 secondes, affichage d’une erreur HTTP, FDS PDF/Excel et PDF machine sans LibreOffice. L’essai réel sur ce serveur de test a pris environ 1,5 seconde ; les performances peuvent varier sur un poste Windows.

Les plages de validation du modèle ne vont plus jusqu’à la dernière ligne d’Excel : au-delà du nombre exporté plus 100 lignes, ou de la ligne 1 100 si cette dernière est supérieure, les validations doivent être recopiées ou rétablies dans Excel. Certaines extensions avancées du modèle ne sont pas conservées par ExcelJS.

## Modification demandée

Le bloc « Vue opérationnelle » et la file des vérifications ont été retirés du registre machines. Les données ne sont pas supprimées. Le tableau de bord reste disponible. Les filtres de vérification et de fiches restent dans le registre. Les cartes du tableau de bord « Fiches à valider » et « Vérifications à faire » ouvrent maintenant les filtres correspondant à leurs compteurs ; le site est transmis en vue site. Une date de vérification absente ou invalide est considérée comme non planifiée.

## Contrôles réussis

- Compilation TypeScript et Next.js ; suite hors ligne ; 70 contrôles d'analyse FDS et 25 contrôles de corrections FDS.
- En navigateur, sur une copie de base : absence du bloc entouré, présence du registre et du tableau de bord, recherche, filtres et site, ouverture du formulaire, export CSV de la sélection, export Excel limité au site et navigation depuis une carte du tableau de bord.
- Sur la copie : accès aux écrans, contrôles de sécurité et d'accès, rapport, analyse machine, classification, qualité des photos, synchronisation FDS, exports FDS et machine PDF/XLSX et export Luxshare par site. La copie permet de tester les écritures sans modifier la base de production.
- Le PDF de fiche machine est de nouveau annoncé comme une page dans l'en-tête HTTP.

## Points non validés et limites

- La suite HTTP complète des machines ne passe pas intégralement : 352 contrôles réussis, 33 échoués. Plusieurs attendent l'ancien gabarit de fiche au poste, sa légende et certains détails. Les contrôles signalent aussi des consignes ou dangers absents de la page synthétique ; il faut les examiner, pas présumer que tous sont sans conséquence. Le test d'import parc compte 134 réussites et 3 échecs autour de détails et de libellés de la fiche imprimée et du classeur. Ces échecs ne sont pas causés par le retrait du panneau, mais ils empêchent de déclarer que toutes les fonctionnalités sont validées.
- Le contrôle historique `test:fds` échoue sur une condition de taille minimale du PDF de l'ancien générateur. Les nouveaux tests de parité Excel/PDF et l'export HTTP réussissent, mais une taille de fichier ne prouve pas la fidélité du contenu. La route FDS `lang=en` garde actuellement des libellés français ; ne pas considérer cette sortie comme une version anglaise validée.
- L'extraction de certains PDF émet des avertissements avec Node.js 20 ; une extraction peut être partielle. Les fiches FDS et machines sont des synthèses : vérifier la fiche entière, les dangers et consignes contre la source et faire valider par HSEE avant affichage ou utilisation. Ne pas supposer qu'une mention absente signifie absence de risque.
- Vérifications réalisées dans l'environnement de test, pas sur le poste Windows de l'utilisateur. Toutes les combinaisons de rôles et de données réelles ne peuvent pas être garanties par ces tests.

## Présentation FDS selon le PDF fourni

Le gabarit FDS PDF et Excel reprend le cadre bleu A4, les bandeaux bleus, le titre produit encadré, les rubriques dans l'ordre du modèle, les pictogrammes à gauche et les textes en police serif avec repères verts. Les deux formats sont produits à partir du même classeur ; le moteur PDF prend en charge Times et les styles de texte enrichi. La hauteur des rubriques s'adapte aux textes et les extraits limités renvoient à la FDS complète.

Contrôles : compilation, suites hors ligne et SDS, parité PDF/Excel et export machine ; tests HTTP sur base isolée pour PETAMO et pour une source anglaise synthétique, ainsi que pour une fiche de démonstration ; comparaison visuelle du PDF et de l'impression du classeur par LibreOffice, chacun sur une page A4. Les retours à la ligne et métriques de police peuvent varier selon Excel, LibreOffice et les polices installées. Les textes restent des extraits à vérifier avec la FDS fournisseur et à valider par HSEE ; aucun pictogramme conditionnel ne devient une obligation automatique. Les limites des suites machines et de l'extraction déjà décrites restent applicables.

## Lien produits chimiques / machine

Association explicite par machine et produit du même site (six maximum pour l'A4) ; les stocks de la zone ne sont pas assimilés à une utilisation. La génération conserve une photographie des produits associés et de leurs pictogrammes GHS issus d'une FDS fournisseur synchronisée, courante et non considérée comme copie de démonstration. Les pictogrammes absents ou non fiables restent à vérifier. Les anciens documents sont archivés ; une variation des liens ou de la source marque la fiche périmée et bloque la validation d'un brouillon jusqu'à régénération. Les exports PDF et Excel utilisent le même classeur ; les pictogrammes accompagnent chaque produit.

Contrôles : suites hors ligne, TypeScript, fiches machine et parité ; test HTTP sur base isolée, avec génération depuis un manuel synthétique, rattachement, droits par rôle et site, FDS de démonstration, source PETAMO, conservation de l'historique, marquage périmé, blocage de validation, et exports PDF/Excel ; essai navigateur de recherche, sélection et enregistrement. Le test six produits / neuf pictogrammes par produit vérifie un PDF d'une page et les images embarquées. Ces tests ne remplacent pas la validation HSEE sur le terrain.

## Accès à la fiche au poste et téléchargement

Le dossier machine affiche en haut une zone permanente « Fiche sécurité au poste », avec génération à partir d'un document analysable et boutons de téléchargement PDF/Excel. Les boutons sont explicitement désactivés tant qu'aucune fiche n'a été générée ; si aucun manuel ou document analysable n'est disponible, l'écran indique de le joindre. Les versions existantes et leur historique sont conservés. Le lien PDF demande un téléchargement (`Content-Disposition: attachment`) ; l'URL PDF sans `download=1` reste lisible dans le navigateur.

Contrôles : suites hors ligne et compilation ; essai navigateur sur une copie isolée de la base, état sans document puis ajout d'un manuel synthétique, génération directement depuis le dossier, téléchargements réels PDF une page et Excel deux onglets, rechargement, et reprise des tests produits associés. Les essais n'ont pas supprimé de fiche ou document de la base réelle.
