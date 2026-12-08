'use client';
/*
 * Module 1 — écran du parc machines : le registre, ses filtres, son export Excel et
 * l’enregistrement d’une machine. La première image vient du serveur ; après chaque écriture
 * l’écran recharge le registre par l’API, pour que ce qui s’affiche soit ce qui est en base.
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { fetchOk, fetchPages } from "@/lib/fetcher";
import { Icon } from "@/components/icons";
import { useLang } from "@/components/lang";
import MachineForm from "@/components/machines/MachineForm";
import { PhotoFrame, ViewToggle } from "@/components/photo-gallery";
import { checkState, compareMachines, matchesMachineGap, spreadsheetCsv, type MachineOrder } from "@/lib/machine-insights";
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Pagination, SearchInput,
  Select, TableSkeleton, useToast,
} from "@/components/ui";
import { canEdit, canManage } from "@/lib/roles";
import { cn, formatDate } from "@/lib/utils";
import { CRITICALITY_FR, FAMILY_FR, MACHINE_FAMILIES, MACHINE_STATUSES, STATUS_FR } from "@/lib/machines";
import AreasCard from "@/components/machines/AreasCard";
import ImportParcModal from "@/components/machines/ImportParcModal";
import { SITE_CODES, isSite } from "@/lib/sites";
import { areaMap, classifyLabel, useMachineAreas } from "@/lib/use-machine-areas";
import type { LocationRow } from "@/lib/types";

interface Props { initial: any[]; total: number; locations: LocationRow[]; role: string; userName: string }

const PAGE_SIZE = 12;

export default function MachinesClient({ initial, total, locations, role }: Props) {
  const { tr, t } = useLang();
  const toast = useToast();
  const [items, setItems] = useState<any[]>(initial);
  const [count, setCount] = useState(total);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [family, setFamily] = useState("");
  const [status, setStatus] = useState("");
  // un lien depuis le tableau de bord (?gap=no_manual) ouvre le registre déjà filtré sur ce qui manque
  const searchParams = useSearchParams();
  const gapParam = searchParams.get("gap");
  const siteParam = searchParams.get("site");
  const [siteFilter, setSiteFilter] = useState(isSite(siteParam) ? siteParam : "");
  const [gap, setGap] = useState(gapParam && ["no_manual", "no_fiche", "no_position", "unclassified", "fiche_draft", "fiche_review", "check_due", "check_overdue", "check_soon", "check_unplanned", "critical"].includes(gapParam) ? gapParam : "");
  const [subsite, setSubsite] = useState<number | "">("");
  const [zone, setZone] = useState<number | "">("");
  const [grouped, setGrouped] = useState(true);
  const [page, setPage] = useState(1);
  const [view, setView] = useState<"list"|"gallery">("list");
  const [order, setOrder] = useState<MachineOrder>("ref");
  const areas = useMachineAreas(undefined, false);
  const byId = areaMap(areas.areas);
  const [formOpen, setFormOpen] = useState(false);
  // l'inventaire du parc arrive d'un tableur : un écran par campagne d'import, pas machine par machine
  const [importOpen, setImportOpen] = useState(false);
  const [peekRef, setPeekRef] = useState("");
  const [deleting, setDeleting] = useState<any | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const editable = canEdit(role as any);
  const manageable = canManage(role as any);

  const load = useCallback(() => {
    setLoading(true); setError("");
    // relire toutes les pages : une réponse porte au plus 500 lignes, un parc de 731 machines s'affiche
    // sinon tronqué — et la recherche passe à côté de ce qui n'a jamais été chargé
    fetchPages("/api/machines", { pageSize: 500 })
      .then(d => {
        setItems(d.items); setCount(d.total); setPeekRef(d.peek_ref ?? "");
        if (d.warning) toast.warning(d.warning);
      })
      .catch(e => setError(String(e?.message ?? e)))
      .finally(() => setLoading(false));
  }, [toast]);

  // le premier rendu vient du serveur : on ne recharge que si l’écran a changé d’état
  const dirty = items.length !== count || count !== initial.length;
  useEffect(() => { if (dirty) load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const gaps = useMemo(() => ({
    no_manual: items.filter(m => !m.manual_count).length,
    no_fiche: items.filter(m => !m.fiche_count).length,
    no_position: items.filter(m => !m.location_id && !m.position).length,
    // le classement est un manquement comme un autre : une machine non classée ne se retrouve pas
    // quand on cherche « tout ce qui est dans le Hall 2 »
    unclassified: items.filter(m => !m.subsite_id || !m.zone_id).length,
  }), [items]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter(m => {
      if (siteFilter && m.site_code !== siteFilter) return false;
      if (family && m.family !== family) return false;
      if (status && m.status !== status) return false;
      if (!matchesMachineGap(m, gap)) return false;
      if (subsite && Number(m.subsite_id) !== Number(subsite)) return false;
      if (zone && Number(m.zone_id) !== Number(zone)) return false;
      if (!needle) return true;
      const [sub, zn] = [byId.get(Number(m.subsite_id))?.name, byId.get(Number(m.zone_id))?.name];
      return [m.ref, m.name, m.manufacturer, m.model, m.serial_number, m.position, m.location_name, sub, zn]
        .filter(Boolean).some(v => String(v).toLowerCase().includes(needle));
    }).sort((a, b) => compareMachines(a, b, order));
  }, [items, q, family, status, gap, subsite, zone, byId, order, siteFilter]);

  /**
   * Le classement demandé : sous-site par sous-site, le « non classé » en dernier pour qu'il saute
   * aux yeux plutôt que de se noyer dans l'ordre alphabétique.
   */
  const groups = useMemo(() => {
    const map = new Map<string, { name: string; rows: any[]; missing: boolean }>();
    for (const m of filtered) {
      const area = byId.get(Number(m.subsite_id));
      // Names can repeat between plants: identity and plant must determine grouping.
      const key = `${m.site_code || ""}:${m.subsite_id || "unclassified"}`;
      const name = area?.name ?? m.subsite_name ?? "non classé";
      if (!map.has(key)) map.set(key, { name: `${name} · ${m.site_code || "—"}`, rows: [], missing: !m.subsite_id });
      map.get(key)!.rows.push(m);
    }
    return [...map.values()].sort((a, b) => Number(a.missing) - Number(b.missing) || a.name.localeCompare(b.name, "fr"));
  }, [filtered, byId]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const ordered = grouped ? groups.flatMap(group => group.rows.map((m, i) => ({ m, group, first: i === 0 }))) : filtered.map(m => ({ m, group: null, first: false }));
  const shown = ordered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const resetFilters = () => { setQ(""); setFamily(""); setStatus(""); setGap(""); setSiteFilter(""); setSubsite(""); setZone(""); setPage(1); };

  const exportFiltered = () => {
    // Snapshot of all filtered rows, within the already-authorized API result, not just one page.
    const headers = ['fleet.exportRef', 'fleet.exportName', 'fleet.exportFamily', 'fleet.exportPlant', 'fleet.exportSubsite', 'fleet.exportZone', 'fleet.exportPosition', 'fleet.exportStatus', 'fleet.exportCriticality', 'fleet.exportLastCheck', 'fleet.inspectionDate', 'fleet.exportManuals', 'fleet.exportSheet'].map(key => t(key));
    const rows = ordered.map(({m}) => [m.ref, m.name, tr(FAMILY_FR[m.family]?.label ?? m.family_fr ?? ''), m.site_code, m.subsite_label, m.zone_label, m.location_label, tr(STATUS_FR[m.status] ?? m.status ?? ''), tr(CRITICALITY_FR[m.criticality] ?? m.criticality ?? ''), m.last_check_at, m.next_check_at, m.manual_count, m.fiche_status]);
    const url = URL.createObjectURL(new Blob([spreadsheetCsv([headers, ...rows])], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'machines-selection.csv'; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const remove = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      const res = await fetchOk(`/api/machines/${deleting.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(String(body.error ?? `Suppression refusée (${res.status})`)); return; }
      toast.success(`${deleting.ref} retirée du parc`, `${body.files_removed ?? 0} document(s) retiré(s) du disque`);
      setDeleting(null); load();
    } catch (e: any) {
      toast.error(tr("Suppression impossible"), String(e?.message ?? e));
    } finally { setDeleteBusy(false); }
  };

  const th = (label: string, cls = "", title?: string) => (
    <th scope="col" title={title} className={cn("px-3 py-2.5 font-bold text-left whitespace-nowrap", cls)}>{label}</th>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 no-print">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">{tr("Parc machines")}</h2>
          <p className="text-[13px] text-slate-500 mt-0.5 max-w-2xl">
            {tr("{n} machine(s) au registre — production, levage, compresseurs, transformateurs. La fiche de sécurité au poste et la checklist se génèrent à partir du manuel joint à chaque machine.", { n: count })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={siteFilter ? `/api/reports/machines?site=${encodeURIComponent(siteFilter)}` : "/api/reports/machines"} rel="noopener" title={tr("Classeur du registre : machines, documents, ce qui reste à faire")}>
            <Button variant="secondary" icon="download">{tr("Registre Excel")}</Button>
          </a>
          {editable ? (
            <Button variant="secondary" icon="upload" onClick={() => setImportOpen(true)} title={tr("Reprendre le tableur de l’inventaire : une ligne par machine, aperçu avant écriture")}>
              {tr("Importer l’inventaire")}
            </Button>
          ) : null}
          {editable ? <Button icon="plus" onClick={() => setFormOpen(true)}>{tr("Enregistrer une machine")}</Button> : null}
        </div>
      </div>

      <div id="machine-register" className="scroll-mt-4 flex flex-wrap items-center justify-between gap-2 pt-3"><h3 className="text-lg font-bold text-slate-900">{t('fleet.register')}</h3><div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" onClick={resetFilters}>{t('fleet.reset')}</Button><Button size="sm" variant="secondary" icon="download" onClick={exportFiltered} disabled={loading || !!error || items.length !== count || !filtered.length} title={t('fleet.exportHint')}>{t('fleet.exportFiltered')}</Button></div></div>
      <Card padded={false} className="overflow-hidden">
        <div className="p-3 flex flex-wrap items-center gap-2 border-b border-slate-100">
          <SearchInput value={q} onChange={v => { setQ(v); setPage(1); }} placeholder={tr("Nom, référence, constructeur, modèle, n° de série, emplacement…")} className="w-full sm:w-80" />
          <Select value={siteFilter} onChange={e => { setSiteFilter(e.target.value); setPage(1); }} className="!w-40" aria-label={t("c.plant")}>
            <option value="">{t("top.all_plants")}</option>
            {SITE_CODES.filter(code => items.some(m => m.site_code === code) || code === siteFilter).map(code => <option key={code} value={code}>{code}</option>)}
          </Select>
          <Select value={family} onChange={e => { setFamily(e.target.value); setPage(1); }} className="!w-52" aria-label={tr("Famille de machine")}>
            <option value="">{tr("Toutes les familles")}</option>
            {MACHINE_FAMILIES.map(f => <option key={f} value={f}>{tr(FAMILY_FR[f]?.label ?? f)}</option>)}
          </Select>
          <Select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} className="!w-44" aria-label={tr("État de la machine")}>
            <option value="">{tr("Tous les états")}</option>
            {MACHINE_STATUSES.map(s => <option key={s} value={s}>{tr(STATUS_FR[s])}</option>)}
          </Select>
          <Select value={subsite} onChange={e => { setSubsite(e.target.value ? Number(e.target.value) : ""); setPage(1); }} className="!w-44" aria-label={tr("Sous-site")}>
            <option value="">{tr("Tous les sous-sites")}</option>
            {areas.subsites.map(a => <option key={a.id} value={a.id}>{a.name}{a.site_code && a.site_code !== "*" ? ` (${a.site_code})` : ""}</option>)}
          </Select>
          <Select value={zone} onChange={e => { setZone(e.target.value ? Number(e.target.value) : ""); setPage(1); }} className="!w-48" aria-label={tr("Zone de process")}>
            <option value="">{tr("Toutes les zones de process")}</option>
            {areas.zones.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
          <Select value={gap} onChange={e => { setGap(e.target.value); setPage(1); }} className="!w-64" aria-label={tr("Manquements du registre")}>
            <option value="">{tr("Sans filtre de manquement")}</option>
            <option value="no_manual">sans manuel joint ({gaps.no_manual})</option>
            <option value="no_fiche">{tr("sans fiche de sécurité ({n})", { n: gaps.no_fiche })}</option>
            <option value="no_position">sans emplacement exact ({gaps.no_position})</option>
            <option value="unclassified">{tr("non classée (sous-site ou zone) ({n})", { n: gaps.unclassified })}</option>
            <option value="fiche_draft">{t('dash.m_fiche_draft')}</option>
            <option value="check_due">{t('dash.m_check_due')}</option>
            <option value="check_overdue">{t('fleet.overdue')}</option>
            <option value="check_soon">{t('fleet.soon')}</option>
            <option value="check_unplanned">{t('fleet.unplanned')}</option>
            <option value="fiche_review">{t('fleet.review')}</option>
            <option value="critical">{t('fleet.critical')}</option>
          </Select>
          <Select value={order} onChange={e => { setOrder(e.target.value as MachineOrder); setPage(1); }} className="!w-56" aria-label={t('fleet.sortLabel')}>
            <option value="ref">{t('fleet.sortRef')}</option><option value="name">{t('fleet.sortName')}</option><option value="next_check">{t('fleet.sortDate')}</option>
          </Select>
          <Button size="sm" variant={grouped ? "primary" : "ghost"} onClick={() => { setGrouped(g => !g); setPage(1); }}
            title={tr("Grouper le registre sous-site par sous-site")}>{grouped ? tr("Groupé par sous-site") : tr("Liste")}</Button>
          <ViewToggle view={view} onChange={v=>{setView(v);setPage(1);}} />
          <Button size="sm" variant="ghost" icon="refresh" onClick={load} loading={loading}>{tr("Recharger")}</Button>
          <span className="ml-auto text-[11.5px] text-slate-500">
            {filtered.length} ligne(s){filtered.length !== count ? ` sur ${count}` : ""}
          </span>
        </div>

        {error ? <ErrorState message={error} onRetry={load} />
          : loading && !items.length ? <TableSkeleton rows={6} cols={7} />
            : !filtered.length ? (
              <EmptyState icon="box"
                title={count ? tr("Aucune machine ne correspond à ces filtres") : tr("Le parc n’est pas encore enregistré")}
                description={count
                  ? tr("Élargissez la recherche, ou rechargez le registre depuis la plante active.")
                  : tr("Enregistrez les machines une par une : nom, famille, plante, emplacement exact, constructeur, modèle, année de 1re installation et état. Joignez ensuite le manuel pour générer la fiche de sécurité et la checklist.")}
                action={editable && !count ? <Button icon="plus" onClick={() => setFormOpen(true)}>{tr("Enregistrer la première machine")}</Button> : undefined}
              />
            ) : (
              view === "gallery" ? <div className="p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
                {shown.map(({m})=><article key={m.id} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm hover:shadow-lg hover:border-brand-200 transition-all">
                  <Link href={`/machines/${m.id}`} className="block"><PhotoFrame src={m.display_photo_id ? `/api/machines/${m.id}/photo?v=${m.display_photo_id}`:null} alt={m.name} kind="machine" className="h-44"/>
                    <div className="p-4"><div className="flex items-start justify-between gap-2"><span className="font-mono text-[11px] font-bold text-brand-700">{m.ref}</span><Badge color={m.status === 'active' ? 'green' : m.status === 'maintenance' ? 'amber' : 'slate'}>{tr(STATUS_FR[m.status] ?? m.status)}</Badge></div>
                      <h3 className="font-extrabold text-slate-900 mt-2 leading-snug min-h-[2.5rem] line-clamp-2 group-hover:text-brand-700">{m.name}</h3>
                      <p className="text-xs text-slate-500 mt-1 truncate">{[m.manufacturer,m.model].filter(Boolean).join(' · ') || '—'}</p>
                      <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 flex items-center gap-2"><Icon name="pin" className="w-4 h-4 text-slate-400 shrink-0"/><span className="truncate">{m.area_label || m.location_label || m.site_code || '—'}</span></div>
                      <div className="border-t border-slate-100 pt-3 mt-3 flex items-center justify-between gap-2"><span className="text-xs text-slate-500">{tr(FAMILY_FR[m.family]?.label ?? m.family_fr ?? m.family)}</span>{m.fiche_status==='validated'?<Badge color="green">{tr('fiche validée')}</Badge>:m.fiche_status==='draft'?<Badge color="amber">{tr('fiche à valider')}</Badge>:<Badge color="slate">{tr('aucune fiche')}</Badge>}</div>
                      <div className="text-xs font-bold text-brand-700 flex items-center gap-1 mt-3">{t('photos.open')} <Icon name="arrowRight" className="w-3.5 h-3.5" /></div>
                    </div></Link></article>)}
              </div> : <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>
                      {th(tr("Référence"), "px-4 sm:px-5")}
                      {th(tr("Machine"))}
                      {th(tr("Famille"), "hidden lg:table-cell")}
                      {th(tr("Classement"), "", "sous-site de la plante · zone de process")}
                      {th(tr("Emplacement exact"))}
                      {th(tr("1re install."), "hidden sm:table-cell")}
                      {th(tr("État"))}
                      {th(t('fleet.inspectionDate'), "hidden lg:table-cell")}
                      {th(tr("Docs"), "hidden sm:table-cell", "documents rattachés · dont manuels")}
                      {th(tr("Fiche"), "hidden md:table-cell")}
                      {th("", "text-right px-4 sm:px-5")}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shown.map(({m, group, first}, index) => (
                      <Fragment key={m.id}>
                      {group && (first || index === 0) && <tr className="bg-slate-50/80"><td colSpan={11} className="px-4 sm:px-5 py-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">{group.name}<span className="ml-2 font-normal normal-case tracking-normal text-slate-400">{group.rows.length} machine(s)</span>{group.missing && gaps.unclassified ? <span className="ml-2 font-normal normal-case tracking-normal text-amber-700">{tr("à rattacher : enregistrez vos sous-sites dans « Emplacements du parc » sous ce tableau")}</span> : null}</td></tr>}
                      <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-4 sm:px-5 py-2.5">
                          <Link href={`/machines/${m.id}`} className="font-mono text-[12px] font-semibold text-brand-700 hover:underline">{m.ref}</Link>
                        </td>
                        <td className="px-3 py-2.5">
                          <Link href={`/machines/${m.id}`} className="font-semibold text-slate-900 hover:underline">{m.name}</Link>
                          <div className="text-[11.5px] text-slate-500">
                            {[m.manufacturer, m.model].filter(Boolean).join(" · ") || "constructeur non renseigné"}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 hidden lg:table-cell text-[12px] text-slate-600">{tr(FAMILY_FR[m.family]?.label ?? m.family_fr)}</td>
                        <td className="px-3 py-2.5 text-[12px]">
                          {(() => {
                            const c = classifyLabel(m, byId);
                            return c.missing
                              ? <span className="text-amber-700 inline-flex items-center gap-1"><Icon name="alert" className="w-3.5 h-3.5" />{c.text}</span>
                              : <span className="text-slate-700">{c.text}</span>;
                          })()}
                        </td>
                        <td className="px-3 py-2.5 text-[12px]">
                          {m.location_label
                            ? <span className="text-slate-700">{m.location_label}</span>
                            : <span className="text-amber-700 inline-flex items-center gap-1"><Icon name="alert" className="w-3.5 h-3.5" />{tr("à préciser")}</span>}
                        </td>
                        <td className="px-3 py-2.5 hidden sm:table-cell tabular-nums text-slate-600">
                          {m.year_installed ?? <span className="text-amber-700">{tr("à saisir")}</span>}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge color={m.status === "active" ? "green" : m.status === "maintenance" ? "amber" : m.status === "retired" ? "slate" : "blue"}>
                            {tr(STATUS_FR[m.status] ?? m.status)}
                          </Badge>
                          {m.criticality === "safety_critical" ? <Badge color="red" className="ml-1">{tr("critique")}</Badge> : null}
                        </td>
                        <td className="px-3 py-2.5 hidden lg:table-cell text-xs tabular-nums">
                          {checkState(m.next_check_at) === 'unplanned' ? <span className="text-amber-700">{t('queue.noDate')}</span> : <span className={checkState(m.next_check_at) === 'overdue' ? 'font-bold text-rose-700' : 'text-slate-700'}>{formatDate(m.next_check_at)}</span>}
                        </td>
                        <td className="px-3 py-2.5 hidden sm:table-cell tabular-nums">
                          <span className={cn(!m.doc_count && "text-red-600 font-semibold")}>{m.doc_count}</span>
                          <span className="text-slate-400"> · </span>
                          <span className={cn(!m.manual_count && "text-red-600 font-semibold")}>{m.manual_count}</span>
                        </td>
                        <td className="px-3 py-2.5 hidden md:table-cell">
                          {m.fiche_status === "validated" ? <Badge color="green">{tr("fiche validée")}</Badge>
                            : m.fiche_status === "draft" ? <Badge color="amber">{tr("fiche à valider")}</Badge>
                              : m.fiche_status === "rejected" ? <Badge color="red">{tr("fiche refusée")}</Badge>
                                : <Badge color="slate">{tr("aucune fiche")}</Badge>}
                        </td>
                        <td className="px-4 sm:px-5 py-2.5 text-right whitespace-nowrap">
                          <Link href={`/machines/${m.id}`} className="inline-flex items-center gap-1 text-[12px] font-semibold text-brand-700 hover:underline">{tr("Dossier")}<Icon name="eye" className="w-3.5 h-3.5" />
                          </Link>
                          {manageable ? (
                            <button className="ml-3 text-[12px] text-slate-400 hover:text-red-600" onClick={() => setDeleting(m)} title={tr("Retirer du parc")}>
                              <Icon name="trash" className="w-3.5 h-3.5" />
                            </button>
                          ) : null}
                        </td>
                      </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        <div className="px-4 py-2.5 border-t border-slate-100 flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500">{tr("Le registre ne déclare personne conforme : il dit ce qui est installé, où, depuis quand, et si le manuel est au dossier.")}</p>
          {grouped && <span className="text-[11px] text-slate-500" title={t('fleet.groupSortHint')}>{tr("{g} sous-site(s) · {m} machine(s) affichée(s)", { g: groups.length, m: shown.length })} · {t('fleet.groupSortHint')}</span>}
          <Pagination page={current} total={filtered.length} limit={PAGE_SIZE} onPage={setPage} />
        </div>
      </Card>

      <AreasCard role={role} canEdit={editable} canManage={manageable} />

      <MachineForm open={formOpen} onClose={() => setFormOpen(false)} locations={locations} role={role}
        peekRef={peekRef} onSaved={() => { load(); areas.reload(); }} />
      <ImportParcModal open={importOpen} onClose={() => setImportOpen(false)} onImported={() => { load(); areas.reload(); }} />
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} busy={deleteBusy}
        title={`Retirer ${deleting?.ref ?? ""} du parc ?`}
        message="Les documents, la fiche de sécurité et la checklist rattachés seront supprimés avec la machine, et les fichiers retirés du disque. La main courante garde la trace de la machine et de sa suppression."
        confirmLabel={tr("Retirer du parc")} />
    </div>
  );
}
