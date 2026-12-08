'use client';
import { cn, formatQty } from '@/lib/utils';
import { useLang } from '@/components/lang';

export interface DonutSlice { label: string; value: number; color: string }

export function DonutChart({ data, size = 168, thickness = 22, centerLabel, centerValue }: {
  data: DonutSlice[]; size?: number; thickness?: number; centerLabel?: string; centerValue?: React.ReactNode;
}) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={thickness} />
          {data.map((d, i) => {
            const len = (d.value / total) * c;
            const el = (
              <circle
                key={i}
                cx={size / 2} cy={size / 2} r={r} fill="none"
                stroke={d.color} strokeWidth={thickness}
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
                className="transition-all duration-700"
                strokeLinecap="butt"
              />
            );
            offset += len;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="text-2xl font-extrabold text-slate-900 leading-none tabular">{centerValue ?? total}</div>
          {centerLabel ? <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400 mt-1">{centerLabel}</div> : null}
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-x-3.5 gap-y-1.5">
        {data.map((d, i) => (
          <span key={i} className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-600 font-medium">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: d.color }} />
            {d.label} <b className="text-slate-800 tabular">{d.value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

export function BarList({ data, max, unit, className }: {
  data: { label: string; value: number; sub?: string; color?: string }[];
  max?: number; unit?: string; className?: string;
}) {
  const { tr } = useLang();
  const peak = max ?? Math.max(1, ...data.map(d => d.value));
  return (
    <div className={cn('space-y-3', className)}>
      {data.map((d, i) => (
        <div key={i}>
          <div className="flex items-baseline justify-between gap-3 mb-1">
            <span className="text-[12.5px] font-semibold text-slate-700 truncate">{d.label}</span>
            <span className="text-[12px] font-bold text-slate-900 tabular shrink-0">
              {formatQty(d.value)}{unit ? <span className="text-slate-400 font-medium"> {unit}</span> : null}
              {d.sub ? <span className="text-slate-400 font-normal"> · {d.sub}</span> : null}
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full transition-all duration-700"
              style={{ width: `${(d.value / peak) * 100}%`, background: d.color ?? 'linear-gradient(90deg,#1b67f1,#59a9ff)' }} />
          </div>
        </div>
      ))}
      {!data.length ? <p className="text-xs text-slate-400 py-3 text-center">{tr("Aucune donnée disponible")}</p> : null}
    </div>
  );
}

/** Compact vertical column chart with labels underneath */
export function ColumnChart({ data, height = 140, unit }: { data: { label: string; value: number; color?: string }[]; height?: number; unit?: string }) {
  const peak = Math.max(1, ...data.map(d => d.value));
  return (
    <div className="flex items-end gap-2.5 w-full" style={{ height }}>
      {data.map((d, i) => (
        <div key={i} className="flex-1 flex flex-col items-center justify-end h-full min-w-0 group">
          <span className="text-[11px] font-bold text-slate-700 mb-1 tabular opacity-0 group-hover:opacity-100 transition-opacity absolute -top-1 bg-slate-800 text-white rounded px-1.5 py-0.5">{d.value}{unit ?? ''}</span>
          <div className="w-full rounded-t-md transition-all duration-700 relative"
            style={{ height: `${Math.max(6, (d.value / peak) * 78)}%`, background: d.color ?? 'linear-gradient(180deg,#59a9ff,#1b67f1)' }} />
          <span className="text-[10.5px] text-slate-500 font-medium mt-1.5 truncate w-full text-center">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Horizontal meter e.g. compliance score */
export function ScoreMeter({ value, className }: { value: number; className?: string }) {
  const tone = value >= 90 ? 'bg-emerald-500' : value >= 70 ? 'bg-amber-500' : 'bg-red-500';
  const text = value >= 90 ? 'text-emerald-600' : value >= 70 ? 'text-amber-600' : 'text-red-600';
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <div className="h-2 grow rounded-full bg-slate-100 overflow-hidden">
        <div className={cn('h-full rounded-full transition-all duration-700', tone)} style={{ width: `${value}%` }} />
      </div>
      <span className={cn('text-[13px] font-extrabold tabular w-10 text-right', text)}>{value}%</span>
    </div>
  );
}
