'use client';
/*
 * Module 1 — dossier d’une machine : identification, liasse documentaire, fiche de sécurité et
 * checklist générées. Tout ce qui s’affiche ici vient de la base ; « Générer » et « Exporter »
 * appellent le serveur. Rien n’est calculé dans le navigateur, pour que l’écran, le PDF et le
 * classeur ne puissent pas se contredire.
 */
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { fetchOk } from "@/lib/fetcher";
import { Icon } from "@/components/icons";
import { useLang } from "@/components/lang";
import MachineForm from "@/components/machines/MachineForm";
import MachineChemicals from "./MachineChemicals";
import { PhotoManager } from "@/components/photo-gallery";
import {
  Badge, Button, Card, CardHeader, CodeTag, ConfirmDialog, EmptyState, Field, Input, Modal,
  Select, Tabs, Textarea, useToast,
} from "@/components/ui";
import { canEdit, canManage } from "@/lib/roles";
import { cn, formatDate } from "@/lib/utils";
import { DOC_KIND_FR, MACHINE_DOC_KINDS, STATUS_FR, familyLabel } from "@/lib/machines";
import { checkState } from "@/lib/machine-insights";
import type { LocationRow } from "@/lib/types";

interface Props {
  machine: any;
  documents: any[];
  fiches: any[];
  latestFiche: any | null;
  locations: LocationRow[];
  role: string;
  userName: string;
}

const LEVEL_COLOR: Record<string, string> = { fort: "red", moyen: "amber", a_confirmer: "slate" };
const LEVEL_FR: Record<string, string> = { fort: "niveau élevé", moyen: "niveau moyen", a_confirmer: "à confirmer" };
const SEV_COLOR: Record<string, string> = { bloquant: "red", a_traiter: "amber", suivi: "slate" };
const SEV_FR: Record<string, string> = { bloquant: "arrêt immédiat", a_traiter: "à traiter", suivi: "à suivre" };

