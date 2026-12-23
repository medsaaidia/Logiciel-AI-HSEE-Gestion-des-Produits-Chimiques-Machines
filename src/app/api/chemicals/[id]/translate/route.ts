import { NextRequest } from 'next/server';
import { get, all, run, nowIso } from '@/lib/db';
import { EDIT_ROLES } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import { own } from '@/lib/scope';
import { translateText, translateViaEndpoint, translateEngineConfigured, trKey } from '@/lib/sds-translate';
import { isKnownCode, clpText } from '@/lib/clp-phrases';

/**
 * POST /api/chemicals/{id}/translate   { target?: 'fr'|'ar', use_engine?: boolean, fields?: string[] }
 *
 * Fills the empty French/Arabic side of the trilingual fields of a chemical, in this
 * order — and never invents text:
 *   1. `translation_memory` (every sentence this plant already translated, once);
 *   2. the CLP sentence library (`src/lib/sds-translate.ts` + the H/P dictionary);
 *   3. an operator-configured engine (HSEE_TRANSLATE_URL, off by default).
 * Anything left is returned in `still_missing` for the HSEE team to type on the
 * trilingual tab; product names are *copied*, not translated (CLP art. 1.1 keeps the
 * product identifier unchanged).
 */
type Triple = { en?: string; fr?: string; ar?: string };

const TRIPLE_FIELDS = ['first_aid', 'environmental', 'disposal_method'];
const NESTED_FIELDS = ['emergency'];

function parseObj(v: any): Triple | Record<string, Triple> {
  if (v && typeof v === 'object') return v as any;
  try { return JSON.parse(String(v || '{}')); } catch { return {}; }
}

export const POST = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const num = Number(id);
  if (!Number.isFinite(num)) return bad('Invalid id');
  own.chemical(user, num);                       // 404 foreign row, 403 handled by scope
  const chem = get<any>('SELECT * FROM chemicals WHERE id = ?', num);
  if (!chem) return bad('Chemical not found', 404);

  const body = await readJson(req);
  const target: 'fr' | 'ar' = body.target === 'ar' ? 'ar' : 'fr';
  const useEngine = body.use_engine === true && translateEngineConfigured();
  const fields: string[] = Array.isArray(body.fields) && body.fields.length
    ? body.fields.filter((f: string) => TRIPLE_FIELDS.includes(f) || NESTED_FIELDS.includes(f))
    : [...TRIPLE_FIELDS, ...NESTED_FIELDS];

  const tm: Record<string, string> = {};
  for (const r of all<any>('SELECT source_hash, target_text FROM translation_memory WHERE target_lang = ?', target)) {
    tm[r.source_hash] = r.target_text;
  }
  const remember = (src: string, out: string, engine: string) => {
    run(`INSERT INTO translation_memory (source_hash, target_lang, source_text, target_text, engine, created_at)
         VALUES (?,?,?,?,?,?) ON CONFLICT(source_hash, target_lang) DO NOTHING`,
      trKey(src).slice(0, 240), target, src, out, engine, nowIso());
    tm[trKey(src).slice(0, 240)] = out;
  };

  const missing: string[] = [];
  let fromMemory = 0, fromLibrary = 0, fromEngine = 0;

  const fill = async (src: string): Promise<string | null> => {
    const s = String(src || '').trim();
    if (s.length < 4) return null;
    const key = trKey(s).slice(0, 240);
    if (tm[key]) { fromMemory++; return tm[key]; }
    const lib = translateText(s, target);
    if (lib.total && lib.covered === lib.total) { fromLibrary++; remember(s, lib.text, 'glossary'); return lib.text; }
    if (useEngine) {
      const out = await translateViaEndpoint(s, target);
      if (out) { fromEngine++; remember(s, out, 'engine'); return out; }
    }
    if (lib.covered > 0 && lib.text) { fromLibrary++; remember(s, lib.text, 'glossary-partial'); return lib.text; }
    missing.push(s.slice(0, 140));
    return null;
  };

  const patch: Record<string, string> = {};
  for (const f of fields) {
    const obj: any = parseObj(chem[f]);
    let touched = false;
    const applyTriple = (slot: Triple) => {
      const want = target === 'fr' ? 'fr' : 'ar';
      if (!String(slot[want] || '').trim() && String(slot.en || '').trim()) {
        return slot.en as string;
      }
      return null;
    };
    if (TRIPLE_FIELDS.includes(f)) {
      const src = applyTriple(obj as Triple);
      if (src) { const out = await fill(src); if (out) { (obj as Triple)[target] = out; touched = true; } }
      if (touched) patch[f] = JSON.stringify(obj);
    } else {
      for (const k of Object.keys(obj)) {
        const src = applyTriple(obj[k] as Triple);
        if (src) { const out = await fill(src); if (out) { (obj[k] as Triple)[target] = out; touched = true; } }
      }
      if (touched) patch[f] = JSON.stringify(obj);
    }
  }

  // section 2 phrases are never "missing": they resolve through the dictionary
  let codes: string[] = [];
  try { codes = JSON.parse(chem.h_statements || '[]'); } catch { codes = []; }
  const noPhrase = codes.filter((c: string) => !clpText(c, target));
  let namesFilled = 0;
  if (target === 'fr' && !String(chem.name_fr || '').trim() && String(chem.name_en || '').trim()) {
    patch.name_fr = chem.name_en; namesFilled++;              // identifier kept as-is
  }
  if (target === 'ar' && !String(chem.name_ar || '').trim() && String(chem.name_en || '').trim()) {
    patch.name_ar = chem.name_en; namesFilled++;
  }

  if (Object.keys(patch).length) {
    const cols = Object.keys(patch);
    run(`UPDATE chemicals SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      ...cols.map((c) => patch[c]), nowIso(), num);
    logAudit({
      userId: user.id, userName: user.name, action: 'update', entityType: 'chemical', entityId: num,
      entityLabel: chem.name_en, details: { translated: cols, target, from_memory: fromMemory, from_library: fromLibrary, from_engine: fromEngine },
    });
  }

  return ok({
    target,
    fields_written: Object.keys(patch),
    from_memory: fromMemory,
    from_library: fromLibrary,
    from_engine: fromEngine,
    engine_configured: translateEngineConfigured(),
    names_kept_as_identifier: namesFilled,
    still_missing: missing.slice(0, 20),
    still_missing_count: missing.length,
    codes_without_phrase: noPhrase,
    codes_outside_dictionary: codes.filter((c: string) => !isKnownCode(c)),
  });
});
