import { NextRequest } from 'next/server';
import { secured } from '@/lib/api';

/*
 * La checklist de contrôle ne se génère plus : le catalogue des documents du poste tient en trois
 * pièces — la fiche sécurité au poste (A4 et sa grille), la FDS simplifiée (page et classeur) et les
 * rapports d'inventaire. Le point de contrôle se lit à l'écran, sur la fiche de la machine.
 *
 * 410 et non 404 : la table `machine_checklists` reste en base, les lignes passées ne sont pas effacées,
 * et un lien marqué dans une procédure doit tomber sur une réponse qui dit pourquoi.
 */
export const GET = secured([], async (_req: NextRequest) => Response.json({
  status: 410,
  error: "La checklist de contrôle n'est plus générée en document. Les points de contrôle se consultent "
    + "sur la fiche de la machine, et la page A4 du poste reste le document affiché.",
  replaced_by: "/api/machines/[id]/fiches/[ficheId]/export?gabarit=poste",
}, { status: 410 }));
