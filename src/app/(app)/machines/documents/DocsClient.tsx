'use client';
/*
 * Les pièces jointes du parc, vues d'ensemble. Ce que la fiche au poste sait dire dépend de ce qui est
 * ici : un manuel lu (pages et caractères comptés) alimente la génération, une pièce jointe sans texte
 * ne l'alimente pas. L'écran est en lecture seule — on joint un document sur le dossier de la machine,
 * jamais depuis une liste de tout le parc, pour que le rattachement reste un choix explicite.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchOk } from "@/lib/fetcher";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, EmptyState, ErrorState, Select, TableSkeleton } from "@/components/ui";
import { useLang } from "@/components/lang";
import { DOC_KIND_FR, MACHINE_DOC_KINDS } from "@/lib/machines";
import { formatQty } from "@/lib/utils";

interface Row {
  id: number; machine_id: number; kind: string; title: string; version: string | null; issuer: string | null;
  language: string | null; file_name: string; mime_type: string | null; size: number | null;
  pages: number | null; text_chars: number | null; status: string; uploaded_by: string | null; created_at: string;
  ref: string; name: string; site_code: string;
}
interface Summary { total: number; manual: number; read: number; machines: number; noManual: number }

export default function DocsClient({ initial, summary: s0 }: { initial: Row[]; summary: Summary }) {
  const { t, lang } = useLang();
  const [rows, setRows] = useState<Row[]>(initial);
  const [summary, setSummary] = useState<Summary>(s0);
  const [kind, setKind] = useState("");
  const [onlyNoManual, setOnlyNoManual] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setLoading(true); setError("");
    const q = new URLSearchParams({ vue: "documents" });
    if (kind) q.set("type", kind);
    if (onlyNoManual) q.set("sans_manuel", "1");
    fetchOk(`/api/machine-park?${q.toString()}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`lecture des documents refusée (${r.status})`))))
      .then(d => { setRows(d.items ?? []); setSummary(d.summary ?? s0); })
      .catch(e => setError(String(e?.message ?? e)))
      .finally(() => setLoading(false));
  }, [kind, onlyNoManual, s0]);
  useEffect(load, [load]);

  const kindLabel = (k: string) => t(`mdk.${k}`);
  const analysed = useMemo(() => rows.filter(r => Number(r.text_chars ?? 0) > 0).length, [rows]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">{t("mx.docs_h")}</h2>
          <p className="text-[13px] text-slate-500 mt-0.5 max-w-2xl">{t("mx.docs_sub")}</p>
          <p className="text-[11.5px] text-slate-400 mt-1.5">
            {t("mx.sum_docs", { total: summary.total, manual: summary.manual, noManual: summary.noManual })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/machines/fiches"><Button variant="secondary" size="sm" icon="file">{t("nav.machines_fiches")}</Button></Link>
          <Button size="sm" variant="ghost" icon="refresh" onClick={load} loading={loading}>{t("c.reload")}</Button>
        </div>
      </div>

      {error ? <ErrorState message={error} onRetry={load} /> : null}

      <Card padded={false} className="overflow-hidden">
        <div className="p-3 flex flex-wrap items-center gap-2 border-b border-slate-100">
          <Select value={kind} onChange={e => setKind(e.target.value)} className="w-64" aria-label={t("mx.col_kind")}>
            <option value="">{t("c.all")} — {t("mx.col_kind").toLowerCase()}</option>
            {MACHINE_DOC_KINDS.map(k => <option key={k} value={k}>{kindLabel(k)}</option>)}
          </Select>
          <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-600 cursor-pointer select-none">
            <input type="checkbox" checked={onlyNoManual} onChange={e => setOnlyNoManual(e.target.checked)}
              className="w-3.5 h-3.5 rounded border-slate-300 text-brand-600" />
            {t("mx.docs_only")}
          </label>
          <span className="ml-auto text-[11.5px] text-slate-500">
            {t("mx.count", { n: rows.length })} · {t("mx.read")} {analysed}
          </span>
        </div>

        {loading && !rows.length ? <TableSkeleton rows={8} cols={6} /> : rows.length === 0 ? (
          <EmptyState compact icon="book" title={t("mx.docs_none")} description={t("mx.docs_none_sub")}
            action={<Link href="/machines"><Button size="sm" icon="settings">{t("nav.machines_reg")}</Button></Link>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="bg-slate-50/80 text-slate-500">
                <tr className="[&>th]:px-3 [&>th]:py-2.5 [&>th]:text-left [&>th]:font-bold [&>th]:whitespace-nowrap">
                  <th scope="col">{t("mx.col_machine")}</th>
                  <th scope="col">{t("mx.col_kind")}</th>
                  <th scope="col">{t("mx.col_document")}</th>
                  <th scope="col">{t("mx.col_taille")}</th>
                  <th scope="col">{t("mx.col_date")}</th>
                  <th scope="col" className="text-right">·</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(d => {
                  const canRead = Number(d.text_chars ?? 0) > 0;
                  return (
                    <tr key={d.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2">
                        <Link href={`/machines/${d.machine_id}`} className="group">
                          <span className="font-mono text-[11px] font-bold text-brand-700 group-hover:underline">{d.ref}</span>
                          <span className="block text-[11.5px] text-slate-500">{d.name}</span>
                        </Link>
                      </td>
                      <td className="px-3 py-2">
                        <Badge color={canRead ? "blue" : "slate"}>{kindLabel(d.kind)}</Badge>
                        {d.version ? <span className="ml-1.5 font-mono text-[10.5px] text-slate-400">v{d.version}</span> : null}
                      </td>
                      <td className="px-3 py-2">
                        <span className="block font-semibold text-slate-700 truncate max-w-[280px]">{d.title}</span>
                        <span className="block text-[11px] text-slate-400 truncate max-w-[280px]">
                          {d.file_name}{d.issuer ? ` · ${d.issuer}` : ""} · {d.language ?? lang}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[11.5px] whitespace-nowrap">
                        <span className={canRead ? "text-emerald-700 font-semibold" : "text-slate-400"}>
                          {d.pages ? `${d.pages} p.` : "—"} · {formatQty(Number(d.text_chars ?? 0))}
                        </span>
                        <span className="block text-slate-400">{Math.max(1, Math.round(Number(d.size ?? 0) / 1024))} {t("mx.kb")}</span>
                      </td>
                      <td className="px-3 py-2 text-[11.5px] text-slate-500 whitespace-nowrap">
                        {String(d.created_at ?? "").slice(0, 10)}
                        {d.uploaded_by ? <span className="block text-slate-400">{d.uploaded_by}</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <a href={`/api/machines/${d.machine_id}/documents/${d.id}?download=1`} rel="noopener" title={`${d.file_name} — ${DOC_KIND_FR[d.kind]?.label ?? ""}`}
                          className="inline-flex items-center gap-1 text-[11.5px] font-bold text-brand-700 hover:underline">
                          <Icon name="download" className="w-3.5 h-3.5" />{t("c.open")}
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <p className="text-[11.5px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Icon name="info" className="w-3.5 h-3.5 text-slate-400" />
        {t("mx.print_hint")} · {t("mx.lang_hint", { lang: lang.toUpperCase() })}
      </p>
    </div>
  );
}
