'use client';
import Link from 'next/link';
import { useLang } from '@/components/lang';
import { withSid } from '@/lib/sid';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/icons';
import { GhsPictogram, NfpaDiamond, PpePictogram } from '@/components/glyphs';
import { PPE_SIGN_LABELS } from '@/lib/iso-7010';
import { ppeSignForItem } from '@/lib/ppe-signs';
import { isWorkbookReference } from '@/lib/sds-reference';
import { ChemicalForm } from '@/components/chemicals/ChemicalForm';
import { PhotoManager } from '@/components/photo-gallery';
import { SdsUploadModal } from '@/components/sds/UploadModal';
import { FdsOverrideEditor } from '@/components/chemicals/FdsOverrideEditor';
import {
  Badge, Button, Card, CardHeader, Checkbox, ConfirmDialog, EmptyState, HazardBadge,
  Modal, StatusPill, Tabs, useToast,
} from '@/components/ui';
import { PICTOGRAMS, PPE_ITEMS, WASTE_CATEGORIES, hStatementText, pStatementText, type Lang } from '@/lib/i18n';
import { DEFAULT_EMERGENCY, formatEmergency, type EmergencyNumbers } from '@/lib/emergency';
import { incompatibleGroups, GROUP_LABELS as GRP } from '@/lib/compat';
import { canEdit, canEditStock, canManage } from '@/lib/roles';
import { bytesLabel, cn, daysUntil, formatDate, formatDateTime, formatQty, relativeTime, STATUS_COLORS } from '@/lib/utils';
import type { ChemicalFull, LocationRow, Supplier } from '@/lib/types';

interface Props {
  chemical: ChemicalFull;
  ingredients: any[];
  sds: any[];
  latestSds: any;
  inventory: any[];
  movements: any[];
  audit: any[];
  locations: any[];
  suppliers: any[];
  role: string;
  userName: string;
  userId: number;
  /** per-site numbers from site_settings (see src/lib/emergency.ts) */
  emergency?: EmergencyNumbers;
}

const LANGS: { code: Lang; label: string }[] = [{ code: 'en', label: 'EN' }, { code: 'fr', label: 'FR' }, { code: 'ar', label: 'AR' }];

