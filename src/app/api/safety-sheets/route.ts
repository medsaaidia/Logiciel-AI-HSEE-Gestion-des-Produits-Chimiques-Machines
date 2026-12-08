import { NextRequest } from 'next/server';
import { secured } from '@/lib/api';

/*
 * Le document n'est plus généré.
 *
 * La fiche de sécurité chimique affichable a été retirée du catalogue des documents : le poste ne reçoit
 * qu'une fiche au poste (côté machine) et une FDS simplifiée (côté produit), en PDF et en classeur. Une
 * réponse 410, pas un 404 muet — un signet, une macro ou une procédure écrite qui appellent encore cette
 * route doit savoir que le document a été retiré et par quoi il est remplacé.
 *
 * Les lignes déjà en base (`safety_sheets`) ne sont pas supprimées : l'historique reste consultable, il
 * ne se régénère plus.
 */
const GONE = {
  status: 410,
  error:
    "La fiche de sécurité chimique affichable n'est plus générée. Le document affiché au poste est la " +
    "FDS simplifiée — PDF (page A4) ou classeur (relecture texte) — sur /api/chemicals/<id>/fds ?fmt=pdf|xlsx.",
  replaced_by: "/api/chemicals/[id]/fds",
};

export const GET = secured([], async (_req: NextRequest) => Response.json(GONE, { status: 410 }));
export const POST = secured([], async (_req: NextRequest) => Response.json(GONE, { status: 410 }));
