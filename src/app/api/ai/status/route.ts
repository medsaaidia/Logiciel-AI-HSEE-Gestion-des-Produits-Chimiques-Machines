import { ok, secured } from '@/lib/api';
import { aiStatus, type AiContextKind } from '@/lib/ai';

const SUGGESTIONS: Record<AiContextKind, string[]> = {
  general: ['Que peut faire cet assistant ?', 'Qui doit saisir le comptage de stock du mois ?', 'Comment les alertes sont-elles envoyées par e-mail ?'],
  chemical: ['Ce produit est-il conforme à sa zone de stockage ?', 'Quels EPI prévoir et pourquoi ?', 'La FDS est-elle à jour et que faire sinon ?', 'Que faire en cas de déversement ?'],
  inventory: ['Quels lots sont sous le seuil d’alerte ?', 'Quels lots expirent en premier ?', 'Qui doit corriger les quantités ?'],
  location: ['Cette zone est-elle conforme ?', 'Qui est responsable de cette zone ?', 'Le comptage du mois est-il fait ?', 'La capacité maximale est-elle respectée ?'],
  alerts: ['Quelles alertes sont critiques et pourquoi ?', 'Qui reçoit les e-mails ?', 'Pourquoi une alerte ne repart-elle pas aujourd’hui ?'],
  dashboard: ['Où sont les plus gros risques de la plante ?', 'Quelles plantes sont le moins conformes ?'],
  compliance: ['Quelles zones échouent le plus de contrôles ?', 'Que faire en priorité cette semaine ?'],
  sds: ['Quelles FDS approchent de l’échéance ?', 'Que contient la fiche simplifiée ?'],
};

export const GET = secured([], async (_req, { user }) => {
  const status = aiStatus();
  return ok({
    ...status,
    // the operator sees which engine answers, and that nothing is written anywhere
    hints: status.active === 'local'
      ? 'Aucun service IA configuré : les réponses sont calculées localement sur les données de la plateforme. Renseignez HSEE_AZURE_OPENAI_ENDPOINT, HSEE_COPILOT_STUDIO_DIRECT_LINE_SECRET ou HSEE_AI_URL pour une rédaction externalisée.'
      : status.egress
        ? 'Le dossier de contexte (y compris les noms des responsables) est transmis au service configuré pour la seule rédaction de la réponse.'
        : 'Mode sans nom : les noms et adresses e-mail sont retirés avant tout appel externe.',
    suggestions: SUGGESTIONS.general,
    suggestionsByKind: SUGGESTIONS,
    role: user.role,
  });
});
