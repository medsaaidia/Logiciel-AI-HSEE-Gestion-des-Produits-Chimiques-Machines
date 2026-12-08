'use client';
/*
 * Module 1 — formulaire d'enregistrement d'une machine.
 *
 * Trois temps, dans l'ordre où ils se font sur le terrain : identifier la machine et la situer,
 * remplir le dossier que la fiche au poste imprimera (description de poste, produits manipulés,
 * grandeurs de la plaque, habilitations, purge), puis déclarer ce qu'il faut condamner et contrôler.
 *
 * Les cases laissées vides ne deviennent pas des zéros : elles remontent en avertissement, et le
 * registre les affiche comme manquantes. C'est le serveur qui décide du libellé de l'avertissement
 * (`validateMachine`), cet écran ne fait que le montrer.
 *
 * La photo du poste et le manuel d'utilisation se choisissent ICI. Une pièce jointe est rattachée à une
 * ligne du registre, donc le fichier est d'abord déposé (`/api/machines/attachments`) et n'est adopté
 * qu'une fois la machine créée — sans cette étape, chaque nouvelle machine arrivait avec une page A4
 * « Photo : à joindre ». Le manuel est lu au dépôt : les valeurs qu'il contient sont proposées, avec la
 * page d'origine, et ne remplacent jamais ce que l'agent a tapé.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { useLang } from "@/components/lang";
import { Badge, Button, Checkbox, Field, Input, Modal, Select, Tabs, Textarea, useToast } from "@/components/ui";
import { timeoutSignal } from "@/lib/fetcher";
import { SITE_CODES, SITE_META, boundSite, isSiteVisible } from "@/lib/sites";
import { CRITICALITY_FR, FAMILY_FR, MACHINE_CRITICALITY, MACHINE_FAMILIES, MACHINE_STATUSES, PLATE_FIELDS, SAFETY_FUNCTIONS, STATUS_FR } from "@/lib/machines";
import type { LocationRow } from "@/lib/types";
import { useMachineAreas } from "@/lib/use-machine-areas";

export interface MachineFormProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  initial?: any | null;
  locations: LocationRow[];
  role: string;
  peekRef?: string;
}

/** Énergies à condamner : la liste que le LOTO sait expliquer, pas un fourre-tout. */
const ENERGIES = [
  "électrique BT", "électrique HT", "hydraulique sous pression", "pneumatique sous pression",
  "gravité (masse suspendue)", "vapeur / pression de service", "thermique (surface chaude)",
  "chimique (lubrifiant, solvant)", "cinématique (organes en rotation)", "rayonnement (laser, UV)",
];

/** Ce qu'un dépôt en attente renvoie, et ce que le formulaire en retient. */
interface Staged {
  token: string; name: string; size: number; kind: "photo" | "manual";
  extract?: any; warnings?: string[];
}

function blank(peek?: string): Record<string, any> {
  const plate = Object.fromEntries(PLATE_FIELDS.map(f => [f.key, ""]));
  return {
    ref: peek ?? "", name: "", family: "production", site_code: boundSite() ?? "WTNSB",
    subsite_id: "", zone_id: "", location_id: "", position: "", manufacturer: "", model: "", serial_number: "", stop_button_at: "", start_button_at: "",
    year_installed: "", status: "active", criticality: "normal",
    safety_functions: [] as string[], hazard_sources: [] as string[],
    last_check_at: "", next_check_at: "", notes: "",
    ...plate,
    // la provenance n'est pas une case : elle dit d'où vient chaque valeur du dossier, et s'efface
    // avec elle. `import_note` vient du tableur d'inventaire, il se lit sans se réécrir.
    field_sources: {} as Record<string, any>,
  };
}

