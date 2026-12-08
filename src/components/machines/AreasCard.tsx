'use client';
/*
 * Le référentiel d'emplacements du parc, éditable depuis l'écran du registre.
 *
 * Deux colonnes parce que les deux niveaux n'ont pas la même portée : le **sous-site** appartient à
 * la plante (Hall 1, Hall 2 à WTNSB ; LTN1, LTN2, LTN4 à WTNSO) et se gère depuis cette plante ; la
 * **zone de process** est commune à toutes les plantes et ne se retouche qu'à un compte pays ou
 * administrateur — sinon « Parc coupe » finirait par s'écrire trois fois différemment et le classement
 * du parc ne voudrait plus rien dire.
 *
 * Une entrée qui porte des machines ne se supprime pas : l'écran propose de la désactiver. Effacer un
 * hall réécrirait l'historique de tout ce qui y est installé.
 */
import { useState } from "react";
import { fetchOk } from "@/lib/fetcher";
import { useSite } from "@/lib/use-site";
import { AREA_KIND_FR } from "@/lib/machine-areas-labels";
import { useMachineAreas, type MachineArea } from "@/lib/use-machine-areas";
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Input, useToast } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useLang } from "@/components/lang";
import { cn } from "@/lib/utils";

type Kind = "subsite" | "zone";

interface Props { role: string; canEdit: boolean; canManage: boolean }

