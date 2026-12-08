'use client';
/*
 * L'éditeur de la page au poste : tout ce que l'annexe 5 laisse à la main, avant l'impression.
 *
 * Le gabarit est une feuille que l'on remplit au bureau puis que l'on affiche devant l'opérateur. Le
 * générateur pose ce que le dossier et le manuel contiennent ; cet écran sert à corriger ce que ni
 * l'un ni l'autre ne disent — et à reprendre la figure du manuel comme photo du poste. Ce qui engage
 * la plante (numéros de secours, classification, emplacement) n'est pas éditable ici : cela se
 * corrige à la source, sinon deux pages affichées dans deux ateliers différents diraient deux choses
 * différentes.
 */
import { useCallback, useEffect, useState } from "react";
import { fetchOk } from "@/lib/fetcher";
import { Badge, Button, EmptyState } from "@/components/ui";
import { Icon } from "@/components/icons";
import { DangerPictogram, DANGER_SIGN_KEYS, dangerSignLabel } from "@/components/glyphs";
import { useLang } from "@/components/lang";
import { cn } from "@/lib/utils";

interface Poste {
  hazards: string[]; hazard_signs?: (string | null)[];
  ppeCells: { label: string; sign: string | null; standard: string }[];
  generales: { text: string }[]; particulieres: { text: string }[];
  secours?: { actions: { text: string }[] };
  produits: { name: string; ref: string; hazard: string }[]; produitsNote?: string;
  description?: string; stop_button_at?: string; start_button_at?: string;
  photo?: { doc_id: number; file_name: string; title: string } | null;
  edited?: { at: string; by: string; fields: string[] };
}
interface Doc { id: number; title: string; file_name: string; kind: string; pages: number; mime_type?: string }

const lines = (arr: { text: string }[] | undefined) => (arr ?? []).map(x => x.text).join("\n");
const toLines = (v: string) => v.split(/\r?\n/).map(s => s.trim()).filter(Boolean);