export default function DetailClient(props: Props) {
  const { tr } = useLang();
  const router = useRouter();
  const toast = useToast();
  const { chemical, latestSds, role, emergency } = props;
  const editable = canEditStock(role as any);   // a zone responsible may enter stock and edit products
  const manageable = canManage(role as any);

  const [lang, setLang] = useState<Lang>('en');
  // per-site numbers (site_settings) — see src/lib/emergency.ts
  const emLine = formatEmergency(emergency ?? DEFAULT_EMERGENCY, lang === 'en' ? 'en' : lang === 'ar' ? 'ar' : 'fr');
  const [photoVersion,setPhotoVersion] = useState<string | number | null>(chemical.photo_version ?? null);
  const [formOpen, setFormOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [delBusy, setDelBusy] = useState(false);
  /* l'état du correctif de FDS simplifiée, lu une fois : le bouton doit dire s'il y a déjà une
     correction affichée au poste, sans que l'agent ait à ouvrir l'éditeur pour le savoir */
  const [fdsOpen, setFdsOpen] = useState(false);
  const [fdsFix, setFdsFix] = useState<{ n: number; by: string; at: string } | null>(null);
  useEffect(() => {
    let dead = false;
    fetch(withSid(`/api/chemicals/${chemical.id}/fds-override`))
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (dead || !j?.item) return;
        const rs = (j.item.rubriques ?? []).filter((x: any) => x.corrigee);
        setFdsFix(rs.length ? { n: rs.length, by: j.item.edited_by ?? '', at: j.item.edited_at ?? '' } : null);
      })
      .catch(() => {});
    return () => { dead = true; };
  }, [chemical.id]);

  const selectedSource = chemical.sds_sync?.source_id ? props.sds.find(d => d.id === chemical.sds_sync?.source_id) : props.sds.find(d => d.status === 'current');
  const referenceOnly = isWorkbookReference(selectedSource);
  const sdsDays = latestSds?.expiry_date ? daysUntil(latestSds.expiry_date) : null;
  const lowStock = chemical.min_quantity > 0 && chemical.quantity <= chemical.min_quantity;
  const incompat = incompatibleGroups(chemical.reactivity_group);

  const doDelete = async () => {
    setDelBusy(true);
    try {
      const res = await fetch(`/api/chemicals/${chemical.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(`${chemical.ref} deleted`);
      router.push(withSid('/chemicals'));
      router.refresh();
    } catch (e: any) {
      toast.error('Delete failed', e.message);
      setDelBusy(false);
      setConfirmDel(false);
    }
  };



  const totalStock = props.inventory.filter(i => i.status !== 'waste').reduce((s, i) => s + i.quantity, 0);

  return (
    <div className="space-y-4">
      {/* breadcrumb */}
      <div className="flex items-center gap-1.5 text-[12.5px] text-slate-500 no-print">
        <Link href="/chemicals" className="hover:text-brand-700 font-semibold">Chemicals</Link>
        <Icon name="chevronRight" className="w-3.5 h-3.5 text-slate-300" />
        <span className="text-slate-800 font-bold">{chemical.ref}</span>
      </div>

      {/* header */}
      <Card className="!p-0 overflow-hidden no-print">
        {/* Keep the action group bounded so the product name has room to wrap. */}
        <div className="p-4 sm:p-5 flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between xl:gap-4">
          <div className="min-w-0 xl:flex-1 xl:basis-0">
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-mono font-bold">{chemical.ref}</span>
              <HazardBadge level={chemical.hazard_level} />
              <StatusPill status={chemical.status} />
              {chemical.signal_word ? (
                <Badge color={chemical.signal_word === 'Danger' ? 'red' : 'amber'} className="!font-extrabold uppercase tracking-wide">
                  ⚠ {chemical.signal_word}
                </Badge>
              ) : null}
              {chemical.un_number ? <Badge color="blue">{chemical.un_number}</Badge> : null}
            </div>
            <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight leading-tight">{chemical.name_en}</h2>
            <p className="text-[13.5px] text-slate-500 italic mt-0.5">{chemical.name_fr || '—'}</p>
            {chemical.name_ar ? <p className="text-[14px] text-slate-700 mt-0.5 font-semibold" dir="rtl">{chemical.name_ar}</p> : null}
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2.5 text-[12.5px] text-slate-500">
              <span><b className="text-slate-700">CAS:</b> {chemical.cas_number || '—'}</span>
              <span><b className="text-slate-700">Formula:</b> {chemical.molecular_formula || '—'}</span>
              <span><b className="text-slate-700">Class:</b> {chemical.gh_class || '—'}</span>
              <span><b className="text-slate-700">Group:</b> {GRP[chemical.reactivity_group]?.en ?? chemical.reactivity_group}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 xl:max-w-[58%] xl:justify-end xl:shrink-0">
            <a href={`/api/chemicals/${chemical.id}/fds`} target="_blank" rel="noreferrer">
              <Button icon="printer">{tr("FDS simplifiée — page A4")}</Button>
            </a>
            <a href={`/api/chemicals/${chemical.id}/fds?fmt=xlsx`} rel="noreferrer"
              title={tr("Même fiche imprimable et modifiable en Excel")}>
              <Button variant="secondary" icon="download">{tr("FDS simplifiée — classeur")}</Button>
            </a>
            {editable ? <Button variant="secondary" icon="upload" onClick={() => setUploadOpen(true)}>Upload SDS</Button> : null}
            {editable ? <Button variant="secondary" icon="edit" onClick={() => setFormOpen(true)}>Edit</Button> : null}
            {manageable ? <Button variant="danger" icon="trash" onClick={() => setConfirmDel(true)}>Delete</Button> : null}
          </div>
        </div>

        {referenceOnly ? <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">
          <strong>FDS fournisseur officielle manquante</strong>
          <p>Le document joint est une copie de démonstration générée depuis le classeur, pas une FDS fournie par le fabricant. Importez la FDS officielle du produit, puis faites valider la synthèse avant affichage au poste.</p>
        </div> : null}
        {chemical.sds_sync ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>FDS source et vérifications nécessaires</strong>
          <p>Source actuelle : {props.sds.find((d: any) => d.id === chemical.sds_sync?.source_id)?.file_name || 'aucune FDS courante valide'} · {chemical.sds_sync.synced_at}</p>
          {fdsFix && editable ? <button type="button" className="underline mt-2 font-semibold" onClick={() => setFdsOpen(true)}>Réviser les corrections HSEE existantes</button> : null}
          <ul className="list-disc pl-5 mt-1">{chemical.sds_sync.warnings.map((w: string, i: number) => <li key={i}>{w}</li>)}</ul>
        </div> : null}
        {/* SDS warning strip */}
        {latestSds && sdsDays !== null && sdsDays <= 60 ? (
          <div className={cn('flex items-center gap-2.5 px-5 py-2.5 border-t text-[12.5px] font-semibold',
            sdsDays < 0 ? 'bg-red-50 border-red-100 text-red-700' : 'bg-amber-50 border-amber-100 text-amber-800')}>
            <Icon name="alert" className="w-4 h-4 shrink-0" />
            {sdsDays < 0
              ? `SDS expired ${Math.abs(sdsDays)} days ago (${formatDate(latestSds.expiry_date)}) — request an updated revision from the supplier.`
              : `SDS expires in ${sdsDays} days (${formatDate(latestSds.expiry_date)}) — plan renewal.`}
            <Link href="/sds" className="underline underline-offset-2 ml-auto whitespace-nowrap">Open library</Link>
          </div>
        ) : !latestSds ? (
          <div className="flex items-center gap-2.5 px-5 py-2.5 border-t bg-red-50 border-red-100 text-red-700 text-[12.5px] font-semibold">
            <Icon name="alert" className="w-4 h-4" /> No SDS on file for this product — upload the official document.
          </div>
        ) : null}
        {lowStock ? (
          <div className="flex items-center gap-2.5 px-5 py-2.5 border-t bg-amber-50 border-amber-100 text-amber-800 text-[12.5px] font-semibold">
            <Icon name="box" className="w-4 h-4" /> Stock ({formatQty(chemical.quantity)} {chemical.unit}) is at or below the minimum level ({formatQty(chemical.min_quantity)} {chemical.unit}).
            <Link href="/inventory?status=low" className="underline underline-offset-2 ml-auto">Open stock</Link>
          </div>
        ) : null}
      </Card>

      <PhotoManager kind="chemical" id={chemical.id} version={photoVersion} editable={editable} onChanged={v=>{setPhotoVersion(v);router.refresh();}} />

      <div className="grid xl:grid-cols-3 gap-4 items-start">
        {/* MAIN column */}
        <div className="xl:col-span-2 space-y-4">
          {/* classification */}
          <Card>
            <CardHeader
              title="GHS / CLP hazard classification"
              subtitle={chemical.gh_class || 'Not classified'}
              action={<LangTabs lang={lang} setLang={setLang} />}
            />
            <div className="flex flex-wrap gap-4 justify-center sm:justify-start py-1">
              {chemical.pictograms.length ? chemical.pictograms.map(p => (
                <GhsPictogram key={p} name={p} className="w-14 h-14" title={PICTOGRAMS[p]?.label[lang] ?? p} />
              )) : <p className="text-xs text-slate-400 py-3">{tr("Aucun pictogramme affecté.")}</p>}
            </div>

            <div className="mt-4 grid md:grid-cols-2 gap-x-6 gap-y-4">
              <div>
                <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Hazard statements</h4>
                {chemical.h_statements.length ? (
                  <ul className="space-y-1.5">
                    {chemical.h_statements.map(h => (
                      <li key={h} className="text-[13px] text-slate-700 leading-snug flex gap-2">
                        <span className="font-mono text-[11.5px] font-bold text-red-700 bg-red-50 rounded px-1 h-fit py-0.5 shrink-0">{h}</span>
                        <span dir={lang}>{hStatementText(h, lang)}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-xs text-slate-400">{tr("Aucune mention de danger.")}</p>}
              </div>
              <div>
                <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Precautionary statements</h4>
                {chemical.p_statements.length ? (
                  <ul className="space-y-1.5">
                    {chemical.p_statements.slice(0, 8).map(p => (
                      <li key={p} className="text-[13px] text-slate-700 leading-snug flex gap-2">
                        <span className="font-mono text-[11.5px] font-bold text-brand-700 bg-brand-50 rounded px-1 h-fit py-0.5 shrink-0">{p}</span>
                        <span dir={lang}>{pStatementText(p, lang)}</span>
                      </li>
                    ))}
                    {chemical.p_statements.length > 8 ? <li className="text-[11.5px] text-slate-400">+{chemical.p_statements.length - 8} more…</li> : null}
                  </ul>
                ) : <p className="text-xs text-slate-400">{tr("Aucun conseil de prudence.")}</p>}
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-6">
              <div className="flex items-center gap-3">
                <NfpaDiamond h={chemical.nfpa_h} f={chemical.nfpa_f} r={chemical.nfpa_r} className="w-20 h-20" />
                <div className="text-[11.5px] text-slate-500 leading-relaxed">
                  <b className="text-slate-700 block">NFPA 704</b>
                  Health {chemical.nfpa_h} · Flammability {chemical.nfpa_f}<br />Reactivity {chemical.nfpa_r}
                </div>
              </div>
              <dl className="text-[12.5px] grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-1.5 grow min-w-[260px]">
                <Meta label="Plant" value={(chemical as any).site_code || 'WTNSB'} />
                <Meta label="State" value={chemical.physical_state} />
                <Meta label="Appearance" value={chemical.appearance || '—'} />
                <Meta label="Odour" value={chemical.odor || '—'} />
                <Meta label="Packing" value={chemical.packing_group || '—'} />
              </dl>
            </div>
          </Card>

          {/* composition — from the WTNSB green chemical data collection workbook */}
          {props.ingredients.length ? (
            <Card>
              <CardHeader
                title="Chemical composition"
                subtitle={`${props.ingredients.length} declared ingredient${props.ingredients.length > 1 ? 's' : ''} — source: WTNSB green chemical data collection (V2, 2026)`}
              />
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead>
                    <tr className="text-left text-[10.5px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                      <th scope="col" className="py-2 pr-3 font-semibold">Ingredient</th>
                      <th scope="col" className="py-2 pr-3 font-semibold">CAS number</th>
                      <th scope="col" className="py-2 pr-3 font-semibold text-right">Min %</th>
                      <th scope="col" className="py-2 pr-3 font-semibold text-right">Max %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {props.ingredients.map(ig => (
                      <tr key={ig.id} className="border-b border-slate-50 last:border-0">
                        <td className="py-2 pr-3 text-slate-700 leading-snug">{ig.name}</td>
                        <td className="py-2 pr-3 font-mono text-[11.5px] text-slate-500">{ig.cas || '\u2014'}</td>
                        <td className="py-2 pr-3 text-right text-slate-600 tabular-nums">{ig.min_pct || '\u2014'}</td>
                        <td className="py-2 pr-3 text-right text-slate-600 tabular-nums">{ig.max_pct || '\u2014'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {/* first aid */}
          <Card>
            <CardHeader title="First-aid measures" subtitle="Operator instructions — shown on the workplace safety sheet"
              action={<LangTabs lang={lang} setLang={setLang} />} />
            <div className="flex gap-3 items-start rounded-lg bg-emerald-50/70 ring-1 ring-emerald-100 p-3.5">
              <span className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <Icon name="medkit" className="w-5 h-5" />
              </span>
              <p className="text-[13.5px] leading-relaxed text-slate-700" dir={lang}>
                {chemical.first_aid[lang] || chemical.first_aid.en || 'No first-aid measures recorded for this language — complete them in the chemical form.'}
              </p>
            </div>
            <p className="text-[11.5px] text-slate-500 mt-2.5 flex items-center gap-1.5">
              <Icon name="info" className="w-3.5 h-3.5" /> <span dir={lang}>{emLine}</span>
            </p>
          </Card>

          {/* emergency */}
          <Card>
            <CardHeader title="Emergency response" subtitle="Spill & fire-fighting instructions"
              action={<LangTabs lang={lang} setLang={setLang} />} />
            <div className="grid md:grid-cols-2 gap-4">
              <div className="rounded-lg ring-1 ring-slate-200 overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-100 text-[11.5px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-2">
                  <Icon name="droplet" className="w-4 h-4" /> Spill response
                </div>
                <p className="px-3.5 py-3 text-[13px] leading-relaxed text-slate-700" dir={lang}>
                  {chemical.emergency.spill[lang] || chemical.emergency.spill.en || '—'}
                </p>
              </div>
              <div className="rounded-lg ring-1 ring-slate-200 overflow-hidden">
                <div className="px-3.5 py-2 bg-red-50 text-[11.5px] font-bold uppercase tracking-wider text-red-700 flex items-center gap-2">
                  <Icon name="flame" className="w-4 h-4" /> Fire-fighting
                </div>
                <p className="px-3.5 py-3 text-[13px] leading-relaxed text-slate-700" dir={lang}>
                  {chemical.emergency.fire[lang] || chemical.emergency.fire.en || '—'}
                </p>
              </div>
            </div>
          </Card>

          {/* environmental & waste */}
          <Card>
            <CardHeader title="Environmental aspects & waste management"
              action={<LangTabs lang={lang} setLang={setLang} />} />
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                  <Icon name="droplet" className="w-3.5 h-3.5" /> Environmental
                </h4>
                <p className="text-[13px] leading-relaxed text-slate-700" dir={lang}>
                  {chemical.environmental[lang] || chemical.environmental.en || '—'}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {chemical.pictograms.includes('environment') ? <Badge color="green">GHS09 — aquatic hazard</Badge> : null}
                  <Badge color="slate">{WASTE_CATEGORIES[chemical.waste_category]?.en ?? chemical.waste_category ?? 'waste category TBD'}</Badge>
                </div>
              </div>
              <div>
                <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5">
                  <Icon name="trashWaste" className="w-3.5 h-3.5" /> Disposal
                </h4>
                <p className="text-[13px] leading-relaxed text-slate-700" dir={lang}>
                  {chemical.disposal_method[lang] || chemical.disposal_method.en || '—'}
                </p>
                {chemical.waste_code ? <p className="mt-2 text-[12px]"><b className="text-slate-600">Container code:</b> <span className="font-mono">{chemical.waste_code}</span></p> : null}
              </div>
            </div>
          </Card>

          {/* inventory table */}
          <Card padded={false}>
            <div className="px-5 pt-5"><CardHeader title="Batch inventory" subtitle={`${props.inventory.length} line(s) · ${formatQty(totalStock)} ${chemical.unit} recorded in batches`}
              action={<Link href="/inventory" className="text-[12px] font-bold text-brand-700 hover:underline">Manage stock →</Link>} /></div>
            {props.inventory.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead className="bg-slate-50 border-y border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="text-left font-bold px-5 py-2">Batch</th>
                      <th scope="col" className="text-left font-bold px-3 py-2">Location</th>
                      <th scope="col" className="text-left font-bold px-3 py-2">Qty</th>
                      <th scope="col" className="text-left font-bold px-3 py-2 hidden sm:table-cell">Min</th>
                      <th scope="col" className="text-left font-bold px-3 py-2">Expiry</th>
                      <th scope="col" className="text-left font-bold px-5 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {props.inventory.map((row: any) => {
                      const expD = row.expiry_date ? daysUntil(row.expiry_date) : null;
                      const eff = row.status !== 'waste' && expD !== null && expD < 0 ? 'expired'
                        : row.status !== 'waste' && row.min_level > 0 && row.quantity <= row.min_level ? 'low'
                        : row.status;
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-2.5 font-mono text-slate-700">{row.batch_no || '—'}</td>
                          <td className="px-3 py-2.5"><Badge color="slate">{row.location_code}</Badge></td>
                          <td className="px-3 py-2.5 font-bold tabular">{formatQty(row.quantity)} <span className="text-slate-400 font-medium">{row.unit}</span></td>
                          <td className="px-3 py-2.5 text-slate-500 tabular hidden sm:table-cell">{row.min_level ? formatQty(row.min_level) : '—'}</td>
                          <td className="px-3 py-2.5 tabular text-slate-600">{row.expiry_date ? formatDate(row.expiry_date) : '—'}</td>
                          <td className="px-5 py-2.5"><StatusPill status={eff} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState compact icon="box" title="No batches recorded" description="Stock lines for this chemical will appear here." />}

            {props.movements.length ? (
              <div className="border-t border-slate-100 px-5 py-4">
                <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2.5">Recent movements</h4>
                <ul className="space-y-2">
                  {props.movements.map((m: any) => (
                    <li key={m.id} className="flex items-center gap-2.5 text-[12.5px]">
                      <Badge color={m.type === 'receive' ? 'green' : m.type === 'issue' ? 'blue' : m.type === 'dispose' ? 'red' : 'slate'}>{m.type}</Badge>
                      <span className={cn('font-bold tabular', m.quantity >= 0 ? 'text-emerald-700' : 'text-red-600')}>
                        {m.quantity >= 0 ? '+' : ''}{formatQty(m.quantity)} {m.unit}
                      </span>
                      <span className="text-slate-500 truncate grow">{m.note}</span>
                      <span className="text-slate-400 text-[11px] shrink-0">{m.user_name} · {relativeTime(m.created_at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>
        </div>

        {/* SIDE column */}
        <div className="space-y-4">
          {/* storage */}
          <Card>
            <CardHeader title="Storage & conditions" />
            {(() => {
              const loc = props.locations.find((l: any) => l.id === chemical.location_id);
              const sup = props.suppliers.find((s: any) => s.id === chemical.supplier_id);
              return (
                <>
                  <div className="rounded-lg bg-slate-50 ring-1 ring-slate-200 p-3.5 mb-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 text-[13.5px]">{loc ? loc.code : 'Unassigned'}</span>
                      {loc ? <StatusPill status={loc.status} /> : null}
                    </div>
                    <p className="text-[12.5px] text-slate-600 mt-0.5">{loc?.name ?? 'No storage location assigned'}</p>
                    {loc ? <p className="text-[11.5px] text-slate-400 mt-1 capitalize">{loc.category} · {loc.status}</p> : null}
                    {loc ? (
                      <Link href="/locations" className="text-[11.5px] font-bold text-brand-700 hover:underline mt-1.5 inline-block">Storage area details →</Link>
                    ) : editableLink('/locations')}
                  </div>

                  <div className="space-y-3">
                    <StockBar label="On hand" value={chemical.quantity} max={chemical.capacity || Math.max(chemical.quantity, chemical.min_quantity * 2)} unit={chemical.unit} tone="brand" />
                    {chemical.min_quantity > 0 ? <StockBar label="Minimum level" value={chemical.min_quantity} max={chemical.capacity || Math.max(chemical.quantity, chemical.min_quantity * 2)} unit={chemical.unit} tone="amber" /> : null}
                  </div>

                  <dl className="mt-3.5 text-[12.5px] grid grid-cols-2 gap-2">
                    <div><dt className="text-slate-400 text-[11px] uppercase font-bold">Temp range</dt>
                      <dd className="text-slate-700 font-semibold tabular">{chemical.temp_min ?? '—'} °C → {chemical.temp_max ?? '—'} °C</dd></div>
                    <div><dt className="text-slate-400 text-[11px] uppercase font-bold">Supplier</dt>
                      <dd className="text-slate-700 font-semibold truncate">{sup ? sup.name : '—'}</dd></div>
                  </dl>
                  {chemical.storage_notes ? (
                    <p className="mt-3 text-[12.5px] leading-relaxed text-slate-600 bg-white ring-1 ring-amber-200 bg-amber-50/60 rounded-lg p-3">
                      <b className="text-amber-800 text-[11px] uppercase block mb-1 flex items-center gap-1"><Icon name="info" className="w-3.5 h-3.5" /> Storage notes</b>
                      {chemical.storage_notes}
                    </p>
                  ) : null}
                </>
              );
            })()}
          </Card>

          {/* compatibility */}
          <Card>
            <CardHeader title="Chemical compatibility" subtitle={`Group: ${GRP[chemical.reactivity_group]?.en ?? chemical.reactivity_group}`}
              action={<Link href="/compatibility" className="text-[11.5px] font-bold text-brand-700 hover:underline">Matrix →</Link>} />
            {incompat.length ? (
              <>
                <p className="text-[12px] text-slate-500 mb-2">Keep separate from:</p>
                <div className="flex flex-wrap gap-1.5">
                  {incompat.map(g => (
                    <span key={g.group} className={cn('inline-flex flex-col rounded-md px-2 py-1 text-[11px] font-bold ring-1 border',
                      g.severity === 'incompatible' ? 'bg-red-50 text-red-700 ring-red-200 border-red-300' : 'bg-orange-50 text-orange-700 ring-orange-200 border-orange-300')}>
                      {GRP[g.group]?.en ?? g.group}
                      <span className="font-medium text-[9.5px] opacity-80">{g.severity === 'incompatible' ? 'incompatible' : 'isolate'}</span>
                    </span>
                  ))}
                </div>
                <p className="text-[11.5px] text-slate-500 mt-2.5 leading-relaxed">{incompat[0]?.note}</p>
              </>
            ) : <p className="text-[12.5px] text-slate-500">No specific incompatibilities — standard storage rules apply.</p>}
          </Card>

          {/* PPE */}
          <Card>
            <CardHeader title="Required PPE" subtitle="Minimum PPE for handling this product" />
            {chemical.ppe.length ? (
              <ul className="grid sm:grid-cols-2 gap-2">
                {chemical.ppe.map(p => {
                  const sign = ppeSignForItem(p);
                  return (
                    <li key={p} className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2">
                      <PpePictogram sign={sign} className="w-10 h-10 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-slate-800 leading-tight" dir={lang}>
                          {PPE_ITEMS[p]?.[lang] ?? PPE_ITEMS[p]?.en ?? p}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 font-medium">
                          {`ISO 7010 · ${PPE_SIGN_LABELS[sign].iso} · ${PPE_SIGN_LABELS[sign].fr}`}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : <EmptyState compact icon="gloves" title="No PPE recorded" />}
          </Card>

          {/* SDS documents */}
          <Card>
            <CardHeader title="SDS / MSDS documents" subtitle={`${props.sds.length} document(s) on file`} />
            {props.latestSds ? (
              <div className="rounded-lg ring-1 ring-slate-200 p-3.5 flex gap-3">
                <span className="w-10 h-12 rounded-md bg-red-50 text-red-600 flex items-center justify-center shrink-0 text-[9.5px] font-black tracking-wide">PDF</span>
                <div className="min-w-0 grow">
                  <p className="text-[12.5px] font-bold text-slate-800 truncate">{props.latestSds.title}</p>
                  <p className="text-[11.5px] text-slate-500 mt-0.5">
                    v{props.latestSds.version} · {props.latestSds.language.toUpperCase()} · {bytesLabel(props.latestSds.size)}
                  </p>
                  <div className="flex items-center gap-2 mt-1.5">
                    <StatusPill status={props.latestSds.effective} />
                    <span className="text-[11px] text-slate-400 tabular">exp. {formatDate(props.latestSds.expiry_date)}</span>
                  </div>
                </div>
              </div>
            ) : <EmptyState compact icon="book" title="No SDS uploaded" description="Upload the official supplier PDF." />}
            <div className="flex flex-wrap gap-2 mt-3">
              {props.sds[0] ? (
                <a href={`/api/sds/${props.sds[0].id}?download=1`} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="secondary" icon="download">Open latest</Button>
                </a>
              ) : null}
              <Link href="/sds"><Button size="sm" variant="ghost">Library →</Button></Link>
            </div>
          </Card>

          {/* safety sheets */}
          
          {/* audit */}
          <Card>
            <CardHeader title="Activity on this record" action={<Link href="/audit" className="text-[11.5px] font-bold text-brand-700 hover:underline">All →</Link>} />
            {props.audit.length ? (
              <ul className="space-y-2.5">
                {props.audit.slice(0, 6).map((a: any) => (
                  <li key={a.id} className="flex items-start gap-2.5">
                    <span className={cn('w-6 h-6 rounded-md flex items-center justify-center shrink-0',
                      a.action === 'delete' ? 'bg-red-50 text-red-600' : a.action === 'create' || a.action === 'upload' ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500')}>
                      <Icon name={a.action === 'delete' ? 'trash' : a.action === 'upload' ? 'upload' : a.action === 'create' ? 'plus' : 'edit'} className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[12.5px] text-slate-700"><b className="text-slate-900">{a.user_name}</b> {a.action}d</p>
                      <p className="text-[11px] text-slate-400">{relativeTime(a.created_at)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-slate-400">{tr("Aucune activité enregistrée.")}</p>}
          </Card>
        </div>
      </div>

      {/* modals */}
      <ChemicalForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={(item) => { if (item.photo_version !== undefined) setPhotoVersion(item.photo_version); setFormOpen(false); router.refresh(); }}
        initial={chemical}
        locations={props.locations as LocationRow[]}
        suppliers={props.suppliers as Supplier[]}
        userName={props.userName}
        userId={props.userId}
      />

      <SdsUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        chemicalId={chemical.id}
        chemicalName={chemical.name_en}
        onUploaded={() => router.refresh()}
      />
      {editable || fdsFix ? (
        <FdsOverrideEditor chemicalId={chemical.id} open={fdsOpen} onClose={() => setFdsOpen(false)} editable={editable}
          label={latestSds?.version ? `FDS ${latestSds.version}` : undefined} />
      ) : null}

      <ConfirmDialog
        open={confirmDel}
        onClose={() => setConfirmDel(false)}
        onConfirm={doDelete}
        busy={delBusy}
        title="Delete chemical?"
        message={<>Permanently remove <b>{chemical.ref} — {chemical.name_en}</b> with all SDS documents, inventory lines and sheet history.</>}
      />

    </div>
  );
}

function editableLink(href: string) {
  return <Link href={href} className="text-[11.5px] font-bold text-brand-700 hover:underline mt-1.5 inline-block">Assign a location →</Link>;
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-400 text-[10.5px] uppercase font-bold tracking-wide">{label}</dt>
      <dd className="text-slate-700 font-semibold capitalize">{value}</dd>
    </div>
  );
}

function StockBar({ label, value, max, unit, tone }: { label: string; value: number; max: number; unit: string; tone: 'brand' | 'amber' }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-[11.5px] font-bold uppercase tracking-wide text-slate-400">{label}</span>
        <span className="text-[13px] font-extrabold tabular text-slate-800">{formatQty(value)} <span className="text-slate-400 font-medium">{unit}</span></span>
      </div>
      <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
        <div className={cn('h-full rounded-full transition-all duration-700', tone === 'brand' ? 'bg-brand-500' : 'bg-amber-500')} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function LangTabs({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <div className="flex rounded-lg bg-slate-100 p-0.5 no-print">
      {LANGS.map(l => (
        <button key={l.code} onClick={() => setLang(l.code)}
          className={cn('px-2.5 py-1 text-[11.5px] font-bold rounded-md transition',
            lang === l.code ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
          {l.label}
        </button>
      ))}
    </div>
  );
}