export default function AreasCard({ canEdit, canManage }: Props) {
  const { tr } = useLang();
  const toast = useToast();
  const [site] = useSite();
  const { subsites, zones, loading, error, reload } = useMachineAreas(site, true);
  const [busy, setBusy] = useState("");
  const [draft, setDraft] = useState<Record<Kind, string>>({ subsite: "", zone: "" });
  const [renaming, setRenaming] = useState<{ id: number; value: string } | null>(null);
  const [confirm, setConfirm] = useState<MachineArea | null>(null);

  const groups: { kind: Kind; rows: MachineArea[]; note: string; writable: boolean }[] = [
    { kind: "subsite", rows: subsites, note: tr("Propre à la plante {site} — vous pouvez en ajouter et renommer.", { site }), writable: canEdit },
    {
      kind: "zone", rows: zones, writable: canManage,
      note: canManage ? tr("Commune à toutes les plantes : ce que vous changez ici s’applique partout.") :
        tr("Commune à toutes les plantes : seule une responsable HSEE pays ou un administrateur la modifie. Vous pouvez toujours classer vos machines dans les zones existantes."),
    },
  ];

  const call = async (url: string, init: RequestInit, okMsg: string, detail?: string) => {
    setBusy(url);
    try {
      const res = await fetchOk(url, init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(String(body.error ?? `Écriture refusée (${res.status})`)); return false; }
      toast.success(okMsg, detail);
      reload();
      return true;
    } catch (e: any) {
      toast.error(tr("Écriture impossible"), String(e?.message ?? e));
      return false;
    } finally { setBusy(""); }
  };

  const add = (kind: Kind) => {
    const name = draft[kind].trim();
    if (name.length < 2) { toast.error(tr("Nom trop court"), "un emplacement se nomme en deux caractères au moins"); return; }
    setDraft(d => ({ ...d, [kind]: "" }));
    void call("/api/machine-areas", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, name, site_code: site }),
    }, tr("« {name} » ajouté au référentiel", { name }), tr(AREA_KIND_FR[kind].who));
  };

  const rename = (a: MachineArea) => {
    const value = String(renaming && renaming.id === a.id ? renaming.value : "").trim();
    setRenaming(null);
    if (!value || value === a.name) return;
    void call(`/api/machine-areas/${a.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: value }) },
      "Emplacement renommé", `les ${a.machine_count ?? 0} machine(s) rattachée(s) suivent le nouveau nom`);
  };

  const toggle = (a: MachineArea) => void call(`/api/machine-areas/${a.id}`,
    { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ active: a.active ? 0 : 1 }) },
    a.active ? `« ${a.name} » retiré des choix de saisie` : `« ${a.name} » de nouveau proposé`,
    a.active && a.machine_count ? `${a.machine_count} machine(s) y restent classées` : undefined);

  const remove = async () => {
    if (!confirm) return;
    if (await call(`/api/machine-areas/${confirm.id}`, { method: "DELETE" }, `« ${confirm.name} » supprimé du référentiel`)) setConfirm(null);
  };

  return (
    <Card padded={false} className="overflow-hidden">
      <CardHeader
        className="p-4 sm:p-5 pb-3 border-b border-slate-100 mb-0"
        title={tr("Emplacements du parc")}
        subtitle={tr("Le classement que le registre utilise : plante → sous-site → zone de process. Les machines déjà classées suivent le renommage.")}
        action={<Button size="sm" variant="ghost" icon="refresh" onClick={reload} loading={loading}>{tr("Recharger")}</Button>}
      />
      {error ? <div className="p-4"><ErrorState message={error} onRetry={reload} /></div> : null}
      <div className="grid lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
        {groups.map(g => (
          <section key={g.kind} className="p-4 sm:p-5">
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="text-[13px] font-bold text-slate-800">{tr(AREA_KIND_FR[g.kind].label)}</h4>
              <span className="text-[11px] text-slate-500">{g.rows.filter(r => r.active).length} actif(s)</span>
            </div>
            <p className="text-[11.5px] text-slate-500 mt-0.5 mb-3">{g.note}</p>

            {canEdit && g.writable ? (
              <div className="flex gap-2 mb-3">
                <Input value={draft[g.kind]} onChange={e => setDraft(d => ({ ...d, [g.kind]: e.target.value }))}
                  placeholder={g.kind === "subsite" ? "Hall 3, LTN3…" : "Câblage, Contrôle final…"}
                  onKeyDown={e => { if (e.key === "Enter") add(g.kind); }} />
                <Button size="sm" icon="plus" loading={busy === "/api/machine-areas"} onClick={() => add(g.kind)}>{tr("Ajouter")}</Button>
              </div>
            ) : null}

            {loading && !g.rows.length ? (
              // rien n'est encore arrivé : le dire vaut mieux qu'afficher « aucun emplacement »,
              // qui serait une affirmation fausse sur un serveur qui en a dix
              <ul className="space-y-1.5" aria-busy="true">
                {[0, 1, 2].map(i => <li key={i} className="h-9 rounded-lg bg-slate-100/80 animate-pulse" />)}
              </ul>
            ) : !g.rows.length ? (
              <EmptyState compact icon="pin" title={tr("Aucun emplacement")}
                description={g.kind === "subsite" ? "Ajoutez les sous-sites de votre plante pour pouvoir y classer les machines." : "Le référentiel de zones est vide côté serveur."} />
            ) : (
              <ul className="space-y-1.5">
                {g.rows.map(a => (
                  <li key={a.id} className={cn("flex items-center gap-2 rounded-lg border px-2.5 py-2",
                    a.active ? "border-slate-200 bg-white" : "border-dashed border-slate-300 bg-slate-50")}>
                    {renaming?.id === a.id ? (
                      <>
                        <Input autoFocus value={renaming.value} onChange={e => setRenaming({ id: a.id, value: e.target.value })}
                          onKeyDown={e => { if (e.key === "Enter") rename(a); else if (e.key === "Escape") setRenaming(null); }} />
                        <Button size="sm" onClick={() => rename(a)}>{tr("Valider")}</Button>
                        <Button size="sm" variant="ghost" onClick={() => setRenaming(null)}>{tr("Annuler")}</Button>
                      </>
                    ) : (
                      <>
                        <span className={cn("text-[12.5px] font-semibold", a.active ? "text-slate-800" : "text-slate-400 line-through")}>{a.name}</span>
                        <code className="text-[10.5px] text-slate-400">{a.code}</code>
                        {a.site_code !== "*" && a.site_code !== site ? <Badge color="amber">{a.site_code}</Badge> : null}
                        {!a.active ? <Badge color="slate">{tr("désactivé")}</Badge> : null}
                        <span className="ml-auto text-[11px] text-slate-500 whitespace-nowrap">{a.machine_count ?? 0} machine(s)</span>
                        {canEdit && g.writable ? (
                          <span className="flex items-center gap-0.5">
                            <Button size="sm" variant="ghost" icon="edit" onClick={() => setRenaming({ id: a.id, value: a.name })} aria-label={`Renommer ${a.name}`} />
                            <Button size="sm" variant="ghost" icon={a.active ? "x" : "check"} onClick={() => toggle(a)} loading={busy === `/api/machine-areas/${a.id}`}
                              aria-label={a.active ? `Retirer ${a.name} des choix` : `Réactiver ${a.name}`} />
                            {(a.machine_count ?? 0) === 0 ? (
                              <Button size="sm" variant="ghost" icon="trash" onClick={() => setConfirm(a)} aria-label={`Supprimer ${a.name}`} />
                            ) : (
                              <span title={`${a.machine_count} machine(s) y sont classées : reclassez-les avant de supprimer`} className="px-1 text-slate-300"><Icon name="lock" className="w-3.5 h-3.5" /></span>
                            )}
                          </span>
                        ) : null}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} onConfirm={remove} busy={busy === `/api/machine-areas/${confirm?.id}`}
        title={tr("Supprimer cet emplacement ?")} confirmLabel={tr("Supprimer")}
        message={`« ${confirm?.name} » sera retiré du référentiel. Le refus d’une entrée encore utilisée par des machines est normal : elles perdraient leur classement.`} />
    </Card>
  );
}
