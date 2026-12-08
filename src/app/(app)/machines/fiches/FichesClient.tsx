'use client';
/*
 * Les fiches de sécurité au poste, vues d'ensemble. La liste se lit sur le même périmètre que le
 * registre — un compte planté sur WTNSB ne voit que WTNSB — et elle est ordonnée par ce qui reste à
 * faire : une fiche renvoyée, puis une fiche à valider, puis une machine sans fiche, puis ce qui est
 * affiché. Un A4 validé n'a plus besoin de personne ; les trois autres si.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchOk } from "@/lib/fetcher";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, TableSkeleton } from "@/components/ui";
import { useLang } from "@/components/lang";
import { cn } from "@/lib/utils";
import { familyLabel } from "@/lib/machines";
import FicheEditor from "./FicheEditor";

interface Row {
  id: number; ref: string; name: string; site_code: string; family: string;
  subsite_name: string | null; zone_name: string | null; position: string | null;
  manual_count: number; fiche_id: number | null; version: string | null; fiche_status: string | null;
  coverage: number | null; engine: string | null; created_at: string | null; reviewed_at: string | null;
  reviewed_by: string | null;
}
interface Summary { total: number; validated: number; draft: number; rejected: number; none: number; sites: string[] }
type Filter = "tout" | "a_valider" | "validees" | "sans_fiche";

export default function FichesClient({ initial, summary: s0 }: { initial: Row[]; summary: Summary }) {
  const { t } = useLang();
  const [rows, setRows] = useState<Row[]>(initial);
  const [summary, setSummary] = useState<Summary>(s0);
  const [filter, setFilter] = useState<Filter>("tout");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  /* la fiche en cours de correction : { machine, fiche } — l\u2019éditeur lit et écrit la sienne, jamais la dernière venue */
  const [editing, setEditing] = useState<{ machine: number; fiche: number } | null>(null);

  const load = useCallback(() => {
    setLoading(true); setError("");
    fetchOk("/api/machine-park?vue=fiches")
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`lecture du parc refusée (${r.status})`))))
      .then(d => { setRows(d.items ?? []); setSummary(d.summary ?? s0); })
      .catch(e => setError(String(e?.message ?? e)))
      .finally(() => setLoading(false));
  }, [s0]);
  useEffect(load, [load]);

  const shown = useMemo(() => rows.filter(r =>
    filter === "tout" ? true
      : filter === "validees" ? r.fiche_status === "validated"
      : filter === "sans_fiche" ? !r.fiche_id
      : !!r.fiche_id && r.fiche_status !== "validated"
  ), [rows, filter]);

  const chips: [Filter, string, number][] = [
    ["tout", t("c.all"), summary.total],
    ["a_valider", t("mx.sheet_draft"), summary.draft + summary.rejected],
    ["sans_fiche", t("mx.sheet_none"), summary.none],
    ["validees", t("mx.sheet_validated"), summary.validated],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">{t("mx.fiches_h")}</h2>
          <p className="text-[13px] text-slate-500 mt-0.5 max-w-2xl">{t("mx.fiches_sub")}</p>
          <p className="text-[11.5px] text-slate-400 mt-1.5">
            {t("mx.sum_fiches", { total: summary.total, ok: summary.validated, draft: summary.draft, none: summary.none })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/machines"><Button variant="secondary" size="sm" icon="settings">{t("nav.machines_reg")}</Button></Link>
          <Button size="sm" variant="ghost" icon="refresh" onClick={load} loading={loading}>{t("c.reload")}</Button>
        </div>
      </div>

      {error ? <ErrorState message={error} onRetry={load} /> : null}

      <Card padded={false} className="overflow-hidden">
        <div className="p-3 flex flex-wrap items-center gap-1.5 border-b border-slate-100">
          {chips.map(([key, label, n]) => (
            <button key={key} onClick={() => setFilter(key)}
              className={cn("h-7 px-2.5 rounded-lg text-[11.5px] font-bold transition-colors",
                filter === key ? "bg-brand-600 text-white" : "text-slate-500 hover:bg-slate-100")}>
              {label} <span className={cn("ml-1 font-mono", filter === key ? "text-white/80" : "text-slate-400")}>{n}</span>
            </button>
          ))}
          <span className="ml-auto text-[11.5px] text-slate-500">{t("mx.count", { n: shown.length })}</span>
        </div>

        {loading && !rows.length ? <TableSkeleton rows={8} cols={6} /> : shown.length === 0 ? (
          <EmptyState compact icon="file" title={t("mx.fiches_none")} description={t("mx.fiches_none_sub")}
            action={<Link href="/machines"><Button size="sm" icon="plus">{t("m.new")}</Button></Link>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="bg-slate-50/80 text-slate-500">
                <tr className="[&>th]:px-3 [&>th]:py-2.5 [&>th]:text-left [&>th]:font-bold [&>th]:whitespace-nowrap">
                  <th scope="col">{t("mx.col_machine")}</th>
                  <th scope="col">{t("mx.col_site")}</th>
                  <th scope="col">{t("mx.col_place")}</th>
                  <th scope="col">{t("mx.col_version")}</th>
                  <th scope="col">{t("mx.col_statut")}</th>
                  <th scope="col">{t("mx.col_date")}</th>
                  <th scope="col" className="text-right">{t("mx.todo")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map(r => {
                  const status = !r.fiche_id ? "none" : r.fiche_status === "validated" ? "validated" : r.fiche_status === "rejected" ? "rejected" : "draft";
                  const place = [r.subsite_name, r.zone_name].filter(Boolean).join(" · ") || "—";
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2">
                        <Link href={`/machines/${r.id}`} className="flex items-start gap-2 group">
                          <span className="font-mono text-[11px] font-bold text-brand-700 shrink-0 pt-0.5">{r.ref}</span>
                          <span className="min-w-0">
                            <span className="block font-semibold text-slate-800 group-hover:underline">{r.name}</span>
                            <span className="block text-[11px] text-slate-400">{familyLabel(r.family)}</span>
                          </span>
                        </Link>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11.5px] text-slate-600">{r.site_code}</td>
                      <td className="px-3 py-2 text-slate-600">
                        <span className="block truncate max-w-[190px]">{place}</span>
                        {r.position ? <span className="block text-[11px] text-slate-400 truncate max-w-[190px]">{r.position}</span> : null}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11.5px] text-slate-600">{r.version ?? "—"}</td>
                      <td className="px-3 py-2">
                        <Badge color={status === "validated" ? "green" : status === "none" ? "slate" : status === "rejected" ? "red" : "amber"}>
                          {t(status === "validated" ? "mx.sheet_validated" : status === "rejected" ? "mx.sheet_rejected" : status === "none" ? "mx.sheet_none" : "mx.sheet_draft")}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-[11.5px] text-slate-500 whitespace-nowrap">
                        {(r.reviewed_at ?? r.created_at ?? "").slice(0, 10) || "—"}
                        {r.reviewed_by ? <span className="block text-slate-400">{r.reviewed_by}</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {r.fiche_id ? (
                          <span className="inline-flex items-center gap-3">
                            {status === "draft" || status === "rejected" ? (
                              <button type="button" onClick={() => setEditing({ machine: r.id, fiche: r.fiche_id! })}
                                title={t("fe.title")}
                                className="inline-flex items-center gap-1 text-[11.5px] font-bold text-slate-600 hover:text-brand-700 hover:underline">
                                <Icon name="edit" className="w-3.5 h-3.5" />{t("fe.edit_btn")}
                              </button>
                            ) : null}
                            <a href={`/api/machines/${r.id}/fiches/${r.fiche_id}/export?fmt=xlsx&gabarit=poste`} rel="noopener"
                              title={t("fe.xlsx_title")}
                              className="inline-flex items-center gap-1 text-[11.5px] font-bold text-brand-700 hover:underline">
                              <Icon name="download" className="w-3.5 h-3.5" />{t("fe.xlsx_first")}
                            </a>
                          </span>
                        ) : (
                          <Link href={`/machines/${r.id}`} className="inline-flex items-center gap-1 text-[11.5px] font-bold text-amber-700 hover:underline">
                            <Icon name="alert" className="w-3.5 h-3.5" />
                            {r.manual_count ? t("mx.generate") : t("mx.need_manual")}
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editing ? (
        <FicheEditor machineId={editing.machine} ficheId={editing.fiche}
          onClose={() => setEditing(null)} onSaved={() => void load()} />
      ) : null}
    </div>
  );
}
