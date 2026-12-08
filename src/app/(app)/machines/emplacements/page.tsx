import Link from 'next/link';
import { getSessionUser } from '@/lib/auth';
import { Card } from '@/components/ui';
import AreasCard from '@/components/machines/AreasCard';
import { canEdit, canManage } from '@/lib/roles';
import { Translated } from '@/components/lang';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Zones de process' };

export const dynamic = 'force-dynamic';

/**
 * Le référentiel des emplacements, seul sur son écran. Il vivait sous le registre ; le classer demande
 * d'y revenir souvent (un hall nouveau, une zone qui bouge), et une liste de référence à portée de clic
 * du menu vaut mieux qu'un carton à dérouler en bas d'une page de 400 machines.
 */
export default async function MachineAreasPage() {
  const user = await getSessionUser();
  const role = user?.role ?? 'operator';
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
          <Translated k="mx.areas_h" />
        </h2>
        <p className="text-[13px] text-slate-500 mt-0.5 max-w-2xl"><Translated k="mx.areas_sub" /></p>
      </div>
      <Card>
        <AreasCard role={role} canEdit={canEdit(role as any)} canManage={canManage(role as any)} />
      </Card>
      <p className="text-[12px] text-slate-500">
        <Link href="/machines" className="font-bold text-brand-700 hover:underline"><Translated k="mx.back" /></Link>
      </p>
    </div>
  );
}
