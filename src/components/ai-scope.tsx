/**
 * Publishes what the current screen is about, so the assistant drawer can ground its answer
 * without the page having to wire anything through props. Same technique as the plant scope
 * chip (`data-site-scope`): the value is in the very first render, before hydration.
 *
 *   <AiScope kind="chemical" id={chemical.id} label={`${chemical.ref} — ${chemical.name_fr}`} />
 *
 * Only ids are published — the drawer re-reads the facts server-side, through the scope
 * helpers, so a tampered attribute can never widen what the model is shown.
 */
export function AiScope({ kind, id, label }: { kind: string; id?: number | null; label?: string }) {
  return <div hidden data-ai-context={JSON.stringify({ kind, id: id ?? null, label: label ?? '' })} />;
}
