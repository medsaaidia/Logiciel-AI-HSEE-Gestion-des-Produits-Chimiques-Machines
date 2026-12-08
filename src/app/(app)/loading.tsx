import { Card, TableSkeleton } from '@/components/ui';

/**
 * Le premier rendu d'un écran se fait sur le serveur : sans ce fichier, l'utilisateur reste sur l'image
 * précédente jusqu'à ce que la nouvelle page soit prête (0,4 s pour le registre du parc, davantage sur un
 * poste d'atelier en Wi-Fi). Un squelette qui reprend la forme de la table évite en plus le saut de mise
 * en page quand les lignes arrivent.
 */
export default function Loading() {
  return (
    <div className="space-y-4">
      <div className="skeleton h-8 w-56 rounded-lg" />
      <Card padded={false} className="p-5">
        <TableSkeleton rows={9} cols={5} />
      </Card>
    </div>
  );
}
