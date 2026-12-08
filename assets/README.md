# Emplacement du logotype officiel

`assets/leoni-logo.png` (ou `.jpg`, `.jpeg`) — le logotype LEONI officiel de l'établissement, s'il est
fourni par la communication du site.

- **Présent** : la bande de tête de la fiche sécurité au poste (A4) l'imprime tel quel, hauteur 20 pt,
  largeur proportionnelle plafonnée à 76 pt.
- **Absent** : la plateforme trace sa propre marque (`src/lib/leoni-mark.ts`), la géométrie exacte du
  logo de l'application — donc l'écran et le papier montrent le même signe.
- Le fichier n'est **jamais** redécoupé, recomprimé ni colorimétriquement retouché : les octets partent
  tels quels dans le PDF. Un fichier de moins de 64 octets est ignoré (un fichier vide n'est pas une marque).
- Le logotype des documents *produits par la plateforme* (fiches, grilles) se limite à cet emplacement ;
  aucune image n'est lue depuis `data/uploads/` pour la signature, pour qu'un téléversement ne puisse
  pas changer l'émetteur d'un document de sécurité.
