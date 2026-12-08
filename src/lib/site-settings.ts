/*
 * Per-site settings — emergency numbers used by the "FDS simplifiée" generator
 * and editable from the /sites admin page. Defaults mirror the LEONI template
 * (SOS 31394005 · Protection civile 198 · Infirmerie 31394004 · HSEE 31394052).
 */
import { all, get, run } from './db';
import { DEFAULT_SITE as DEFAULT_SITE_FALLBACK, SITE_CODES } from './sites';

// The shape, the fallback values and the wording live in ./emergency (importable from
// client components, since this module opens SQLite).
import { DEFAULT_EMERGENCY, EMERGENCY_FIELDS, formatEmergency, type EmergencyLang, type EmergencyNumbers } from './emergency';

export type { EmergencyNumbers };
export { DEFAULT_EMERGENCY, EMERGENCY_FIELDS };

const NUM_RE = /^[0-9+()\-/\s]{3,24}$/;

export function isValidSite(code: string): boolean {
  return (SITE_CODES as readonly string[]).includes(code);
}

/** Sanitize a user-provided phone-like value; falls back to the default. */
function cleanNumber(v: unknown, fallback: string): string {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return NUM_RE.test(s) ? s : fallback;
}

/** Emergency numbers for a site (defaults when the site has no saved row). */
export function getEmergency(site: string): EmergencyNumbers {
  const row = get<Partial<EmergencyNumbers>>(
    'SELECT fire_number, civil_number, injury_number, hsee_number FROM site_settings WHERE site_code = ?',
    site
  );
  if (!row) return { ...DEFAULT_EMERGENCY };
  return {
    fire_number: cleanNumber(row.fire_number, DEFAULT_EMERGENCY.fire_number),
    civil_number: cleanNumber(row.civil_number, DEFAULT_EMERGENCY.civil_number),
    injury_number: cleanNumber(row.injury_number, DEFAULT_EMERGENCY.injury_number),
    hsee_number: cleanNumber(row.hsee_number, DEFAULT_EMERGENCY.hsee_number),
  };
}

/** Validate + sanitize a partial update; throws with the offending field name. */
export function sanitizeEmergency(input: Partial<EmergencyNumbers>): EmergencyNumbers {
  const out = { ...DEFAULT_EMERGENCY };
  for (const f of EMERGENCY_FIELDS) {
    const v = input[f];
    if (v === undefined) continue;
    const s = String(v ?? '').replace(/\s+/g, ' ').trim();
    if (!NUM_RE.test(s)) throw new Error(`Invalid value for ${f} (digits, +, -, (, ), / only, 3–24 chars)`);
    out[f] = s;
  }
  return out;
}

/** Upsert emergency numbers for a site. */
export function setEmergency(site: string, values: EmergencyNumbers, userId?: number | null): EmergencyNumbers {
  run(
    `INSERT INTO site_settings (site_code, fire_number, civil_number, injury_number, hsee_number, updated_at, updated_by)
     VALUES (?,?,?,?,?,datetime('now'),?)
     ON CONFLICT(site_code) DO UPDATE SET
       fire_number=excluded.fire_number, civil_number=excluded.civil_number,
       injury_number=excluded.injury_number, hsee_number=excluded.hsee_number,
       updated_at=datetime('now'), updated_by=excluded.updated_by`,
    site, values.fire_number, values.civil_number, values.injury_number, values.hsee_number, userId ?? null
  );
  return values;
}

/** All sites with label/note + merged emergency numbers (for GET /api/sites). */
export function listSitesWithSettings(meta: Record<string, { label: string; note?: string }>) {
  const rows = allSettings();
  return Object.keys(meta).map((code) => {
    const row = rows.get(code);
    return {
      code,
      label: meta[code].label,
      note: meta[code].note ?? '',
      emergency: row
        ? {
            fire_number: cleanNumber(row.fire_number, DEFAULT_EMERGENCY.fire_number),
            civil_number: cleanNumber(row.civil_number, DEFAULT_EMERGENCY.civil_number),
            injury_number: cleanNumber(row.injury_number, DEFAULT_EMERGENCY.injury_number),
            hsee_number: cleanNumber(row.hsee_number, DEFAULT_EMERGENCY.hsee_number),
          }
        : { ...DEFAULT_EMERGENCY },
      updated_at: (row as any)?.updated_at ?? null,
      is_default: !row,
    };
  });
}

function allSettings() {
  const map = new Map<string, any>();
  for (const r of all<any>('SELECT * FROM site_settings')) map.set(r.site_code, r);
  return map;
}

/**
 * Does this plant actually have its own row? A sheet may print the plant's numbers or say loudly that
 * none are recorded, but it must never quietly substitute the template ones — that is the one case
 * where "same source, same numbers" would be a lie. `fds-simple` prints defaults, the workstation
 * sheet prints a red band: both ask *this* function which of the two situations they are in.
 */
export function hasEmergency(site: string | null | undefined): boolean {
  const code = isValidSite(String(site ?? '')) ? String(site) : DEFAULT_SITE_FALLBACK;
  return !!get<{ n: number }>('SELECT COUNT(*) AS n FROM site_settings WHERE site_code = ?', code)?.n;
}

/** Numbers for a site, blank/unknown site falling back to the default plant. */
export function emergencyFor(site: string | null | undefined): EmergencyNumbers {
  return getEmergency(isValidSite(String(site ?? '')) ? String(site) : DEFAULT_SITE_FALLBACK);
}

/** The same numbers already written as a sentence in the given language. */
export function emergencyLine(site: string | null | undefined, lang: EmergencyLang = 'fr'): string {
  return formatEmergency(emergencyFor(site), lang);
}
