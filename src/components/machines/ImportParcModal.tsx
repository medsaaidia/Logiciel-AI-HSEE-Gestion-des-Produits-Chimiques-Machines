'use client';
/*
 * Module 1 — import de l'inventaire existant des équipements (classeur Excel).
 *
 * Deux temps, et c'est le premier qui compte : le tableur est d'abord **vérifié**, jamais avalé.
 * L'aperçu dit ce que le serveur a compris (colonnes reconnues, colonnes ignorées), ce qu'il ferait
 * (créer / compléter / laisser dehors) et, ligne par ligne, ce qui cloche. On n'importe dans un
 * document affiché au poste de travail qu'après avoir lu cette liste.
 *
 * Le bouton « vérifier » et le bouton « importer » envoient le même fichier : rien n'est conservé
 * entre les deux, donc pas de plan périmé qui écrirait des données d'une version antérieure du
 * tableur.
 */
import { useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { useLang } from "@/components/lang";
import { Badge, Button, Checkbox, Field, Modal, Select, useToast } from "@/components/ui";
import { timeoutSignal } from "@/lib/fetcher";
import { SITE_CODES, SITE_META, boundSite, isSiteVisible } from "@/lib/sites";

interface Props { open: boolean; onClose: () => void; onImported: () => void }

const fmt = (n: unknown) => String(Number(n ?? 0));

export default function ImportParcModal({ open, onClose, onImported }: Props) {
  const { tr } = useLang();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [site, setSite] = useState(boundSite() ?? "WTNSB");
  const [onExisting, setOnExisting] = useState("update");
  const [onProblem, setOnProblem] = useState("block");
  const [busy, setBusy] = useState<"check" | "run" | "">("");
  const [err, setErr] = useState("");
  const [plan, setPlan] = useState<any | null>(null);
  const [done, setDone] = useState<any | null>(null);
  // le classeur de l'établissement est rarement d'une seule feuille ; l'attribuer reste un choix de l'opérateur
  const [allSheets, setAllSheets] = useState(false);
  const [assign, setAssign] = useState<Record<string, string>>({});

  const reset = () => { setFile(null); setPlan(null); setDone(null); setErr(""); setAssign({}); };
  const send = async (mode: "check" | "run") => {
    if (!file) { toast.error(tr("Choisissez d'abord le classeur de l'inventaire.")); return; }
    setBusy(mode); setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file); fd.append("site", site);
      fd.append("dry_run", mode === "check" ? "1" : "0");
      fd.append("on_existing", onExisting); fd.append("on_problem", onProblem);
      // le plan est renvoyé tel quel : la feuille (si elle est une) et la ligne d'en-têtes, pour que
      // la seconde passe relise exactement le même classeur que l'aperçu — pas une relecture approximative
      if (allSheets || plan?.all_sheets) fd.append("feuilles", "toutes");
      if (plan?.feuille_unique) fd.append("sheet", plan.feuille_unique);
      if (plan?.header_row) fd.append("header_row", String(plan.header_row));
      const cols = Object.entries(assign).filter(([, k]) => k);
      if (cols.length) fd.append("colonnes", JSON.stringify(Object.fromEntries(cols)));
      const res = await fetch("/api/machines/import", { method: "POST", body: fd, signal: timeoutSignal(180000) });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok) { const msg = String(body.error ?? `Import refusé (${res.status})`); setErr(msg); toast.error(msg); return; }
      if (mode === "check") { setPlan(body.item); setDone(null); }
      else {
        setDone(body.item); setPlan(null);
        toast.success(`${fmt(body.item.create)} ${tr("machine(s) créée(s),")} ${fmt(body.item.update)} ${tr("complétée(s)")}`);
        onImported();
      }
    } catch (e: any) {
      const msg = String(e?.message ?? e); setErr(msg); toast.error(tr("Import impossible"), msg);
    } finally { setBusy(""); }
  };

  const problems: any[] = plan?.problems ?? [];
  const bloquants = problems.filter(p => p.level === "blocant");
  const alerts = problems.filter(p => p.level !== "blocant");

  return (
    <Modal open={open} onClose={() => { reset(); onClose(); }} size="xl"
      title={tr("Importer l’inventaire des équipements")}
      subtitle={tr("Le tableur que l’établissement tient déjà, repris une fois pour que le parc soit complet dans la plateforme.")}
      footer={<>
        {err ? <span className="text-[11px] text-red-600 mr-auto max-w-[54%]">{err}</span> : null}
        <a className="text-[11.5px] font-semibold text-brand-700 hover:underline mr-auto" href="/api/machines/import?fmt=xlsx" download>
          <Icon name="download" className="w-3.5 h-3.5 inline -mt-0.5" /> {tr("Gabarit de la plateforme (.xlsx)")}
        </a>
        {done ? <Button variant="secondary" onClick={() => { reset(); onClose(); }}>{tr("Fermer")}</Button>
          : plan ? <>
            <Button variant="secondary" onClick={() => setPlan(null)}>{tr("Recommencer")}</Button>
            <Button onClick={() => void send("run")} loading={busy === "run"} icon="upload"
              disabled={!plan.create && !plan.update}>
              {tr("Importer")} {plan.create + plan.update ? `(${plan.create + plan.update})` : ""}
            </Button>
          </> : <>
            <Button variant="secondary" onClick={() => { reset(); onClose(); }}>{tr("Annuler")}</Button>
            <Button onClick={() => void send("check")} loading={busy === "check"} icon="eye" disabled={!file}>
              {tr("Vérifier le tableur")}
            </Button>
          </>}
      </>}>
      {done ? (
        <div className="space-y-3 mt-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
            <p className="text-[13px] font-bold text-emerald-800 flex items-center gap-1.5">
              <Icon name="check" className="w-4 h-4" /> {tr("Import terminé — le registre a été écrit en une seule fois")}
            </p>
            <p className="text-[12px] text-emerald-900/80 mt-1">
              {fmt(done.create)} {tr("créée(s)")} · {fmt(done.update)} {tr("complétée(s)")} · {fmt(done.skip)} {tr("laissée(s) dehors")} · {fmt(done.blocked)} {tr("problème(s) signalé(s)")}
            </p>
            <p className="text-[11.5px] text-emerald-900/70 mt-1.5">
              {tr("Feuille")} « {done.sheet} », {fmt(done.columns_mapped)} {tr("colonnes reconnues sur")} {fmt((done.columns_mapped ?? 0) + (done.columns_unmapped?.length ?? 0))}.
              {(done.per_sheet?.length ?? 0) > 1 ? ` ${tr("Feuille par feuille")} : ${done.per_sheet.map((f: any) => `« ${f.sheet} » ${fmt(f.rows)}`).join(", ")}.` : ""}
              {done.overridden?.length ? ` ${tr("Colonne(s) attribuée(s) à l’ordre")} : ${done.overridden.map((o: any) => `${o.letter} → ${o.key}`).join(", ")}.` : ""}
              {done.columns_unmapped?.length ? ` ${tr("Non reprises :")} ${done.columns_unmapped.map((c: any) => c.header).join(", ")}.` : ""}
            </p>
          </div>
          {done.refs_created?.length ? (
            <div className="text-[11.5px] text-slate-600">
              <span className="font-semibold">{tr("Références entrées au parc")} :</span>{" "}
              {done.refs_created.slice(0, 24).join(", ")}{done.refs_created.length > 24 ? ` … (+${done.refs_created.length - 24})` : ""}
            </div>
          ) : null}
          <p className="text-[11.5px] text-slate-500">
            {tr("Aucune machine n’a été supprimée et aucune case déjà remplie n’a été effacée. Les fiches de sécurité ne se sont pas générées : c’est un geste contrôlé, machine par machine.")}
          </p>
        </div>
      ) : plan ? (
        <div className="space-y-3 mt-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[[tr("Lignes lues"), plan.rows_read, "slate"], [tr("À créer"), plan.create, "green"],
              [tr("À compléter"), plan.update, "brand"], [tr("Bloquées"), plan.blocked, plan.blocked ? "red" : "slate"]].map(([lab, v, c]: any) => (
                <div key={lab} className="rounded-xl border border-slate-200 p-2.5">
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">{lab}</p>
                  <p className="text-[19px] font-bold text-slate-800 leading-tight">{fmt(v)}</p>
                  <span className="mt-1.5 block h-1 w-8 rounded-full" data-tone={c} />
                </div>
              ))}
          </div>

          <div className="text-[11.5px] text-slate-600 space-y-1">
            <p><span className="font-semibold">{tr("Feuille")} :</span> « {plan.sheet} »{plan.sheets?.length > 1 ? ` — ${plan.sheets.join(", ")}` : ""} · {tr("ligne d’en-têtes")} {plan.header_row}
              {(plan.named_by_order ?? []).length ? ` · ${tr("nommée d’après l’ordre")} : ${plan.named_by_order.map((x: any) => `${x.sheet} (${fmt(x.rows)})`).join(", ")}` : ""}
            </p>
            <p>
              <span className="font-semibold">{tr("Colonnes reconnues")} :</span>{" "}
              {(plan.mapped ?? []).map((m: any) => m.fr).join(" · ") || tr("aucune")}
            </p>
            {(plan.per_sheet?.length ?? 0) > 1 ? (
              <p>
                <span className="font-semibold">{tr("Feuille par feuille")} :</span>{" "}
                {plan.per_sheet.map((f: any) => `« ${f.sheet} » ${fmt(f.rows)} ${tr("ligne(s)")}${f.repeated_headers ? ` · ${fmt(f.repeated_headers)} ${tr("en-têtes de section ignorés")}` : ""}${f.inherited_positions ? ` · ${fmt(f.inherited_positions)} ${tr("places d’emplacement reprises du nom du bloc")}` : ""}`).join(", ")}
              </p>
            ) : null}
            {plan.overridden?.length ? (
              <p>
                <span className="font-semibold">{tr("Colonne(s) attribuée(s) à l’ordre")} :</span>{" "}
                {plan.overridden.map((o: any) => `${o.letter} → ${o.key}`).join(", ")}
              </p>
            ) : null}
            {plan.colonnes_absentes?.length ? (
              <p className="text-slate-600">
                <span className="font-semibold">{tr("Colonne(s) du gabarit absentes du tableur")} :</span>{" "}
                {plan.colonnes_absentes.map((c: any) => `« ${c.fr} »`).join(", ")} — {tr("les machines concernées prennent la valeur par défaut du référentiel et restent à classer à la main, ici ou feuille par feuille.")}
              </p>
            ) : null}
            {plan.ignored_overrides?.length ? (
              <p className="text-amber-800">
                <span className="font-semibold">{tr("Ordre non pris")} :</span>{" "}
                {plan.ignored_overrides.map((o: any) => `${o.sheet} · ${o.letter} → ${o.key} (${tr("la colonne porte déjà")} ${o.held_by})`).join(", ")}
              </p>
            ) : null}
            {plan.skipped_sheets?.length ? (
              <p className="text-slate-500">
                <span className="font-semibold">{tr("Feuilles laissées de côté")} :</span>{" "}
                {plan.skipped_sheets.map((x: any) => `« ${x.sheet} » (${x.reason})`).join(", ")}
              </p>
            ) : null}
            {plan.unmapped?.length ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5 space-y-2">
                <p className="text-[11.5px] text-amber-800">
                  <span className="font-semibold">{tr("Colonne(s) ignorée(s)")} :</span>{" "}
                  {plan.unmapped.map((u: any) => `« ${u.letter ? `${u.letter} · ` : ""}${u.header} »`).join(", ")} — {tr("rien de ce qu’elles contiennent n’est écrit ; renommez-les comme le gabarit si elles portent une donnée utile.")}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {plan.unmapped.map((u: any) => {
                    const col = u.letter ?? String(u.column);
                    return (
                      <Field key={col} label={`${tr("Colonne")} ${col} — ${String(u.header).slice(0, 34)}`}>
                        <Select value={assign[col] ?? ""} onChange={e => setAssign({ ...assign, [col]: e.target.value })}>
                          <option value="">{tr("laisser de côté")}</option>
                          {(plan.champs ?? []).map((c: any) => <option key={c.key} value={c.key}>{c.fr}</option>)}
                        </Select>
                      </Field>
                    );
                  })}
                </div>
                <p className="text-[11px] text-amber-800">{tr("Après attribution, relancez « Vérifier » : l’aperçu se refait sur vos colonnes.")}</p>
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={tr("Si la référence existe déjà au dossier")}>
              <Select value={onExisting} onChange={e => setOnExisting(e.target.value)}>
                <option value="update">{tr("compléter la fiche existante (sans rien effacer)")}</option>
                <option value="skip">{tr("passer la ligne")}</option>
                <option value="error">{tr("signaler et ne pas importer")}</option>
              </Select>
            </Field>
            <Field label={tr("Si une ligne pose problème")}>
              <Select value={onProblem} onChange={e => setOnProblem(e.target.value)}>
                <option value="block">{tr("ne pas importer la ligne")}</option>
                <option value="loose">{tr("importer en abandonnant le champ fautif")}</option>
              </Select>
            </Field>
          </div>

          {bloquants.length ? (
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-2.5">
              <p className="text-[12px] font-bold text-red-800">{tr("À corriger avant import")} — {bloquants.length}</p>
              <ul className="mt-1 space-y-0.5 text-[11.5px] text-red-900 max-h-40 overflow-auto">
                {bloquants.slice(0, 60).map((p, i) => <li key={i}>· {p.sheet ? `${p.sheet} ! ` : ""}{tr("ligne")} {p.ligne ?? p.line} : {p.message}</li>)}
              </ul>
            </div>
          ) : null}
          {alerts.length ? (
            <details className="text-[11.5px] text-amber-900">
              <summary className="cursor-pointer select-none font-semibold">
                {tr("À savoir")} — {alerts.length} {tr("avertissement(s) : la ligne est importée, le champ signalé reste à reprendre")}
              </summary>
              <ul className="mt-1 space-y-0.5 max-h-52 overflow-auto">
                {alerts.slice(0, 120).map((p, i) => <li key={i}>· {p.sheet ? `${p.sheet} ! ` : ""}{tr("ligne")} {p.ligne ?? p.line} : {p.message}</li>)}
              </ul>
            </details>
          ) : null}

          <div className="overflow-auto rounded-xl border border-slate-200">
            <table className="w-full text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500">
                <tr>{[tr("Ligne"), tr("Action"), tr("Référence"), tr("Machine"), tr("Ce qui est signalé")].map(h => (
                  <th scope="col" key={h} className="text-left font-semibold px-2 py-1.5 whitespace-nowrap">{h}</th>))}
                </tr>
              </thead>
              <tbody>
                {(plan.apercu ?? []).map((r: any) => (
                  <tr key={`${r.feuille ?? ""}-${r.ligne}`} className="border-t border-slate-100 align-top">
                    <td className="px-2 py-1.5 text-slate-400 whitespace-nowrap">{r.feuille ? `${r.feuille} ! ` : ""}{r.ligne}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      <Badge color={r.action === "create" ? "green" : r.action === "update" ? "brand" : "slate"}>
                        {r.action === "create" ? tr("créer") : r.action === "update" ? tr("compléter") : tr("passer")}
                      </Badge>
                    </td>
                    <td className="px-2 py-1.5 font-mono whitespace-nowrap">{r.ref || "—"}</td>
                    <td className="px-2 py-1.5">{r.nom}</td>
                    <td className="px-2 py-1.5 text-amber-800">{(r.warnings ?? []).join(" · ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {plan.tronque ? <p className="px-2 py-1.5 text-[11px] text-slate-400 border-t border-slate-100">
              {tr("Aperçu tronqué : les")} {fmt(plan.rows_read)} {tr("lignes seront traitées à l’import.")}
            </p> : null}
          </div>
        </div>
      ) : (
        <div className="space-y-3 mt-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-[12px] text-slate-600 space-y-1">
            <p className="font-semibold text-slate-700">{tr("Comment ça se passe")}</p>
            <p>· {tr("une ligne par machine, vos colonnes telles quelles — la plateforme reconnaît les en-têtes et vous montre ce qu’elle a compris ;")}</p>
            <p>· {tr("une référence déjà au dossier est complétée, jamais vidée ; une machine absente du tableur reste au parc ;")}</p>
            <p>· {tr("rien n’est écrit avant votre confirmation, et l’import entier réussit ou échoue d’un bloc.")}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label={tr("Classeur de l’inventaire")} required className="sm:col-span-2"
              hint={tr("Export .xlsx du tableur existant, une feuille ou quatre, une ligne par machine.")}>
              <div className="flex flex-wrap items-center gap-2">
                <input ref={fileRef} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden" onChange={e => { setFile(e.target.files?.[0] ?? null); setPlan(null); setDone(null); setErr(""); }} />
                <Button variant="secondary" size="sm" icon="file" onClick={() => fileRef.current?.click()}>
                  {file ? tr("Changer de fichier") : tr("Choisir le fichier (.xlsx)")}
                </Button>
                {file ? <span className="text-[11.5px] text-slate-600">{file.name} · {(file.size / 1024).toFixed(0)} Ko</span> : null}
              </div>
            </Field>
            <Field label={tr("Feuilles du classeur")} hint={tr("sans case cochée, la feuille aux en-têtes les plus reconnaissables est retenue, seule.")}>
              <div className="pt-1">
                <Checkbox label={tr("Toutes les feuilles du classeur")} checked={allSheets} onChange={setAllSheets} />
              </div>
            </Field>
            <Field label={tr("Plante de destination")} hint={boundSite() ? tr("Votre compte est planté sur une seule usine.") : tr("Le tableur peut aussi porter sa propre colonne « Plante ».")}>
              <Select value={site} onChange={e => setSite(e.target.value)} disabled={!!boundSite()}>
                {(boundSite() ? [boundSite() as string] : SITE_CODES.filter(isSiteVisible)).map((s: string) => <option key={s} value={s}>{SITE_META[s]?.label ?? s}</option>)}
              </Select>
            </Field>
          </div>
        </div>
      )}
    </Modal>
  );
}
