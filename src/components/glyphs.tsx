'use client';
// GHS pictograms (official UN/UNECE artwork), ISO 7010 mandatory EPI signs and the
// NFPA 704 hazard diamond. All three render from vector path data, never raster icons.
import { GHS_ART, GHS_PAINT, type GhsKey } from '@/lib/ghs-pictograms';
import { PPE_SIGNS, PPE_SIGN_LABELS, PPE_SIGN_PAINT, type PpeSignKey } from '@/lib/iso-7010';
import { WARN_SIGNS, WARN_SIGN_LABELS, WARN_SIGN_PAINT, type WarnSignKey } from '@/lib/iso-7010-warn';

export function GhsPictogram({ name, className = 'w-11 h-11', title }: { name: string; className?: string; title?: string }) {
  const art = (GHS_ART as Record<string, (typeof GHS_ART)[GhsKey] | undefined>)[name];
  if (!art) return null;
  return (
    <span className="inline-flex flex-col items-center gap-1" title={title}>
      <svg viewBox={`0 0 ${art.vb} ${art.vb}`} className={className} aria-hidden="true">
        {art.pieces.map((p, i) => (
          <path
            key={i}
            d={p.d}
            fill={p.fill ? GHS_PAINT[p.fill] : 'none'}
            stroke={p.stroke ? GHS_PAINT[p.stroke] : undefined}
            strokeWidth={p.stroke ? p.sw : undefined}
            transform={p.k ? `scale(${p.k})` : undefined}
          />
        ))}
      </svg>
      {title ? <span className="text-[9.5px] font-medium text-slate-600 leading-tight text-center max-w-[74px]">{title}</span> : null}
    </span>
  );
}

const NFPA_FILL = { blue: '#2f6fed', red: '#e02424', yellow: '#ffd400', white: '#f8fafc' };

export function NfpaDiamond({ h, f, r, s = 0, className = 'w-24 h-24' }: { h: number; f: number; r: number; s?: number; className?: string }) {
  const n = (x: number) => (x > 9 ? 'W' : String(x));
  return (
    <svg viewBox="0 0 100 100" className={className} aria-label="NFPA 704 hazard diamond">
      <polygon points="50,3 74,27 50,51 26,27" fill={NFPA_FILL.red} stroke="#111" strokeWidth="2.5" />
      <polygon points="74,27 97,50 74,73 50,51" fill={NFPA_FILL.yellow} stroke="#111" strokeWidth="2.5" />
      <polygon points="50,51 74,73 50,97 26,73" fill={NFPA_FILL.white} stroke="#111" strokeWidth="2.5" />
      <polygon points="26,27 50,51 26,73 3,50" fill={NFPA_FILL.blue} stroke="#111" strokeWidth="2.5" />
      <text x="50" y="42" textAnchor="middle" fontSize="22" fontWeight="bold" fill="#111" fontFamily="Arial">{n(f)}</text>
      <text x="50" y="86" textAnchor="middle" fontSize="22" fontWeight="bold" fill="#111" fontFamily="Arial">{n(r)}</text>
      <text x="17" y="58" textAnchor="middle" fontSize="22" fontWeight="bold" fill="#111" fontFamily="Arial">{n(h)}</text>
      <text x="83" y="58" textAnchor="middle" fontSize="16" fontWeight="bold" fill="#111" fontFamily="Arial">{s || 0}</text>
    </svg>
  );
}

/**
 * ISO 7010 mandatory-action sign (white symbol on the obligation blue disc).
 * `sign` is a semantic key from PPE_SIGNS; `caption` adds the standard safety
 * phrase underneath, exactly as it appears on posted signage.
 */
export function PpePictogram({ sign, className = 'w-11 h-11', caption, title }: {
  sign: string; className?: string; caption?: 'fr' | 'en' | 'ar'; title?: string;
}) {
  const art = (PPE_SIGNS as Partial<Record<string, typeof PPE_SIGNS[PpeSignKey]>>)[sign];
  if (!art) return null;
  const label = PPE_SIGN_LABELS[sign as PpeSignKey];
  return (
    <span className="inline-flex flex-col items-center gap-1" title={title ?? `${label.iso} — ${label.fr}`}>
      <svg viewBox={`0 0 ${art.vb} ${art.vb}`} className={className} role="img"
        aria-label={`${label.iso} ${label.fr}`}>
        {art.pieces.map((p, i) => (
          <path key={i} d={p.d} fill={PPE_SIGN_PAINT[p.fill]} fillRule={p.rule ?? 'evenodd'} />
        ))}
      </svg>
      {caption ? (
        <span dir={caption === 'ar' ? 'rtl' : undefined}
          className="text-[9.5px] font-medium text-slate-600 leading-tight text-center max-w-[104px]">
          {label[caption]}
        </span>
      ) : null}
    </span>
  );
}

/**
 * ISO 7010 warning sign (black symbol in the amber triangle) — the danger pictograms the
 * workstation sheet prints next to each hazard cell.
 *
 * The black border of the frame is drawn here rather than taken from the source SVG: the Commons
 * files carry it as an independent stroked outline, and pdf-lib fills paths without stroking them,
 * so a baked-in border would render on screen and vanish in print. One border rule for both media
 * keeps the posted sheet and the screen identical.
 */
export function DangerPictogram({ sign, className = 'w-9 h-9', caption, title, withCaption }: {
  sign: string | null | undefined; className?: string; caption?: 'fr' | 'en'; title?: string; withCaption?: boolean;
}) {
  const art = sign ? (WARN_SIGNS as Partial<Record<string, (typeof WARN_SIGNS)[WarnSignKey]>>)[sign] : undefined;
  if (!art) return null;
  const label = WARN_SIGN_LABELS[sign as WarnSignKey];
  return (
    <span className="inline-flex flex-col items-center gap-0.5" title={title ?? `${label.iso} — ${label.fr}`}>
      <svg viewBox={`0 0 ${art.vb} ${art.vb}`} className={className} role="img"
        aria-label={label ? `${label.iso} ${caption && caption !== 'fr' ? label.en : label.fr}` : undefined}>
        {art.pieces.map((p, i) => (
          <path key={i} d={p.d}
            fill={WARN_SIGN_PAINT[p.fill] ?? WARN_SIGN_PAINT.black}
            stroke={p.fill === 'frame' ? WARN_SIGN_PAINT.black : undefined}
            strokeWidth={p.fill === 'frame' ? 13 : undefined}
            strokeLinejoin="round"
          />
        ))}
      </svg>
      {(withCaption ?? !!caption) ? (
        <span className="text-[9.5px] font-medium text-slate-600 leading-tight text-center max-w-[104px]">
          {label[caption ?? 'fr']}
        </span>
      ) : null}
    </span>
  );
}

/** Le catalogue des signes disponibles, pour un sélecteur (l'éditeur de la page au poste). */
export const DANGER_SIGN_KEYS = Object.keys(WARN_SIGN_LABELS) as WarnSignKey[];
export const dangerSignLabel = (k: string) => WARN_SIGN_LABELS[k as WarnSignKey];
