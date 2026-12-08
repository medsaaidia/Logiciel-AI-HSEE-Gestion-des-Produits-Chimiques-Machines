import { notFound } from 'next/navigation';
import { emergencyFor } from '@/lib/site-settings';
import { all, get } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { assertSite, siteScope } from '@/lib/scope';
import { parseJson } from '@/lib/utils';
import DetailClient from './DetailClient';
import { AiScope } from '@/components/ai-scope';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Fiche produit' };

export const dynamic = 'force-dynamic';

function hydrate(row: any) {
  return {
    ...row,
    pictograms: parseJson<string[]>(row.pictograms, []),
    h_statements: parseJson<string[]>(row.h_statements, []),
    p_statements: parseJson<string[]>(row.p_statements, []),
    ppe: parseJson<string[]>(row.ppe, []),
    first_aid: parseJson(row.first_aid, { en: '', fr: '', ar: '' }),
    emergency: parseJson(row.emergency, { spill: { en: '', fr: '', ar: '' }, fire: { en: '', fr: '', ar: '' } }),
    environmental: parseJson(row.environmental, { en: '', fr: '', ar: '' }),
    disposal_method: parseJson(row.disposal_method, { en: '', fr: '', ar: '' }),
  };
}

export default async function ChemicalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  const numericId = Number(id);
  if (!numericId) notFound();
  const raw = get<any>('SELECT * FROM chemicals WHERE id = ?', numericId);
  if (!raw) notFound();
  // per-plant isolation: another plant's product is simply not there for this account
  try { assertSite(user, raw.site_code); } catch { notFound(); }

  const sync = get<any>('SELECT source_id,warnings,synced_at FROM sds_sync_state WHERE chemical_id=?', numericId);
  const chemical = hydrate({ ...raw, sds_sync: sync ? { ...sync, warnings: parseJson<string[]>(sync.warnings, []) } : null, photo_version: get<any>('SELECT file_path FROM chemical_photos WHERE chemical_id = ?', numericId)?.file_path ?? null });
  const sds = all<any>('SELECT * FROM sds_documents WHERE chemical_id = ? ORDER BY id DESC', numericId);
  const inventory = all<any>(
    `SELECT i.*, l.code as location_code, l.name as location_name, l.status as location_status
     FROM inventories i JOIN locations l ON l.id = i.location_id
     WHERE i.chemical_id = ? ORDER BY l.code, i.batch_no`, numericId
  );
  const movements = all<any>(
    `SELECT m.* FROM movements m WHERE m.chemical_id = ? ORDER BY m.id DESC LIMIT 8`, numericId
  );
  const audit = all<any>(
    `SELECT * FROM audit_log WHERE (entity_type = 'chemical' AND entity_id = ?)
        OR (entity_type = 'inventory' AND entity_id IN (SELECT id FROM inventories WHERE chemical_id = ?))
        OR (entity_type = 'sds' AND entity_id IN (SELECT id FROM sds_documents WHERE chemical_id = ?))
     ORDER BY id DESC LIMIT 10`, numericId, numericId, numericId
  );
  const ingredients = all<any>('SELECT * FROM ingredients WHERE chemical_id = ? ORDER BY sort, id', numericId);
  const ownSite = siteScope(user);
  const locations = all<any>(
    `SELECT id, code, name, category, status FROM locations ${ownSite ? 'WHERE site_code = ?' : ''} ORDER BY code`,
    ...(ownSite ? [ownSite] : [])
  );
  // suppliers are shared across plants (one approved-vendor list for LEONI Tunisia)
  const suppliers = all<any>('SELECT id, code, name, status FROM suppliers ORDER BY name');

  const latestSds = sds[0]
    ? { ...sds[0], effective: (() => { const d = sds[0].expiry_date ? Math.ceil((new Date(sds[0].expiry_date + 'T00:00:00').getTime() - Date.now()) / 86400000) : null; return d === null ? 'none' : d < 0 ? 'expired' : d <= 60 ? 'expiring' : 'current'; })() }
    : null;

  return (
    <>
    <AiScope kind="chemical" id={chemical.id}
      label={`${chemical.ref ?? ''} ${chemical.name_fr || chemical.name_en || ''}`.trim()} />
    <DetailClient
      chemical={chemical}
      ingredients={ingredients}
      sds={sds}
      latestSds={latestSds}
      inventory={inventory}
      movements={movements}
      audit={audit}
      locations={locations}
      suppliers={suppliers}
      role={user?.role ?? 'operator'}
      userName={user?.name ?? ''}
      userId={user?.id ?? 0}
      emergency={emergencyFor(chemical.site_code)}
    />
    </>
  );
}