export default function MachineDetailClient(props: Props) {
  const { tr, t } = useLang();
  const toast = useToast();
  const { machine: m0, locations, role } = props;
  const [machine, setMachine] = useState(m0);
  const [documents, setDocuments] = useState(props.documents);
  const [fiches, setFiches] = useState(props.fiches);
  const [ficheId, setFicheId] = useState<number | null>(props.latestFiche?.id ?? null);
  const [fiche, setFiche] = useState(props.latestFiche);
  const [sourceDoc, setSourceDoc] = useState("");
  const [tab, setTab] = useState("dossier");
  const [busy, setBusy] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [deletingDoc, setDeletingDoc] = useState<any | null>(null);
  const [review, setReview] = useState<null | "validate" | "reject">(null);
  const [note, setNote] = useState("");

  const editable = canEdit(role as any);
  const manageable = canManage(role as any);
  const analysable = useMemo(() => documents.filter(d => d.analysable && d.status === "current"), [documents]);

  const showFiche = useCallback(async (id: number) => {
    const d = await fetchOk(`/api/machines/${machine.id}/fiches/${id}`).then(r => r.json()).catch(() => ({}));
    if (d.item) { setFiche(d.item); setFicheId(id); setTab("fiche"); }
    else toast.error(tr("Fiche illisible"), String(d.error ?? ""));
  }, [machine.id, toast]);

  const reload = useCallback(async () => {
    const res = await fetchOk(`/api/machines/${machine.id}`).then(r => r.json()).catch(() => ({}));
    if (!res.machine) { toast.error(tr("Le dossier n’a pas pu être rechargé")); return; }
    setMachine(res.machine); setDocuments(res.documents); setFiches(res.fiches);
    if (res.fiches?.[0]) await showFiche(res.fiches[0].id);
  }, [machine.id, showFiche, toast]);

  const generate = async (withAi: boolean) => {
    setBusy("gen");
    try {
      const res = await fetchOk(`/api/machines/${machine.id}/generate`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ai: withAi, document_id: sourceDoc ? Number(sourceDoc) : null }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(String(body.error ?? `Génération refusée (${res.status})`)); return; }
      toast.success(tr("Fiche au poste générée"), `${body.risks} ${tr("danger(s)")} · v${body.version} · IA : ${body.ai}`);
      await reload();
    } catch (e: any) {
      toast.error(tr("Génération impossible"), String(e?.message ?? e));
    } finally { setBusy(""); }
  };

  const decide = async () => {
    if (!fiche) return;
    setBusy("review");
    try {
      const res = await fetchOk(`/api/machines/${machine.id}/fiches/${fiche.id}/review`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: review, note }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(String(body.error ?? `Décision refusée (${res.status})`)); return; }
      toast.success(review === "validate" ? tr("Fiche validée — elle peut être affichée au poste.") : tr("Fiche refusée — la version reste au dossier."));
      setReview(null); setNote("");
      await reload();
    } finally { setBusy(""); }
  };

  const removeDoc = async () => {
    if (!deletingDoc) return;
    setBusy("doc");
    try {
      const res = await fetchOk(`/api/machines/${machine.id}/documents/${deletingDoc.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(String(body.error ?? `Suppression refusée (${res.status})`)); return; }
      toast.success(tr("Document retiré du dossier"));
      setDeletingDoc(null);
      await reload();
    } finally { setBusy(""); }
  };


  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 no-print">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px] text-slate-500">
            <Link href="/machines" className="hover:text-slate-800">{tr("Parc machines")}</Link>
            <Icon name="chevronRight" className="w-3 h-3" />
            <CodeTag>{machine.ref}</CodeTag>
          </div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight mt-1">{machine.name}</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">
            {familyLabel(machine.family)} · {machine.site_code} · {machine.location_label || "emplacement non précisé"} ·{" "}
            {tr(STATUS_FR[machine.status] ?? machine.status)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editable ? <Button variant="subtle" icon="edit" onClick={() => setEditOpen(true)}>{tr("Modifier")}</Button> : null}
          {editable ? <Button icon="upload" onClick={() => setUploadOpen(true)}>{tr("Joindre un document")}</Button> : null}
        </div>
      </div>

      <section aria-labelledby="workstation-sheet-actions" className="rounded-xl border-2 border-brand-200 bg-white p-4 shadow-sm no-print">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="workstation-sheet-actions" className="text-base font-extrabold text-slate-900">{tr("Fiche sécurité au poste")}</h3>
            <p className="mt-1 text-sm text-slate-600">
              {fiche ? `Version ${fiche.version} · ${fiche.status === 'validated' ? 'validée' : fiche.status === 'rejected' ? 'refusée' : 'brouillon à valider'}${fiche.chemical_stale ? ' · périmée : régénération nécessaire' : ''}`
                : "Aucune fiche générée pour cette machine. Générez-la à partir d’un document analysable, puis téléchargez-la."}
            </p>
            {!analysable.length && <p className="mt-1 text-xs font-semibold text-amber-700">Joignez d’abord un manuel, une notice ou une fiche de poste lisible pour pouvoir générer la fiche.</p>}
            {fiche?.status !== 'validated' && fiche && <p className="mt-1 text-xs font-semibold text-amber-700">Cette version doit être vérifiée et validée avant affichage au poste.</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {editable && analysable.length>1 && <Select value={sourceDoc} onChange={e=>setSourceDoc(e.target.value)} className="w-56" aria-label={tr("Document source")}>
              <option value="">{tr("Manuel le plus fourni")}</option>{analysable.map(d=><option key={d.id} value={d.id}>{d.title} · {d.pages || '?'} p.</option>)}
            </Select>}
            {editable && <Button size="sm" icon="file" loading={busy === 'gen'} disabled={!analysable.length} onClick={()=>generate(false)}>{fiche ? tr("Générer une nouvelle version") : tr("Générer la fiche sécurité")}</Button>}
            {fiche ? <>
              <a className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50" href={`/api/machines/${machine.id}/fiches/${fiche.id}/export?fmt=pdf&gabarit=poste&download=1`}>{tr("Télécharger PDF")}</a>
              <a className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50" href={`/api/machines/${machine.id}/fiches/${fiche.id}/export?fmt=xlsx&gabarit=poste`}>{tr("Télécharger Excel")}</a>
              <Button size="sm" variant="subtle" onClick={()=>setTab('fiche')}>{tr("Voir la fiche et les versions")}</Button>
            </> : <>
              <button type="button" disabled className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-400" title="Générez d’abord une fiche">{tr("Télécharger PDF")}</button>
              <button type="button" disabled className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-400" title="Générez d’abord une fiche">{tr("Télécharger Excel")}</button>
            </>}
          </div>
        </div>
      </section>

      <PhotoManager kind="machine" id={machine.id} version={machine.display_photo_id} editable={editable} onChanged={v=>{setMachine((old:any)=>({...old,display_photo_id:v})); void fetchOk(`/api/machines/${machine.id}`).then(r=>r.json()).then(d=>{if(d.machine){setMachine(d.machine);setDocuments(d.documents);}}).catch(()=>{});}} />

      {!analysable.length ? (
        <Card className="border-amber-200 bg-amber-50/60">
          <div className="flex items-start gap-3">
            <Icon name="alert" className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-[13px] text-amber-900">
              <p className="font-bold">{tr("Aucun manuel lisible au dossier")}</p>
              <p className="mt-0.5">
                La fiche au poste se génère à partir du manuel du fabricant : sans PDF portant une
                couche texte (pas un scan), le moteur n’a rien à citer et refuse d’inventer.
              </p>
              {editable ? <Button size="sm" variant="secondary" className="mt-2" icon="upload" onClick={() => setUploadOpen(true)}>{tr("Joindre le manuel")}</Button> : null}
            </div>
          </div>
        </Card>
      ) : null}

      <section aria-labelledby="machine-priorities" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm no-print">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 id="machine-priorities" className="text-sm font-bold text-slate-900">{t('fleet.detail.title')}</h3><p className="mt-1 text-xs text-slate-500">{t('fleet.detail.hint')}</p></div>{editable && <button type="button" onClick={() => setEditOpen(true)} className="text-xs font-semibold text-brand-700 hover:underline">{tr('Modifier')} →</button>}</div>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
          {(() => { const state = checkState(machine.next_check_at); return <div className="rounded-lg bg-slate-50 p-3"><p className="text-[11px] uppercase tracking-wide font-semibold text-slate-500">{tr('Prochaine vérification')}</p><p className={cn('mt-1 text-sm font-bold', state === 'overdue' ? 'text-rose-700' : state === 'planned' ? 'text-slate-800' : 'text-amber-700')}>{t(state === 'overdue' ? 'fleet.overdue' : state === 'soon' ? 'fleet.soon' : state === 'planned' ? 'fleet.detail.planned' : 'fleet.unplanned')}</p>{state !== 'unplanned' && <p className="mt-1 text-xs text-slate-500">{formatDate(machine.next_check_at)}</p>}</div>; })()}
          <button type="button" onClick={() => setTab('docs')} className="rounded-lg bg-slate-50 p-3 text-left hover:bg-slate-100"><p className="text-[11px] uppercase tracking-wide font-semibold text-slate-500">{t('fleet.detail.documents')}</p><p className={cn('mt-1 text-sm font-bold', documents.some(d => d.kind === 'manual') ? 'text-slate-800' : 'text-amber-700')}>{t(documents.some(d => d.kind === 'manual') ? 'fleet.detail.manual' : 'fleet.noManual')}</p><p className="mt-1 text-xs text-brand-700">{t('fleet.detail.openDocs')} →</p></button>
          <button type="button" onClick={() => setTab('fiche')} className="rounded-lg bg-slate-50 p-3 text-left hover:bg-slate-100"><p className="text-[11px] uppercase tracking-wide font-semibold text-slate-500">{tr('Fiche au poste')}</p><p className={cn('mt-1 text-sm font-bold', fiche?.status === 'validated' && !fiche?.chemical_stale ? 'text-slate-800' : 'text-amber-700')}>{t(!fiche ? 'fleet.noSheet' : fiche.status === 'validated' && !fiche.chemical_stale ? 'fleet.detail.sheetValidated' : 'fleet.detail.sheetReview')}</p><p className="mt-1 text-xs text-brand-700">{t('fleet.detail.openSheet')} →</p></button>
          <div className="rounded-lg bg-slate-50 p-3"><p className="text-[11px] uppercase tracking-wide font-semibold text-slate-500">{tr('Classement')}</p><p className={cn('mt-1 text-sm font-bold', machine.subsite_id && machine.zone_id ? 'text-slate-800' : 'text-amber-700')}>{t(machine.subsite_id && machine.zone_id ? 'fleet.detail.classified' : 'fleet.unclassified')}</p><p className="mt-1 text-xs text-slate-500">{machine.area_label}</p></div>
        </div>
      </section>

      <MachineChemicals machineId={machine.id} editable={editable} onChanged={()=>{if(ficheId) void showFiche(ficheId);}} />
      {fiche?.chemical_stale && <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-800">Produits ou FDS modifiés depuis cette version : fiche périmée. Régénérez-la et faites-la valider avant affichage.</div>}

      <Tabs active={tab} onChange={setTab} className="no-print" tabs={[
        { id: "dossier", label: "Dossier machine" },
        { id: "docs", label: "Documents", count: documents.length },
        { id: "fiche", label: "Fiche au poste", count: fiches.length },
      ]} />

      {tab === "dossier" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="lg:col-span-2">
            <CardHeader title={tr("Identification")} subtitle={tr("Ce que dit le registre — la source des documents générés")} />
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 mt-2 text-[13px]">
              {([
                [tr("Référence interne"), machine.ref], [tr("Désignation"), machine.name],
                ["Famille", familyLabel(machine.family)], [tr("Plante"), machine.site_code],
                [tr("Zone / magasin"), machine.location_name ? `${machine.location_code} · ${machine.location_name}` : "non rattachée"],
                ["Emplacement exact", machine.position || "non précisé"],
                ["Constructeur", machine.manufacturer || "non renseigné"], [tr("Modèle / type"), machine.model || "non renseigné"],
                [tr("N° de série"), machine.serial_number || "non renseigné"],
                [tr("Année de 1re installation"), machine.year_installed ?? "non renseignée"],
                ["État", STATUS_FR[machine.status] ?? machine.status],
                [tr("Criticité"), machine.criticality === "safety_critical" ? "critique pour la sécurité" : machine.criticality === "high" ? "importante" : "courante"],
                [tr("Dernière vérification"), machine.last_check_at ? formatDate(machine.last_check_at) : "jamais tracée"],
                [tr("Prochaine vérification"), machine.next_check_at ? formatDate(machine.next_check_at) : "non planifiée"],
              ] as [string, any][]).map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3 border-b border-slate-100 pb-1.5">
                  <dt className="text-slate-500 text-[12px]">{k}</dt>
                  <dd className={cn("font-semibold text-right", /non renseign|non précisé|non planifiée|jamais|non rattach/.test(String(v)) ? "text-amber-700" : "text-slate-900")}>{String(v)}</dd>
                </div>
              ))}
            </dl>
            {machine.notes ? (
              <div className="mt-3 rounded-lg bg-slate-50 p-3 text-[12.5px] text-slate-700">
                <span className="font-bold">Remarques : </span>{machine.notes}
              </div>
            ) : null}
          </Card>
          <Card>
            <CardHeader title={tr("Fonctions et énergies")} subtitle={tr("Ce que la checklist a le droit de contrôler")} />
            <div className="space-y-3 text-[12.5px]">
              <div>
                <p className="font-bold text-slate-700 mb-1">{tr("Fonctions de sécurité déclarées")}</p>
                {(machine.safety_functions_list ?? []).filter((f: string) => f !== "none").length
                  ? (machine.safety_functions_list as string[]).map(f => <Badge key={f} color="green" className="mr-1 mb-1">{f}</Badge>)
                  : <p className="text-amber-700">{tr("aucune — à relever sur la machine")}</p>}
              </div>
              <div>
                <p className="font-bold text-slate-700 mb-1">{tr("Énergies à condamner")}</p>
                {(machine.hazard_sources_list ?? []).length
                  ? (machine.hazard_sources_list as string[]).map(h => <Badge key={h} color="blue" className="mr-1 mb-1">{h}</Badge>)
                  : <p className="text-amber-700">{tr("aucune déclarée — la séquence de consignation ne peut pas être adaptée au poste")}</p>}
              </div>
              <div className="rounded-lg border border-slate-200 p-2.5 space-y-0.5">
                <p className="font-bold text-slate-700 mb-1">{tr("État du dossier")}</p>
                <p>{documents.length} document(s) · {analysable.length} analysable(s)</p>
                <p>{fiches.length} fiche(s) générée(s)</p>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "docs" ? (
        <Card padded={false}>
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{tr("Liasse documentaire")}</h3>
              <p className="text-[11.5px] text-slate-500 mt-0.5 max-w-2xl">
                Manuel, fiche de poste, notice, plan, photos, vidéos, certificats, gamme de maintenance. Le texte des
                documents analysables est extrait au téléversement et sert à la génération.
              </p>
            </div>
            {editable ? <Button size="sm" icon="upload" onClick={() => setUploadOpen(true)}>{tr("Joindre")}</Button> : null}
          </div>
          {!documents.length ? (
            <EmptyState icon="file" compact title={tr("Aucun document au dossier")}
              description={tr("Joignez d’abord le manuel d’utilisation : c’est lui qui permet de générer la fiche de sécurité et la checklist.")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    {["Type", tr("Titre"), tr("Version"), "Pages", "Texte lu", "Taille", tr("Déposé"), ""].map((h, i) => (
                      <th scope="col" key={`${h}${i}`} className={cn("px-3 py-2.5 font-bold text-left whitespace-nowrap", i === 7 && "text-right px-4")}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {documents.map(d => (
                    <tr key={d.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-3 py-2.5"><Badge color={d.kind === "manual" ? "green" : "slate"}>{d.kind_fr}</Badge></td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-800">{d.title}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{d.file_name}</p>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{d.version || "—"}</td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600">{d.pages || "—"}</td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {d.analysable
                          ? <span className={cn(d.text_chars > 500 ? "text-emerald-700" : "text-amber-700")}>{(d.text_chars || 0).toLocaleString("fr-FR")} car.</span>
                          : <span className="text-slate-400">{tr("non analysable")}</span>}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600">{Math.round((d.size || 0) / 1024).toLocaleString("fr-FR")} Ko</td>
                      <td className="px-3 py-2.5 text-[11.5px] text-slate-500">{formatDate(d.created_at)}<br />{d.uploaded_by_name ?? d.uploaded_by}</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <a className="text-[12px] text-brand-700 hover:underline" href={`/api/machines/${machine.id}/documents/${d.id}`} target="_blank" rel="noreferrer">{tr("ouvrir")}</a>
                        <a className="ml-2 text-[12px] text-slate-500 hover:text-slate-800" href={`/api/machines/${machine.id}/documents/${d.id}?download=1`} rel="noreferrer">{tr("enregistrer")}</a>
                        {manageable ? <button className="ml-2 text-[12px] text-slate-400 hover:text-red-600" onClick={() => setDeletingDoc(d)}>{tr("retirer")}</button> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {tab === "fiche" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader title="Fiche sécurité au poste" subtitle="Générez et téléchargez la fiche depuis les boutons visibles en haut du dossier. Les propositions restent à vérifier au poste avant validation." />
            <p className="text-[12px] text-slate-500">{fiche ? t('machine.riskLast', { version: fiche.version, pages: fiche.manual_pages, chars: Number(fiche.manual_chars || 0).toLocaleString("fr-FR"), coverage: fiche.coverage }) : 'Aucune fiche générée pour cette machine.'}</p>
          </Card>

          {!fiche ? (
            <Card>
              <EmptyState icon="shield" compact title={tr("Aucune fiche de sécurité")}
                description="La fiche propose des passages du manuel et des mesures du référentiel : chaque élément doit être vérifié au poste avant validation." />
            </Card>
          ) : (
            <>
              <Card className={cn("border-l-4", fiche.status === "validated" ? "border-l-emerald-500" : fiche.status === "rejected" ? "border-l-red-500" : "border-l-amber-500")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-slate-500">Fiche de sécurité au poste · version {fiche.version}</p>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">{machine.name}</h3>
                    <p className="text-[12px] text-slate-500 mt-0.5">
                      {fiche.status === "validated" ? `validée par ${fiche.reviewed_by} le ${formatDate(fiche.reviewed_at)}`
                        : fiche.status === "rejected" ? `refusée par ${fiche.reviewed_by} le ${formatDate(fiche.reviewed_at)}`
                          : "brouillon — à valider par le responsable HSEE"}
                      {" · "}générée par {fiche.created_by} le {formatDate(fiche.created_at)}
                    </p>
                    <p className="text-[11.5px] text-slate-400 mt-0.5">moteur : {fiche.engine} · source : {fiche.source_title ?? "—"} ({fiche.source_file ?? "fichier absent"})</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge color={fiche.coverage >= 80 ? "green" : fiche.coverage >= 50 ? "amber" : "red"}>couverture {fiche.coverage} %</Badge>
                    {manageable && fiche.status === "draft" ? (
                      <>
                        <Button size="sm" variant="success" icon="check" onClick={() => { setReview("validate"); setNote(""); }}>{tr("Valider")}</Button>
                        <Button size="sm" variant="danger" icon="x" onClick={() => { setReview("reject"); setNote(""); }}>{tr("Refuser")}</Button>
                      </>
                    ) : null}
                  </div>
                </div>
                {(fiche.warnings ?? []).length ? (
                  <ul className="mt-3 space-y-1.5">
                    {(fiche.warnings as string[]).map((w, i) => (
                      <li key={i} className="flex items-start gap-2 text-[12.5px] text-amber-800 bg-amber-50 rounded-md px-2.5 py-1.5">
                        <Icon name="alert" className="w-3.5 h-3.5 mt-0.5 shrink-0" />{w}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </Card>

              <Card>
                <CardHeader title={t('machine.riskTitle', { n: (fiche.risks ?? []).length })}
                  subtitle={t('machine.riskSubtitle')} />
                <div className="space-y-2.5">
                  {(fiche.risks ?? []).map((r: any) => (
                    <div key={r.key} className="rounded-lg border border-slate-200 p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge color="slate">{t('machine.riskReview')}</Badge>
                        <p className="font-bold text-slate-900 text-[13.5px]">{r.fr}</p>
                        {r.origin === "famille" ? <Badge color="amber">{t('machine.riskNoMatchShort')}</Badge> : null}
                      </div>
                      {(r.evidences ?? []).length ? (
                        <ul className="mt-2 space-y-1">
                          {(r.evidences as any[]).map((e, i) => (
                            <li key={i} className="text-[12px] text-slate-600 border-l-2 border-slate-200 pl-2">
                              <span className="font-mono text-[11px] text-slate-400">p. {e.page}</span> {e.line}
                            </li>
                          ))}
                        </ul>
                      ) : <p className="mt-1.5 text-[12px] text-amber-700">{t('machine.riskNoMatch')}</p>}
                      <p className="mt-1.5 text-[11.5px] text-slate-500">référence : {r.source}</p>
                    </div>
                  ))}
                </div>
              </Card>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Card>
                  <CardHeader title={`Mesures de prévention (${(fiche.prevention ?? []).length})`}
                    subtitle={tr("Manuel du fabricant, référentiel de la plateforme, ou proposition IA à valider")} />
                  <ol className="space-y-1.5 text-[12.5px] list-decimal pl-4">
                    {(fiche.prevention ?? []).map((p: any, i: number) => (
                      <li key={i}>
                        <span className={cn(p.origin === "ia" ? "text-purple-700" : "text-slate-700")}>{p.text}</span>
                        <span className="text-[11px] text-slate-400"> — {p.origin === "manuel" ? "manuel" : p.origin === "ia" ? "IA, à valider" : "référentiel"}</span>
                      </li>
                    ))}
                  </ol>
                </Card>
                <Card>
                  <CardHeader title={`EPI obligatoires (${(fiche.ppe ?? []).length})`} subtitle={tr("Avec la norme de référence de chaque équipement")} />
                  <ul className="space-y-1.5 text-[12.5px]">
                    {(fiche.ppe ?? []).map((e: any, i: number) => (
                      <li key={i} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-1.5">
                        <span className="font-semibold text-slate-800">{e.item}</span>
                        <span className="text-[11px] text-slate-500 text-right">{e.standard}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4">
                    <p className="text-sm font-bold text-slate-900">{tr("Consignation / condamnation (LOTO)")}</p>
                    <ol className="mt-1.5 space-y-1.5 text-[12.5px] list-decimal pl-4">
                      {(fiche.loto ?? []).map((s: any) => (
                        <li key={s.step}>
                          <span className="text-slate-700">{s.action}</span>
                          <span className="text-[11px] text-slate-400"> — {s.source}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </Card>
              </div>

              <Card>
                <CardHeader title={`Points critiques de manipulation (${(fiche.critical ?? []).length})`}
                  subtitle={tr("Phrases du manuel qui imposent un geste ou une interdiction, citées avec leur page")} />
                {(fiche.critical ?? []).length ? (
                  <ul className="space-y-1.5 text-[12.5px]">
                    {(fiche.critical as any[]).map((c, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CodeTag>p. {c.page}</CodeTag><span className="text-slate-700">{c.quote || c.point}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-[12.5px] text-amber-700">{tr("Aucune phrase critique repérée dans le manuel : à compléter par l’observation du poste.")}</p>}
              </Card>

              {fiches.length > 1 ? (
                <Card>
                  <CardHeader title={`Historique (${fiches.length} versions)`}
                    subtitle={tr("Une génération ne remplace jamais la précédente : la version affichée au poste est celle qui a été validée.")} />
                  <ul className="space-y-1.5 text-[12.5px]">
                    {fiches.map((f: any) => (
                      <li key={f.id} className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-1.5">
                        <CodeTag>v{f.version}</CodeTag>
                        <Badge color={f.status === "validated" ? "green" : f.status === "rejected" ? "red" : "amber"}>{f.status}</Badge>
                        <span className="text-slate-500">couverture {f.coverage} % · {(f.risks ?? []).length} danger(s) · {formatDate(f.created_at)}</span>
                        {f.id !== ficheId ? (
                          <button className="ml-auto text-brand-700 hover:underline" onClick={() => showFiche(f.id)}>{tr("afficher")}</button>
                        ) : <span className="ml-auto text-[11px] text-slate-400">{tr("version affichée")}</span>}
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : null}
            </>
          )}
        </div>
      ) : null}


      <MachineForm open={editOpen} onClose={() => setEditOpen(false)} initial={machine} locations={locations}
        role={role} onSaved={reload} />
      <UploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} machineId={machine.id} onDone={reload} />

      <Modal open={!!review} onClose={() => setReview(null)} size="md"
        title={review === "validate" ? "Valider la fiche de sécurité" : "Refuser la fiche de sécurité"}
        subtitle={review === "validate" ? `La version ${fiche?.version} devient le document de référence au poste.` : "La note explique ce qui manque ; la version refusée reste au dossier."}
        footer={<>
          <Button variant="secondary" onClick={() => setReview(null)}>{tr("Annuler")}</Button>
          <Button variant={review === "validate" ? "success" : "danger"} loading={busy === "review"} onClick={decide}>
            {review === "validate" ? tr("Valider") : tr("Refuser")}
          </Button>
        </>}>
        <Field label={review === "validate" ? "Note (facultative)" : "Motif du refus"} required={review === "reject"}>
          <Textarea rows={3} value={note} onChange={e => setNote(e.target.value)}
            placeholder={review === "validate" ? tr("Contrôlé sur poste : mesures et EPI conformes au manuel.") : "Le manuel ne couvre pas la partie hydraulique : à compléter avant affichage."} />
        </Field>
      </Modal>

      <ConfirmDialog open={!!deletingDoc} onClose={() => setDeletingDoc(null)} onConfirm={removeDoc} busy={busy === "doc"}
        title={`Retirer « ${deletingDoc?.title ?? ""} » ?`}
        message="Le document et son fichier disparaissent du dossier de la machine. Si une fiche a été générée depuis ce manuel, elle reste au dossier avec sa mention d’origine." />
    </div>
  );
}

/** Téléversement : type de document, titre, version, émetteur, fichier. */
function UploadDialog({ open, onClose, machineId, onDone }: { open: boolean; onClose: () => void; machineId: number; onDone: () => void }) {
  const { tr } = useLang();
  const toast = useToast();
  const [kind, setKind] = useState("manual");
  const [title, setTitle] = useState("");
  const [version, setVersion] = useState("1.0");
  const [issuer, setIssuer] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const spec = DOC_KIND_FR[kind];

  const send = async () => {
    if (!file) { toast.error(tr("Choisissez un fichier")); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file); fd.append("kind", kind); fd.append("title", title || file.name);
      fd.append("version", version); fd.append("issuer", issuer);
      const res = await fetchOk(`/api/machines/${machineId}/documents`, { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(String(body.error ?? `Téléversement refusé (${res.status})`)); return; }
      toast.success(tr("Document joint au dossier"),
        body.pages ? `${body.pages} page(s), ${(body.text_chars ?? 0).toLocaleString("fr-FR")} caractères lus` : (body.warning ?? "aucun texte à analyser"));
      if (body.warning) toast.warning(body.warning);
      setFile(null); setTitle(""); setVersion("1.0"); setIssuer("");
      onDone(); onClose();
    } catch (e: any) {
      toast.error(tr("Téléversement impossible"), String(e?.message ?? e));
    } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title={tr("Joindre un document à la machine")}
      subtitle={tr("Le fichier est stocké sur le serveur de la plateforme, rattaché à cette machine et à son type de document.")}
      footer={<><Button variant="secondary" onClick={onClose}>{tr("Annuler")}</Button><Button onClick={send} loading={busy} icon="upload">{tr("Joindre")}</Button></>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label={tr("Type de document")} required hint="Seuls manuel, fiche de poste, notice et gamme de maintenance portent du texte analysable.">
          <Select value={kind} onChange={e => setKind(e.target.value)}>
            {MACHINE_DOC_KINDS.map(k => <option key={k} value={k}>{DOC_KIND_FR[k].label}</option>)}
          </Select>
        </Field>
        <Field label={tr("Version")} hint="Le numéro gravé sur la couverture du manuel.">
          <Input value={version} onChange={e => setVersion(e.target.value)} placeholder="2.1" />
        </Field>
        <Field label={tr("Titre")} className="sm:col-span-2" hint="Tel qu’il doit apparaître au dossier ; le nom du fichier est conservé à côté.">
          <Input value={title} onChange={e => setTitle(e.target.value)} placeholder={file ? file.name.replace(/\.[a-z0-9]+$/i, "") : "Manuel d’utilisation — revue 2"} />
        </Field>
        <Field label={tr("Émetteur")} hint={tr("Fabricant, prestataire de contrôle, service maintenance…")}>
          <Input value={issuer} onChange={e => setIssuer(e.target.value)} placeholder={tr("HYDROTEC GmbH")} />
        </Field>
        <Field label={tr("Fichier")} required hint={spec ? `formats acceptés : ${spec.ext.join(", ")}` : ""}>
          <input type="file" onChange={e => setFile(e.target.files?.[0] ?? null)} accept={spec?.ext.join(",") ?? ""}
            className="block w-full text-[12.5px] file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-[12px] file:font-semibold file:text-slate-700" />
        </Field>
      </div>
      {file && file.size > 40 * 1024 * 1024 ? <p className="mt-2 text-[12px] text-amber-700">Fichier de {(file.size / 1048576).toFixed(0)} Mo : la limite est 40 Mo.</p> : null}
    </Modal>
  );
}
