import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/*
 * Le document n'existe plus (2026-11-25) : le catalogue des pièces générées tient en trois documents —
 * la fiche sécurité au poste du parc machines (A4 et sa grille), la FDS simplifiée du produit (page A4 et
 * classeur) et les rapports d'inventaire. La fiche de sécurité chimique affichable est retirée : deux
 * papiers au poste pour un même produit, c'est deux versions de la même consigne, et l'opérateur ne doit
 * pas avoir à deviner laquelle suivre.
 *
 * Trois choses restent en place, volontairement :
 *   · cette redirection — un favori, un lien de procédure ou un mail ancien ne tombe pas sur un 404 ;
 *   · la table `safety_sheets` — ce qui a été généré avant se relit, rien de nouveau ne s'y écrit ;
 *   · `/api/safety-sheets` — qui répond 410 avec le motif et le document qui remplace l'ancien.
 */
export default function SheetsIndexPage() {
  redirect('/machines/fiches');
}
