'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchOk } from '@/lib/fetcher';
import { Icon } from '@/components/icons';
import { useLang } from "@/components/lang";
import {
  Badge, Button, Card, CardHeader, EmptyState, ErrorState, SearchInput, Select, Tabs,
} from '@/components/ui';
import { SITE_CODES, SITE_META, boundSite, isSiteVisible, readSite } from '@/lib/sites';
import { ScoreMeter } from '@/components/charts';
import { bytesLabel, cn, daysUntil, downloadText, formatDate, formatQty, toCsv } from '@/lib/utils';

type ReportKey = 'inventory' | 'sds' | 'hazard' | 'compliance' | 'suppliers';

export default function ReportsClient() {
  const { tr } = useLang();
  const [tab, setTab] = useState<ReportKey>('inventory');
  const [data, setData] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  // portée du classeur : un compte lié à une usine n’a pas le choix, un compte pays la choisit
  const [scope, setScope] = useState<string>(() => (typeof window === 'undefined' ? 'ALL' : boundSite() ?? readSite() ?? 'ALL'));
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true); setError('');
    Promise.all([
      fetchOk('/api/chemicals?limit=300').then(r => r.json()),
      fetchOk('/api/inventory').then(r => r.json()),
      fetchOk('/api/sds').then(r => r.json()),
      fetchOk('/api/compliance').then(r => r.json()),
      fetchOk('/api/suppliers').then(r => r.json()),
    ])
      .then(([chem, inv, sds, comp, sup]) => setData({
        chemicals: chem.items ?? [], inventory: inv.items ?? [], sds: sds.items ?? [],
        uncovered: sds.uncovered ?? [], compliance: comp, suppliers: sup.items ?? [],
      }))
      .catch(e => setError(e.message || 'Failed to build reports'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const chemicals: any[] = data.chemicals ?? [];
  const inventory: any[] = data.inventory ?? [];
  const sdsDocs: any[] = data.sds ?? [];
  const suppliers: any[] = data.suppliers ?? [];

  const match = (s: string) => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase());

  const rows = useMemo(() => {
    if (tab === 'inventory') {
      const byChem = new Map<string, { ref: string; name: string; unit: string; qty: number; min: number; lines: number; locations: Set<string>; waste: number; expired: number }>();
      for (const i of inventory) {
        const key = i.chemical_ref;
        const cur = byChem.get(key) ?? { ref: i.chemical_ref, name: i.chemical_name, unit: i.unit, qty: 0, min: 0, lines: 0, locations: new Set<string>(), waste: 0, expired: 0 };
        if (i.status !== 'waste') cur.qty += i.quantity;
        else cur.waste += 1;
        cur.min = Math.max(cur.min, i.min_level);
        cur.lines += 1;
        cur.locations.add(i.location_code);
        if (i.expiry_date && daysUntil(i.expiry_date)! < 0 && i.status !== 'waste') cur.expired += 1;
        byChem.set(key, cur);
      }
      return [...byChem.values()].filter(r => match(`${r.ref} ${r.name}`));
    }
    if (tab === 'sds') {
      return sdsDocs.filter(d => match(`${d.title} ${d.chemical_name} ${d.issuer}`)).map(d => ({
        ...d, days: daysUntil(d.expiry_date),
      }));
    }
    if (tab === 'hazard') {
      const byClass = new Map<string, { gh: string; count: number; critical: number; high: number; medium: number; low: number; items: string[] }>();
      for (const c of chemicals) {
        const key = c.gh_class || 'Unclassified';
        const cur = byClass.get(key) ?? { gh: key, count: 0, critical: 0, high: 0, medium: 0, low: 0, items: [] as string[] };
        cur.count++;
        cur[c.hazard_level as 'critical' | 'high' | 'medium' | 'low'] = (cur[c.hazard_level as 'critical'] ?? 0) + 1;
        if (cur.items.length < 6) cur.items.push(c.name_en);
        byClass.set(key, cur);
      }
      return [...byClass.values()].sort((a, b) => b.count - a.count).filter(r => match(r.gh));
    }
    if (tab === 'compliance') {
      const locs = data.compliance?.locations ?? [];
      const chs = data.compliance?.chemicals ?? [];
      return [
        ...locs.map((l: any) => ({ kind: 'storage', name: `${l.location.code} — ${l.location.name}`, score: l.score, status: l.status, failed: l.checks.filter((c: any) => !c.passed).map((c: any) => c.label).join('; ') || '—' })),
        ...chs.filter((c: any) => c.status !== 'compliant' || match('')).map((c: any) => ({ kind: 'chemical', name: `${c.chemical.ref} — ${c.chemical.name_en}`, score: c.score, status: c.status, failed: c.checks.filter((x: any) => !x.passed).map((x: any) => x.label).join('; ') || '—' })),
      ].filter((r: any) => match(r.name));
    }
    // suppliers
    return suppliers.filter(s => match(`${s.name} ${s.country}`)).map(s => ({
      code: s.code, name: s.name, country: s.country, contact: s.contact, rating: s.rating,
      status: s.status, chemCount: s.chem_count, certification: s.certification,
    }));
  }, [tab, chemicals, inventory, sdsDocs, suppliers, data, q]);

  const scopeOptions = boundSite() ? [boundSite() as string] : ['ALL', ...SITE_CODES.filter(isSiteVisible)];

  const exportWorkbook = () => {
    setBusy(true);
    // l’URL d’export passe par une ancre : le nom de fichier vient de Content-Disposition, posé
    // côté serveur avec la plante et la date — un classeur doit se relire sans renommer quoi que ce soit
    const url = `/api/reports/export${scope && scope !== 'ALL' ? `?site=${scope}` : ''}`;
    const a = document.createElement('a');
    a.href = url; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => setBusy(false), 1200);
  };

  const exportCurrent = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (tab === 'inventory') {
      downloadText(`report-inventory-${stamp}.csv`, toCsv(
        ['Ref', 'Product', 'Unit', 'Total qty (excl. waste)', 'Min', 'Stock lines', 'Waste batches', 'Expired batches', 'Locations'],
        rows.map((r: any) => [r.ref, r.name, r.unit, r.qty, r.min, r.lines, r.waste, r.expired, [...r.locations].join(' ')])));
    } else if (tab === 'sds') {
      downloadText(`report-sds-${stamp}.csv`, toCsv(
        ['Document', 'Chemical', 'Ref', 'Version', 'Language', 'Issuer', 'Issue date', 'Expiry', 'Days left', 'Status', 'Size'],
        rows.map((r: any) => [r.title, r.chemical_name, r.chemical_ref, r.version, r.language, r.issuer, r.issue_date, r.expiry_date, r.days, r.effective_status, r.size])));
    } else if (tab === 'hazard') {
      downloadText(`report-hazard-${stamp}.csv`, toCsv(
        ['GHS classification', 'Products', 'Critical', 'High', 'Medium', 'Low'],
        rows.map((r: any) => [r.gh, r.count, r.critical, r.high, r.medium, r.low])));
    } else if (tab === 'compliance') {
      downloadText(`report-compliance-${stamp}.csv`, toCsv(['Type', 'Entity', 'Score', 'Status', 'Failed checks'], rows.map((r: any) => [r.kind, r.name, r.score, r.status, r.failed])));
    } else {
      downloadText(`report-suppliers-${stamp}.csv`, toCsv(['Code', 'Name', 'Country', 'Contact', 'Rating', 'Status', 'Chemicals', 'Certifications'],
        rows.map((r: any) => [r.code, r.name, r.country, r.contact, r.rating, r.status, r.chemCount, r.certification])));
    }
  };

  const TABS: { id: ReportKey; label: string }[] = [
    { id: 'inventory', label: tr("État des stocks") },
    { id: 'sds', label: tr("Registre des FDS") },
    { id: 'hazard', label: tr("Panorama des dangers") },
    { id: 'compliance', label: tr("Conformité") },
    { id: 'suppliers', label: tr("Fournisseurs") },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 no-print">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">{tr("Rapports")}</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">
            {tr("Classeur Excel à 11 feuilles (inventaire, composition, SGA/CLP, maîtrise opérationnelle, lots, grand livre, FDS et conformité, zones, fournisseurs, annexes) — ou export CSV de la vue affichée.")}
          </p>
        </div>
        <div className="flex gap-2">
          <SearchInput value={q} onChange={setQ} placeholder={tr("Filtrer la vue…")} className="w-full sm:w-56" />
          <Select value={scope} onChange={e => setScope(e.target.value)} className="w-40"
            aria-label={tr("Plante du classeur")} disabled={!!boundSite()}>
            {scopeOptions.map(code => (
              <option key={code} value={code}>
                {code === 'ALL' ? tr("Toutes les plantes") : SITE_META[code]?.label ?? code}
              </option>
            ))}
          </Select>
          <Button icon="download" onClick={exportWorkbook} loading={busy}
            title={tr("Classeur Excel complet, généré côté serveur")}>{tr("Rapport Excel (.xlsx)")}</Button>
          <Button variant="secondary" icon="file" onClick={exportCurrent} disabled={loading || !rows.length}>{tr("CSV de la vue")}</Button>
          <Button variant="secondary" icon="printer" onClick={() => window.print()}>{tr("Imprimer")}</Button>
        </div>
      </div>

      <Tabs active={tab} onChange={t => setTab(t as ReportKey)} tabs={TABS} className="no-print" />

      <Card padded={false} className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 print-plain">
          <div>
            <h3 className="text-sm font-bold text-slate-900">{TABS.find(t => t.id === tab)?.label}</h3>
            <p className="text-[11.5px] text-slate-500 mt-0.5">
              LEONI Tunisia · HSEE platform · generated {new Date().toLocaleString('en-GB')} · {rows.length} row(s)
            </p>
          </div>
          <Badge color="brand">live data</Badge>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton h-4 w-full" />)}
          </div>
        ) : error ? <ErrorState message={error} onRetry={load} />
          : !rows.length ? <EmptyState icon="chart" title="Nothing to report" description="No rows match the current filter." />
          : (
            <div className="overflow-x-auto">
              {tab === 'inventory' ? (
                <table className="w-full text-[12.5px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="text-left font-bold px-5 py-2.5">Ref</th><th scope="col" className="text-left font-bold px-3 py-2.5">Product</th>
                      <th scope="col" className="text-right font-bold px-3 py-2.5">Total on hand</th><th scope="col" className="text-right font-bold px-3 py-2.5">Min</th>
                      <th scope="col" className="text-center font-bold px-3 py-2.5">Lines</th><th scope="col" className="text-center font-bold px-3 py-2.5">Waste</th>
                      <th scope="col" className="text-center font-bold px-3 py-2.5">Expired</th><th scope="col" className="text-left font-bold px-5 py-2.5">Locations</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r: any) => (
                      <tr key={r.ref} className="hover:bg-slate-50">
                        <td className="px-5 py-2.5 font-mono text-slate-600">{r.ref}</td>
                        <td className="px-3 py-2.5 font-semibold text-slate-800">{r.name}</td>
                        <td className="px-3 py-2.5 text-right font-extrabold tabular">{formatQty(r.qty)} <span className="text-slate-400 font-medium">{r.unit}</span></td>
                        <td className="px-3 py-2.5 text-right tabular text-slate-500">{formatQty(r.min)}</td>
                        <td className="px-3 py-2.5 text-center tabular">{r.lines}</td>
                        <td className="px-3 py-2.5 text-center tabular">{r.waste ? <Badge color="cyan">{r.waste}</Badge> : '—'}</td>
                        <td className="px-3 py-2.5 text-center tabular">{r.expired ? <Badge color="red">{r.expired}</Badge> : '—'}</td>
                        <td className="px-5 py-2.5 text-[11.5px] text-slate-500">{[...r.locations].join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : tab === 'sds' ? (
                <table className="w-full text-[12.5px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="text-left font-bold px-5 py-2.5">Document</th><th scope="col" className="text-left font-bold px-3 py-2.5">Chemical</th>
                      <th scope="col" className="text-left font-bold px-3 py-2.5">Issuer</th><th scope="col" className="text-left font-bold px-3 py-2.5">Expiry</th>
                      <th scope="col" className="text-center font-bold px-3 py-2.5">Days left</th><th scope="col" className="text-left font-bold px-3 py-2.5">Status</th>
                      <th scope="col" className="text-right font-bold px-5 py-2.5">Size</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r: any) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-5 py-2.5"><div className="font-semibold text-slate-800 truncate max-w-[280px]">{r.title}</div><div className="text-[11px] text-slate-400">v{r.version} · {r.language.toUpperCase()}</div></td>
                        <td className="px-3 py-2.5 text-slate-700">{r.chemical_name}<div className="text-[11px] text-slate-400 font-mono">{r.chemical_ref}</div></td>
                        <td className="px-3 py-2.5 text-slate-600 truncate max-w-[150px]">{r.issuer || '—'}</td>
                        <td className="px-3 py-2.5 tabular text-slate-600">{formatDate(r.expiry_date)}</td>
                        <td className={cn('px-3 py-2.5 text-center font-bold tabular', (r.days ?? 0) < 0 ? 'text-red-600' : (r.days ?? 999) <= 60 ? 'text-amber-600' : 'text-slate-600')}>{r.days}</td>
                        <td className="px-3 py-2.5"><Badge color={r.effective_status === 'current' ? 'green' : r.effective_status === 'expiring' ? 'amber' : 'red'}>{r.effective_status}</Badge></td>
                        <td className="px-5 py-2.5 text-right text-slate-500">{bytesLabel(r.size)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : tab === 'hazard' ? (
                <table className="w-full text-[12.5px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="text-left font-bold px-5 py-2.5">GHS classification</th>
                      <th scope="col" className="text-center font-bold px-3 py-2.5">Products</th>
                      <th scope="col" className="text-center font-bold px-3 py-2.5">Critical</th>
                      <th scope="col" className="text-center font-bold px-3 py-2.5">High</th>
                      <th scope="col" className="text-center font-bold px-3 py-2.5">Medium</th>
                      <th scope="col" className="text-center font-bold px-3 py-2.5">Low</th>
                      <th scope="col" className="text-left font-bold px-5 py-2.5 hidden lg:table-cell">Examples</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r: any) => (
                      <tr key={r.gh} className="hover:bg-slate-50">
                        <td className="px-5 py-2.5 font-semibold text-slate-800">{r.gh}</td>
                        <td className="px-3 py-2.5 text-center font-extrabold tabular">{r.count}</td>
                        <td className="px-3 py-2.5 text-center tabular">{r.critical ? <Badge color="red">{r.critical}</Badge> : <span className="text-slate-300">0</span>}</td>
                        <td className="px-3 py-2.5 text-center tabular">{r.high ? <Badge color="orange">{r.high}</Badge> : <span className="text-slate-300">0</span>}</td>
                        <td className="px-3 py-2.5 text-center tabular">{r.medium ? <Badge color="amber">{r.medium}</Badge> : <span className="text-slate-300">0</span>}</td>
                        <td className="px-3 py-2.5 text-center tabular">{r.low ? <Badge color="green">{r.low}</Badge> : <span className="text-slate-300">0</span>}</td>
                        <td className="px-5 py-2.5 text-[11.5px] text-slate-500 hidden lg:table-cell truncate max-w-[320px]">{r.items.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : tab === 'compliance' ? (
                <table className="w-full text-[12.5px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="text-left font-bold px-5 py-2.5">Type</th><th scope="col" className="text-left font-bold px-3 py-2.5">Entity</th>
                      <th scope="col" className="text-left font-bold px-3 py-2.5 w-48">Score</th><th scope="col" className="text-left font-bold px-3 py-2.5">Status</th>
                      <th scope="col" className="text-left font-bold px-5 py-2.5">Failed checks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r: any, i: number) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="px-5 py-2.5"><Badge color={r.kind === 'storage' ? 'blue' : 'slate'}>{r.kind}</Badge></td>
                        <td className="px-3 py-2.5 font-semibold text-slate-800">{r.name}</td>
                        <td className="px-3 py-2.5"><ScoreMeter value={r.score} /></td>
                        <td className="px-3 py-2.5"><Badge color={r.status === 'compliant' ? 'green' : r.status === 'warning' ? 'amber' : 'red'}>{r.status.replace('_', ' ')}</Badge></td>
                        <td className="px-5 py-2.5 text-[11.5px] text-slate-500 max-w-[360px]">{r.failed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-[12.5px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="text-left font-bold px-5 py-2.5">Code</th><th scope="col" className="text-left font-bold px-3 py-2.5">Supplier</th>
                      <th scope="col" className="text-left font-bold px-3 py-2.5">Country</th><th scope="col" className="text-left font-bold px-3 py-2.5">Contact</th>
                      <th scope="col" className="text-left font-bold px-3 py-2.5">Rating</th><th scope="col" className="text-left font-bold px-3 py-2.5">Status</th>
                      <th scope="col" className="text-center font-bold px-5 py-2.5">Chemicals</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r: any) => (
                      <tr key={r.code} className="hover:bg-slate-50">
                        <td className="px-5 py-2.5 font-mono text-slate-600">{r.code}</td>
                        <td className="px-3 py-2.5 font-semibold text-slate-800">{r.name}<div className="text-[11px] text-slate-400 font-normal truncate">{r.certification}</div></td>
                        <td className="px-3 py-2.5 text-slate-600">{r.country}</td>
                        <td className="px-3 py-2.5 text-slate-600">{r.contact || '—'}</td>
                        <td className="px-3 py-2.5 tabular">{r.rating}/5</td>
                        <td className="px-3 py-2.5"><Badge color={r.status === 'active' ? 'green' : r.status === 'probation' ? 'amber' : 'red'}>{r.status}</Badge></td>
                        <td className="px-5 py-2.5 text-center font-bold tabular">{r.chemCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
      </Card>

      <div className="grid sm:grid-cols-3 gap-4 no-print">
        <ReportHint icon="printer" title="Board packs" text="Print any report to PDF via the browser dialog — the layout is print-optimised." />
        <ReportHint icon="shield" title="Audit ready" text="Every report reflects live data including audit trails and document versions." />
        <ReportHint icon="history" title="Scheduling tip" text="Export the SDS register weekly to review upcoming renewals with procurement." />
      </div>
    </div>
  );
}

function ReportHint({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <Card className="flex gap-3 !p-4">
      <span className="w-9 h-9 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center shrink-0"><Icon name={icon} className="w-[18px] h-[18px]" /></span>
      <div>
        <div className="text-[12.5px] font-bold text-slate-800">{title}</div>
        <p className="text-[11.5px] text-slate-500 mt-0.5 leading-relaxed">{text}</p>
      </div>
    </Card>
  );
}