export default function FicheEditor({ machineId, ficheId, onClose, onSaved }: {
  machineId: number; ficheId: number; onClose: () => void; onSaved: () => void;
}) {
  const { t, lang } = useLang();
  const [poste, setPoste] = useState<Poste | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [page, setPage] = useState("1");
  const [manual, setManual] = useState<Doc | null>(null);

  const load = useCallback(async () => {
    setErr("");
    const [f, d] = await Promise.all([
      fetchOk(`/api/machines/${machineId}/fiches/${ficheId}`).then(r => r.json()),
      fetchOk(`/api/machines/${machineId}/documents`).then(r => r.json()).catch(() => ({ items: [] })),
    ]);
    const p: Poste = f?.item?.poste ?? { hazards: [], ppeCells: [], generales: [], particulieres: [], produits: [] };
    setPoste(p);
    const all: Doc[] = d?.items ?? [];
    setDocs(all);
    setManual(all.find(x => x.kind === "manual" && /\.pdf$/i.test(x.file_name ?? "")) ?? null);
  }, [machineId, ficheId]);
  useEffect(() => { void load(); }, [load]);

  if (!poste) {
    return (
      <Shell onClose={onClose} title={t("fe.title")}>
        {err ? <p className="text-[12px] text-red-700">{err}</p> : <EmptyState compact icon="file" title={t("fe.loading")} />}
      </Shell>
    );
  }

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true); setErr("");
    const r = await fetch(`/api/machines/${machineId}/fiches/${ficheId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(String(d?.error ?? `correction refusée (${r.status})`)); return false; }
    setSaved(String(d?.item?.edited?.at ?? ""));
    return true;
  };

  const cells = poste.hazards ?? [];
  const signs = poste.hazard_signs ?? [];
  const setCell = (i: number, v: string) => setPoste({ ...poste, hazards: cells.map((c, j) => (j === i ? v : c)) });
  const setSign = (i: number, v: string) => setPoste({ ...poste, hazard_signs: signs.map((s, j) => (j === i ? (v || null) : s)) });

  const save = async () => {
    const filled = cells.map(c => String(c ?? "").trim());
    const keep: string[] = []; const keepSigns: (string | null)[] = [];
    filled.forEach((h, i) => { if (h && h !== "RAS") { keep.push(h); keepSigns.push(signs[i] ?? null); } });
    const okk = await patch({
      description: poste.description ?? "",
      hazards: keep, hazard_signs: keepSigns,
      ppeCells: (poste.ppeCells ?? []).filter(p => p.label && p.label !== "RAS"),
      generales: toLines(lines(poste.generales)), particulieres: toLines(lines(poste.particulieres)),
      secours_actions: toLines(lines(poste.secours?.actions)),
      stop_button_at: poste.stop_button_at ?? "", start_button_at: poste.start_button_at ?? "",
      photo: poste.photo ?? null,
    });
    if (okk) { onSaved(); await load(); }
  };

  const extract = async () => {
    if (!manual) return;
    setBusy(true); setErr("");
    const r = await fetch(`/api/machines/${machineId}/documents/${manual.id}/figure`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ page: Number(page) }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(String(d?.error ?? `extraction refusée (${r.status})`)); return; }
    const image = d?.item;
    if (!image?.document_id) { setErr(t("fe.figure_missing")); return; }
    // Preserve unsaved edits; select the newly extracted image in this fiche too.
    const selected = { doc_id: Number(image.document_id), file_name: String(image.file_name ?? ""), title: String(image.title ?? "") };
    setDocs(current => [...current, { id: selected.doc_id, title: selected.title, file_name: selected.file_name, kind: "photo", pages: 1 }]);
    setPoste(current => current ? { ...current, photo: selected } : current);
    setSaved(t("fe.figure_selected"));
  };

  const photos = docs.filter(d0 => /\.(png|jpe?g)$/i.test(d0.file_name ?? ""));

  return (
    <Shell onClose={onClose} title={t("fe.title")}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11.5px] text-slate-500">
            {poste.edited ? t("fe.edited", { at: poste.edited.at, by: poste.edited.by }) : t("fe.not_edited")}
          </span>
          <div className="flex items-center gap-2">
            {saved ? <Badge color="green">{saved.slice(0, 16)}</Badge> : null}
            <Button size="sm" icon="check" onClick={save} loading={busy}>{t("fe.save")}</Button>
            <Button size="sm" variant="secondary" onClick={onClose}>{t("fe.close")}</Button>
          </div>
        </div>
      }>
      <p className="text-[12px] text-slate-500 -mt-1">{t("fe.scope")}</p>

      <Field label={t("fe.description")}>
        <textarea className={IN} rows={2} value={poste.description ?? ""}
          onChange={e => setPoste({ ...poste, description: e.target.value })} />
      </Field>

      <Field label={t("fe.hazards")} hint={t("fe.hazards_hint")}>
        <div className="grid sm:grid-cols-2 gap-2">
          {cells.map((c, i) => (
            <div key={i} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 bg-white">
              <span className="w-[26px] shrink-0 pt-1 text-center">
                <DangerPictogram sign={signs[i] ?? null} className="w-[26px] h-[26px]" />
              </span>
              <input className={cn(IN, "flex-1")} value={c ?? ""} onChange={e => setCell(i, e.target.value)} />
              <select className={cn(IN, "w-[132px] shrink-0")} value={signs[i] ?? ""} onChange={e => setSign(i, e.target.value)}>
                <option value="">—</option>
                {DANGER_SIGN_KEYS.map(k => (
                  <option key={k} value={k}>{dangerSignLabel(k)?.iso} · {lang === "en" ? dangerSignLabel(k)?.en : dangerSignLabel(k)?.fr}</option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </Field>

      <Field label={t("fe.epi")} hint={t("fe.epi_hint")}>
        <div className="space-y-1.5">
          {(poste.ppeCells ?? []).map((p, i) => (
            <div key={i} className="flex items-center gap-2">
              <input className={cn(IN, "flex-1")} value={p.label}
                onChange={e => setPoste({ ...poste, ppeCells: poste.ppeCells!.map((q, j) => (j === i ? { ...q, label: e.target.value } : q)) })} />
              <input className={cn(IN, "w-[110px]")} value={p.standard ?? ""} placeholder={t("fe.standard")}
                onChange={e => setPoste({ ...poste, ppeCells: poste.ppeCells!.map((q, j) => (j === i ? { ...q, standard: e.target.value } : q)) })} />
            </div>
          ))}
        </div>
      </Field>

      <div className="grid lg:grid-cols-2 gap-3">
        <Field label={t("fe.generales")}><textarea className={IN} rows={6} value={lines(poste.generales)}
          onChange={e => setPoste({ ...poste, generales: toLines(e.target.value).map(text => ({ text })) })} /></Field>
        <Field label={t("fe.particulieres")}><textarea className={IN} rows={6} value={lines(poste.particulieres)}
          onChange={e => setPoste({ ...poste, particulieres: toLines(e.target.value).map(text => ({ text })) })} /></Field>
      </div>

      <Field label={t("fe.secours")} hint={t("fe.secours_hint")}>
        <textarea className={IN} rows={4} value={lines(poste.secours?.actions)}
          onChange={e => setPoste({ ...poste, secours: { ...(poste.secours ?? { actions: [] }), actions: toLines(e.target.value).map(text => ({ text })) } })} />
      </Field>

      <Field label={t("fe.chemicals")}>
        <p className="text-xs text-slate-600">Produits liés au dossier machine : {(poste.produits ?? []).map(p=>`${p.ref} · ${p.name}`).join(' ; ') || 'aucun'}. Pour modifier les liens, retourner au dossier machine puis régénérer la fiche.</p>
      </Field>

      <div className="grid sm:grid-cols-2 gap-3">
        <Field label={t("fe.stop")}><input className={IN} value={poste.stop_button_at ?? ""}
          onChange={e => setPoste({ ...poste, stop_button_at: e.target.value })} /></Field>
        <Field label={t("fe.start")}><input className={IN} value={poste.start_button_at ?? ""}
          onChange={e => setPoste({ ...poste, start_button_at: e.target.value })} /></Field>
      </div>

      <Field label={t("fe.photo")} hint={t("fe.photo_hint")}>
        <div className="flex flex-wrap items-center gap-2">
          <select className={cn(IN, "max-w-[320px]")} value={poste.photo?.doc_id ?? ""}
            onChange={e => {
              const id = Number(e.target.value);
              const d0 = photos.find(p0 => p0.id === id);
              setPoste({ ...poste, photo: d0 ? { doc_id: d0.id, file_name: d0.file_name, title: d0.title } : null });
            }}>
            <option value="">{t("fe.photo_none")}</option>
            {photos.map(p0 => <option key={p0.id} value={p0.id}>{p0.title || p0.file_name}</option>)}
          </select>
          {poste.photo ? (
            <a className="text-[11.5px] font-bold text-brand-700 hover:underline"
              href={`/api/machines/${machineId}/documents/${poste.photo.doc_id}`} target="_blank" rel="noreferrer">
              {t("fe.photo_see")}
            </a>
          ) : null}
        </div>
        {manual ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 ring-1 ring-slate-200 p-2">
            <Icon name="book" className="w-4 h-4 text-slate-500" />
            <span className="text-[11.5px] text-slate-600 min-w-0 truncate max-w-[260px]">
              {t("fe.from_manual", { title: manual.title || manual.file_name, pages: manual.pages || "?" })}
            </span>
            <input className={cn(IN, "w-[64px] text-center")} value={page} onChange={e => setPage(e.target.value.replace(/\D/g, "").slice(0, 4))} />
            <Button size="sm" variant="secondary" onClick={extract} loading={busy}>{t("fe.extract")}</Button>
          </div>
        ) : <p className="mt-2 text-[11.5px] text-slate-500">{t("fe.no_manual")}</p>}
      </Field>

      {err ? <p className="text-[12px] text-red-700">{err}</p> : null}
      <p className="text-[11.5px] text-slate-500">
        {t("fe.print")}: <a className="font-bold text-brand-700 hover:underline"
          href={`/api/machines/${machineId}/fiches/${ficheId}/export?fmt=xlsx&gabarit=poste`} target="_blank" rel="noreferrer">{t("fe.xlsx_first")}</a>
        {" · "}<a className="font-bold text-brand-700 hover:underline"
          href={`/api/machines/${machineId}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste`} target="_blank" rel="noreferrer">PDF</a><br />
        {t("fe.xlsx_help")}
      </p>
    </Shell>
  );
}

const IN = "h-8 px-2 py-1 rounded-md border border-slate-300 bg-white text-[12.5px] outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</span>
      {hint ? <span className="block text-[11px] text-slate-400 mb-1">{hint}</span> : <span className="block h-1" />}
      {children}
    </label>
  );
}

function Shell({ title, children, onClose, footer }: { title: string; children: React.ReactNode; onClose: () => void; footer?: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-navy-950/40 p-3 sm:p-6 overflow-y-auto" onMouseDown={onClose}>
      <div className="w-full max-w-3xl bg-white rounded-xl shadow-xl ring-1 ring-slate-200" onMouseDown={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
          <h3 className="text-[14px] font-extrabold text-slate-900">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="fermer"><Icon name="x" className="w-4 h-4" /></button>
        </div>
        <div className="p-4 space-y-3 max-h-[70vh] overflow-y-auto">{children}</div>
        {footer ? <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 rounded-b-xl">{footer}</div> : null}
      </div>
    </div>
  );
}