export default function MachineForm({ open, onClose, onSaved, initial, locations, peekRef }: MachineFormProps) {
  const { tr, t } = useLang();
  const toast = useToast();
  const [d, setD] = useState<Record<string, any>>(blank(peekRef));
  const [tab, setTab] = useState("id");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const isEdit = !!initial?.id;
  // le classement du parc se choisit ici : sous-site de la plante, puis zone de process commune
  const areas = useMachineAreas(d.site_code || null, false);
  const photoInput = useRef<HTMLInputElement | null>(null);
  const manualInput = useRef<HTMLInputElement | null>(null);
  const [photo, setPhoto] = useState<Staged | null>(null);
  const [manual, setManual] = useState<Staged | null>(null);
  const [staging, setStaging] = useState<"photo" | "manual" | "">("");
  const [lecture, setLecture] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setTab("id"); setErr(""); setLecture([]);
    setPhoto(null); setManual(null); setStaging("");
    setD(initial
      ? {
        ...blank(peekRef), ...initial,
        safety_functions: initial.safety_functions_list ?? [], hazard_sources: initial.hazard_sources_list ?? [],
        field_sources: initial.field_sources ?? {},
        // une machine relue depuis le tableur porte la mention de son import : on l'affiche, on ne la
        // renvoie pas à chaque PATCH (elle n'est pas éditable ici)
        import_note: "",
      }
      : blank(peekRef));
  }, [open, initial, peekRef]);

  const set = (k: string, v: any) => setD(p => ({ ...p, [k]: v }));
  const toggle = (k: string, v: string) => setD(p => {
    const cur: string[] = p[k] ?? [];
    return { ...p, [k]: cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v] };
  });
  const siteLocations = useMemo(() => locations.filter(l => !d.site_code || l.site_code === d.site_code), [locations, d.site_code]);
  const siteOptions = boundSite() ? [boundSite() as string] : SITE_CODES.filter(isSiteVisible);

  /** Le fichier part au dépôt temporaire, et le manuel est lu dès cet envoi. */
  const stage = async (kind: "photo" | "manual", file: File | null) => {
    if (!file) return;
    setStaging(kind); setErr("");
    try {
      const fd = new FormData();
      fd.append("kind", kind); fd.append("file", file);
      const res = await fetch("/api/machines/attachments", { method: "POST", body: fd, signal: timeoutSignal(90000) });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok) {
        const msg = String(body.error ?? `Téléversement refusé (${res.status})`);
        setErr(msg); toast.error(tr("Pièce jointe refusée"), msg);
        return;
      }
      const item: Staged = { token: body.item.token, name: body.item.name, size: body.item.size, kind, extract: body.item.extract, warnings: body.item.warnings ?? [] };
      if (kind === "photo") setPhoto(item); else setManual(item);
      (item.warnings ?? []).forEach(w => toast.warning(w));
      const n = Object.keys(item.extract?.proposals ?? {}).length;
      if (kind === "manual") {
        setLecture(item.extract?.warnings ?? []);
        if (n) toast.success(`${n} valeur(s) retrouvées dans le manuel — vérifiez-les avant d'enregistrer`);
      }
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      setErr(msg); toast.error(tr("Téléversement impossible"), msg);
    } finally {
      setStaging("");
      if (kind === "photo" && photoInput.current) photoInput.current.value = "";
      if (kind === "manual" && manualInput.current) manualInput.current.value = "";
    }
  };

  /**
   * Machine déjà au dossier : relire le manuel qui y est joint, sans le retéléverser. La lecture est
   * faite par le serveur (`GET /api/machines/[id]/nameplate`, qui n'écrit rien) ; « reprendre » reste le
   * seul geste qui remplit les cases, et il ne remplit que celles qui sont vides.
   */
  const lireAuDossier = async () => {
    if (!isEdit) return;
    setStaging("manual"); setErr("");
    try {
      const res = await fetch(`/api/machines/${initial.id}/nameplate`, { signal: timeoutSignal(60000) });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok) { const msg = String(body.error ?? tr("Manuel illisible")); setErr(msg); toast.error(msg); return; }
      const it = body.item ?? {};
      const hits = it.hits ?? [];
      setManual({
        token: "", name: it.document?.file_name ?? tr("manuel du dossier"), size: 0, kind: "manual",
        extract: {
          proposals: it.proposals ?? {}, hits, field_sources: sourcesFrom(hits), warnings: it.warnings ?? [],
          chars: it.chars, pages: it.pages, hazard_sources: it.hazard_sources, safety_functions: it.safety_functions,
        },
      });
      setLecture(it.warnings ?? []);
      const n = Object.keys(it.proposals ?? {}).length;
      toast.success(n ? `${n} ${tr("valeur(s) retrouvées dans le manuel du dossier")}` : tr("Le manuel du dossier ne donne rien de plus que ce que le dossier contient déjà."));
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally { setStaging(""); }
  };

  /** Reprendre ce que le manuel dit : uniquement dans les cases vides, jamais par-dessus une saisie. */
  const reprendre = () => {
    const prop = manual?.extract?.proposals ?? {};
    const sources = manual?.extract?.field_sources ?? sourcesFrom(manual?.extract?.hits ?? []);
    let pris = 0;
    setD(p => {
      const next: Record<string, any> = { ...p, field_sources: { ...(p.field_sources ?? {}) } };
      for (const [k, v] of Object.entries(prop)) {
        if (k === "year_installed") {
          if (!next.year_installed && v) { next.year_installed = String(v); next.field_sources[k] = sources[k]; pris++; }
          continue;
        }
        if (String(next[k] ?? "").trim()) continue;           // la case est déjà remplie : on n'y touche pas
        if (!v) continue;
        next[k] = String(v);
        if (sources[k]) next.field_sources[k] = sources[k];
        pris++;
      }
      return next;
    });
    if (pris) { setTab("poste"); toast.success(tr("Valeurs reprises depuis le manuel — relisez-les case par case"), t('machine.manualCandidates')); }
    else toast.warning(tr("Rien à reprendre : le manuel ne donne aucune case vide du dossier."));
  };

  const drop = (kind: "photo" | "manual") => {
    const cur = kind === "photo" ? photo : manual;
    if (cur?.token) void fetch("/api/machines/attachments", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: cur.token }) }).catch(() => { });
    if (kind === "photo") setPhoto(null); else { setManual(null); setLecture([]); }
  };

  const save = async () => {
    setBusy(true); setErr("");
    try {
      const payload: Record<string, any> = { ...d };
      delete payload.id; delete payload.created_at; delete payload.updated_at;
      delete payload.doc_count; delete payload.manual_count; delete payload.fiche_count; delete payload.fiche_status;
      // un PATCH partiel ne doit pas emporter une provenance qu'il n'a pas lue
      if (!Object.keys(payload.field_sources ?? {}).length) delete payload.field_sources;
      if (!isEdit && (photo || manual)) payload.attachments = [photo?.token, manual?.token].filter(Boolean);
      const res = await fetch(isEdit ? `/api/machines/${initial.id}` : "/api/machines", {
        method: isEdit ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload), signal: timeoutSignal(60000),
      });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok) {
        const msg = String(body.error ?? `Enregistrement refusé (${res.status})`);
        setErr(msg); toast.error(msg);
        return;
      }
      // en édition, les pièces jointes choisies ici rejoignent le dossier après le PATCH
      if (isEdit && (photo || manual)) {
        const tokens = [photo?.token, manual?.token].filter(Boolean);
        const ad = await fetch(`/api/machines/${initial.id}/attachments`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tokens }), signal: timeoutSignal(90000),
        });
        const ab = await ad.json().catch(() => ({} as any));
        if (ad.ok) (ab.warnings ?? []).forEach((w: string) => toast.warning(w));
        else toast.warning(tr("Pièces jointes non enregistrées : à reprendre depuis le dossier de la machine."));
      }
      (body.warnings ?? []).forEach((w: string) => toast.warning(w));
      toast.success(isEdit ? tr("Machine mise à jour.") : tr("Machine enregistrée dans le parc."));
      onSaved();
      onClose();
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      setErr(msg); toast.error(tr("Enregistrement impossible"), msg);
    } finally { setBusy(false); }
  };

  const sources = d.field_sources ?? {};
  const nbDossier = PLATE_FIELDS.filter(f => String(d[f.key] ?? "").trim()).length;
  const props = Object.keys(manual?.extract?.proposals ?? {}).length;

  return (
    <Modal open={open} onClose={onClose} size="xl"
      title={isEdit ? `Modifier ${initial.ref} — ${initial.name}` : "Enregistrer une machine"}
      subtitle={tr("Les champs marqués * sont obligatoires ; l’emplacement exact et l’année de 1re installation servent à planifier les vérifications.")}
      footer={<>
        {err ? <span className="text-[11px] text-red-600 mr-auto max-w-[52%]">{err}</span> : null}
        <Button variant="secondary" onClick={onClose}>{tr("Annuler")}</Button>
        <Button onClick={save} loading={busy} icon="check">{isEdit ? tr("Enregistrer les modifications") : tr("Ajouter au parc")}</Button>
      </>}>
      <Tabs active={tab} onChange={setTab} tabs={[
        { id: "id", label: tr("Identification et emplacement") },
        { id: "poste", label: tr("Fiche au poste et plaque"), count: nbDossier },
        { id: "sec", label: tr("Sécurité et vérifications") },
      ]} />

      {tab === "id" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
          <Field label={tr("Nom de la machine")} required className="sm:col-span-2" hint={tr("Tel qu’il figure sur la plaque signalétique.")}>
            <Input value={d.name} onChange={e => set("name", e.target.value)} placeholder={tr("Presse hydraulique 40 t — ligne A")} />
          </Field>
          <Field label={tr("Référence interne")} hint={isEdit ? tr("La référence d’un enregistrement existant ne change pas.") : tr("Pré-remplie par la plateforme si laissée vide.")}>
            <Input value={d.ref} onChange={e => set("ref", e.target.value)} disabled={isEdit} placeholder={peekRef || "MCH-WTNSB-26-001"} />
          </Field>
          <Field label={tr("Famille de machine")} required hint={tr("Elle décide des vérifications réglementaires attendues.")}>
            <Select value={d.family} onChange={e => set("family", e.target.value)}>
              {MACHINE_FAMILIES.map(f => <option key={f} value={f}>{tr(FAMILY_FR[f]?.label ?? f)}</option>)}
            </Select>
          </Field>
          {FAMILY_FR[d.family]?.note ? (
            <p className="text-[11.5px] text-slate-500 sm:col-span-2 -mt-1">{FAMILY_FR[d.family].note}</p>
          ) : null}
          <Field label={tr("Plante")} required>
            <Select value={d.site_code} onChange={e => set("site_code", e.target.value)} disabled={!!boundSite()}>
              {siteOptions.map(s => <option key={s} value={s}>{SITE_META[s]?.label ?? s}</option>)}
            </Select>
          </Field>
          <Field label={tr("Sous-site")} hint={tr("Le hall ou le bâtiment de la plante (Hall 1, LTN2…). Sans lui, la machine sort du comptage par sous-site du registre.")}>
            <Select value={d.subsite_id ?? ""} onChange={e => set("subsite_id", e.target.value)} disabled={areas.loading}>
              {/* tant que le référentiel n'est pas arrivé, aucune valeur n'est présentée : un choix
                  affiché à tort puis enregistré déclasse la machine en silence */}
              {areas.loading ? <option value={d.subsite_id ?? ""}>{tr("chargement du référentiel…")}</option>
                : <option value="">{tr("— non classée —")}</option>}
              {!areas.loading && areas.subsites.map(a => <option key={a.id} value={a.id}>{a.name}{a.site_code !== "*" ? ` (${a.site_code})` : ""}</option>)}
            </Select>
          </Field>
          <Field label={tr("Zone de process")} hint={tr("L’endroit selon le process : Magasin import, Parc coupe, VKF, Pagoda, Montage, Moussage, Magasin export, Atelier, Zone déchets…")}>
            <Select value={d.zone_id ?? ""} onChange={e => set("zone_id", e.target.value)} disabled={areas.loading}>
              {areas.loading ? <option value={d.zone_id ?? ""}>{tr("chargement du référentiel…")}</option>
                : <option value="">{tr("— non classée —")}</option>}
              {!areas.loading && areas.zones.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
          <Field label={tr("Zone / magasin")} hint={tr("La zone du plan de la plante ; le poste se précise juste en dessous.")}>
            <Select value={d.location_id ?? ""} onChange={e => set("location_id", e.target.value)}>
              <option value="">{tr("— zone non rattachée (à éviter) —")}</option>
              {siteLocations.map(l => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
            </Select>
          </Field>
          <Field label={tr("Emplacement exact")} required className="sm:col-span-2" hint={tr("Allée, poteau, ligne : ce qu’on lit sur le terrain pour trouver la machine.")}>
            <Input value={d.position} onChange={e => set("position", e.target.value)} placeholder={tr("nef 1, ligne A, entre le convoyeur 3 et le poste de contrôle")} />
          </Field>
          <Field label={tr("Constructeur / fabricant")}><Input value={d.manufacturer} onChange={e => set("manufacturer", e.target.value)} placeholder={tr("HYDROTEC GmbH")} /></Field>
          <Field label={tr("Modèle / type")}><Input value={d.model} onChange={e => set("model", e.target.value)} placeholder={tr("PH-40/210")} /></Field>
          <Field label={tr("N° de série")}><Input value={d.serial_number} onChange={e => set("serial_number", e.target.value)} placeholder={tr("SN-2019-0431")} /></Field>
          <Field label={tr("Année de 1re installation")} hint={tr("Sert à calculer la périodicité des vérifications.")}>
            <Input type="number" min={1950} max={new Date().getFullYear()} value={d.year_installed} onChange={e => set("year_installed", e.target.value)} placeholder="2019" />
          </Field>
          {initial?.import_note ? (
            <p className="sm:col-span-2 text-[11.5px] text-slate-500 -mt-1">
              <Icon name="info" className="w-3.5 h-3.5 inline -mt-0.5" /> {tr("Cette fiche vient d’un import :")} <span className="font-semibold">{initial.import_note}</span>
            </p>
          ) : null}
        </div>
      ) : tab === "poste" ? (
        <div className="mt-3 space-y-4">
          {/* --- les deux pièces jointes qui font la fiche : la photo annotée et la notice ------------ */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <p className="text-[12px] font-bold text-slate-700">{tr("Photo du poste et manuel d’utilisation")}</p>
            <p className="text-[11.5px] text-slate-500 mt-0.5">
              {tr("Ils sont joints dès l’enregistrement : la page A4 affiche la photo, la notice sert aux cases ci-dessous et à la génération de la fiche.")}
            </p>
            <div className="flex flex-wrap gap-2 mt-2.5">
              <input ref={photoInput} type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" className="hidden"
                onChange={e => void stage("photo", e.target.files?.[0] ?? null)} />
              <input ref={manualInput} type="file" accept="application/pdf,.pdf" className="hidden"
                onChange={e => void stage("manual", e.target.files?.[0] ?? null)} />
              <Button variant="secondary" size="sm" icon="layers" disabled={!!staging || busy} onClick={() => photoInput.current?.click()}>
                {staging === "photo" ? tr("Envoi…") : photo ? tr("Changer de photo") : tr("Choisir la photo (PNG, JPEG)")}
              </Button>
              <Button variant="secondary" size="sm" icon="upload" disabled={!!staging || busy} onClick={() => manualInput.current?.click()}>
                {staging === "manual" ? tr("Envoi…") : manual ? tr("Changer de manuel") : tr("Choisir le manuel (PDF)")}
              </Button>
              {manual?.extract && Object.keys(manual.extract.proposals ?? {}).length ? (
                <Button size="sm" icon="sparkle" onClick={reprendre}>{tr("Reprendre les valeurs du manuel")}</Button>
              ) : null}
              {isEdit && !manual ? (
                <Button variant="ghost" size="sm" icon="file" disabled={!!staging || busy} onClick={() => void lireAuDossier()}>
                  {staging === "manual" ? tr("Lecture…") : tr("Lire le manuel déjà au dossier")}
                </Button>
              ) : null}
            </div>
            {(photo || manual) ? (
              <div className="flex flex-wrap items-center gap-1.5 mt-2.5 text-[11.5px]">
                {photo ? (
                  <Badge color="green">
                    {tr("Photo")} · {photo.name} · {(photo.size / 1024).toFixed(0)} {tr("Ko")}
                    <button className="ml-1 text-emerald-800 underline" onClick={() => drop("photo")}>{tr("retirer")}</button>
                  </Badge>
                ) : null}
                {manual ? (
                  <Badge color={manual.extract?.chars ? "green" : "amber"}>
                    {tr("manuel")} · {manual.name} · {manual.extract?.pages ?? 0} {tr("pages du manuel")} · {manual.extract?.chars ?? 0} {tr("caractères")}
                    <button className="ml-1 text-emerald-800 underline" onClick={() => drop("manual")}>{tr("retirer")}</button>
                  </Badge>
                ) : null}
                {!isEdit ? (
                  <span className="text-slate-500">{tr("les fichiers sont joints à la machine dès son enregistrement")}</span>
                ) : null}
              </div>
            ) : null}
            {lecture.length ? (
              <ul className="mt-2 space-y-1 text-[11.5px] text-amber-800">
                {lecture.map((w, i) => <li key={i}>· {w}</li>)}
              </ul>
            ) : null}
            {manual?.extract?.hits?.length ? (
              <details className="mt-2 text-[11.5px] text-slate-600">
                <summary className="cursor-pointer select-none font-semibold">{tr("Ce que le manuel a donné, ligne par ligne")}</summary>
                <ul className="mt-1.5 space-y-1">
                  {manual.extract.hits.map((h: any, i: number) => (
                    <li key={i} className="border-l-2 border-slate-200 pl-2">
                      <span className="font-semibold">{h.label}</span> — <span className="font-mono">{String(h.value).slice(0, 70)}</span>
                      <span className="text-slate-400"> · {tr("page")} {h.page}{h.confidence === "contexte" ? ` · ${tr("phrase du manuel, à relire")}` : ""}</span>
                      {h.quote ? <div className="text-slate-400 italic truncate max-w-[70ch]">« {h.quote} »</div> : null}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>

          {/* --- les cases du dossier, dans l'ordre d'impression de la page A4 ---------------------- */}
          {(["poste", "plaque"] as const).map(groupe => (
            <div key={groupe}>
              <p className="text-[12px] font-bold text-slate-700 mb-1.5">
                {groupe === "poste" ? tr("Ce que l’opérateur fait au poste") : tr("Données recopiées de la plaque signalétique")}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {PLATE_FIELDS.filter(f => f.groupe === groupe).map(f => (
                  <Field key={f.key} label={tr(f.fr)} className={f.max > 200 ? "sm:col-span-2" : ""}
                    hint={tr(f.hint)}
                    error={undefined}>
                    {f.max > 200
                      ? <Textarea rows={2} maxLength={f.max} value={d[f.key] ?? ""} onChange={e => set(f.key, e.target.value)} />
                      : <Input value={d[f.key] ?? ""} maxLength={f.max} onChange={e => set(f.key, e.target.value)} />}
                    {sources[f.key] ? (
                      <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                        <Icon name="info" className="w-3 h-3" />
                        {tr("origine")} : <span className="font-semibold">{sourceText(sources[f.key], tr)}</span>
                      </p>
                    ) : null}
                  </Field>
                ))}
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-slate-500">
            <Badge color={nbDossier >= 6 ? "green" : nbDossier ? "amber" : "red"}>
              {`${nbDossier}/${PLATE_FIELDS.length} ${tr("cases du dossier renseignées")}`}
            </Badge>
            {props ? <Badge color="slate">{`${props} ${tr("valeur(s) proposée(s) par le manuel")}`}</Badge> : null}
            <span>{tr("Une case vide s’imprime « à compléter » : la fiche au poste ne devine jamais.")}</span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
          <Field label={tr("État de la machine")} required>
            <Select value={d.status} onChange={e => set("status", e.target.value)}>
              {MACHINE_STATUSES.map(s => <option key={s} value={s}>{tr(STATUS_FR[s])}</option>)}
            </Select>
          </Field>
          <Field label={tr("Criticité pour la sécurité")} hint={tr("Une machine critique passe avant les autres en vérification.")}>
            <Select value={d.criticality} onChange={e => set("criticality", e.target.value)}>
              {MACHINE_CRITICALITY.map(c => <option key={c} value={c}>{CRITICALITY_FR[c]}</option>)}
            </Select>
          </Field>
          <Field label={tr("Emplacement du bouton d’arrêt d’urgence")} hint={tr("Relevé sur le poste, annoté sous la photo de la fiche au poste.")}>
            <Input value={d.stop_button_at} onChange={e => set("stop_button_at", e.target.value)} placeholder={tr("pupitre avant, à droite")} />
          </Field>
          <Field label={tr("Emplacement du bouton de mise en marche")} hint={tr("Deux repères de l’annexe 5 : ils manquent à la fiche tant qu’ils ne sont pas relevés.")}>
            <Input value={d.start_button_at} onChange={e => set("start_button_at", e.target.value)} placeholder={tr("coffret latéral, près du convoyeur")} />
          </Field>
          <Field label={tr("Fonctions de sécurité présentes")} required className="sm:col-span-2"
            hint={tr("Ce que la machine possède vraiment : la checklist ne contrôlera que ces fonctions.")}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 border border-slate-200 rounded-lg p-2.5">
              {SAFETY_FUNCTIONS.map(f => (
                <Checkbox key={f.key} label={f.fr} checked={(d.safety_functions ?? []).includes(f.key)} onChange={() => toggle("safety_functions", f.key)} />
              ))}
            </div>
          </Field>
          <Field label={tr("Énergies et sources dangereuses")} className="sm:col-span-2" hint={tr("Tout ce qu’il faudra condamner avant d’intervenir.")}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 border border-slate-200 rounded-lg p-2.5">
              {ENERGIES.map(e2 => (
                <Checkbox key={e2} label={e2} checked={(d.hazard_sources ?? []).includes(e2)} onChange={() => toggle("hazard_sources", e2)} />
              ))}
            </div>
          </Field>
          <Field label={tr("Dernière vérification périodique")}><Input type="date" value={d.last_check_at ?? ""} onChange={e => set("last_check_at", e.target.value)} /></Field>
          <Field label={tr("Prochaine vérification")}><Input type="date" value={d.next_check_at ?? ""} onChange={e => set("next_check_at", e.target.value)} /></Field>
          <Field label={tr("Remarques")} className="sm:col-span-2" hint={tr("Particularités du poste, co-activité, restriction d’accès.")}>
            <Textarea rows={3} value={d.notes ?? ""} onChange={e => set("notes", e.target.value)} placeholder={tr("Accès maintenance par l’arrière uniquement.")} />
          </Field>
          <div className="sm:col-span-2 flex flex-wrap items-center gap-2 text-[11.5px] text-slate-500">
            <Badge color={(d.safety_functions ?? []).length ? "green" : "amber"}>
              {(d.safety_functions ?? []).length ? `${d.safety_functions.length} ${tr("fonction(s) de sécurité déclarée(s)")}` : tr("aucune fonction de sécurité déclarée")}
            </Badge>
            <Badge color={(d.hazard_sources ?? []).length ? "slate" : "amber"}>
              {(d.hazard_sources ?? []).length ? `${d.hazard_sources.length} ${tr("source(s) d’énergie à condamner")}` : tr("aucune source d’énergie listée")}
            </Badge>
            <span>{tr("La fiche de sécurité et la checklist ne se génèrent qu’après téléversement du manuel.")}</span>
          </div>
        </div>
      )}
    </Modal>
  );
}

/**
 * La provenance reconstruite depuis les lignes lues, quand le serveur n'a pas renvoyé d'objet
 * `field_sources` (lecture d'un document déjà au dossier) : mêmes clés, mêmes bornes, `by` en moins.
 */
function sourcesFrom(hits: any[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const h of hits ?? []) {
    if (String(h?.field ?? "").includes(":") || !h?.field || out[h.field]) continue;
    out[h.field] = { from: "manuel", page: h.page, line: String(h.quote ?? "").slice(0, 200) };
  }
  return out;
}

/** La mention d'origine, telle que la base la stocke : « notice du fabricant · p. 3 · M. Saaidia ». */
function sourceText(src: any, tr: (s: string) => string): string {
  if (!src) return "";
  const from: Record<string, string> = {
    manuel: tr("manuel du fabricant"), plaque: tr("plaque signalétique"),
    tableur: tr("tableur d’inventaire"), saisie: tr("saisie manuelle"),
  };
  const bits = [from[String(src.from ?? "saisie")] ?? tr("saisie manuelle")];
  if (src.page) bits.push(`${tr("page")} ${src.page}`);
  if (src.by) bits.push(String(src.by));
  return bits.join(" · ");
}
