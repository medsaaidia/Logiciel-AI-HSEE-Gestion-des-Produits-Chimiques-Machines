export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.includes('T') || iso.includes('Z') ? iso : iso + 'Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function relativeTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso.includes('T') || iso.includes('Z') ? iso : iso + 'Z').getTime();
  const s = Math.round((Date.now() - d) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 2592000) return `${Math.round(s / 86400)} d ago`;
  return formatDate(iso);
}

export function daysUntil(iso?: string | null): number | null {
  if (!iso) return null;
  const target = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - Date.now()) / 86400_000);
}

export function sdsStatus(expiry?: string | null): 'expired' | 'expiring' | 'current' | 'none' {
  const d = daysUntil(expiry);
  if (d === null) return 'none';
  if (d < 0) return 'expired';
  if (d <= 60) return 'expiring';
  return 'current';
}

export function stockStatus(row: { quantity: number; min_level: number; expiry_date?: string | null; status?: string }): 'expired' | 'low' | 'ok' {
  if (row.expiry_date && daysUntil(row.expiry_date)! < 0) return 'expired';
  if (row.min_level > 0 && row.quantity <= row.min_level) return 'low';
  return 'ok';
}

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export function formatQty(n: number): string {
  if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (Math.abs(n) >= 10_000) return (n / 1000).toFixed(1) + 'k';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

export function bytesLabel(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(2) + ' MB';
}

export function csvEscape(v: any): string {
  const raw = v === null || v === undefined ? '' : String(v);
  // Neutralize spreadsheet formula injection (=, +, -, @, TAB, CR) on non-numeric strings.
  const isNumeric = typeof v === 'number' ? Number.isFinite(v) : /^[+-]?\d+(\.\d+)?$/.test(raw);
  const s = !isNumeric && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function toCsv(headers: string[], rows: any[][]): string {
  return [headers.map(csvEscape).join(','), ...rows.map(r => r.map(csvEscape).join(','))].join('\n');
}

export function downloadText(fileName: string, content: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob(['\uFEFF' + content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const HAZARD_COLORS: Record<string, string> = {
  critical: 'bg-red-50 text-red-700 ring-red-200',
  high: 'bg-orange-50 text-orange-700 ring-orange-200',
  medium: 'bg-amber-50 text-amber-700 ring-amber-200',
  low: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
};

export const STATUS_COLORS: Record<string, string> = {
  active: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  current: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  healthy: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  compliant: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  low: 'bg-amber-50 text-amber-700 ring-amber-200',
  expiring: 'bg-amber-50 text-amber-700 ring-amber-200',
  warning: 'bg-amber-50 text-amber-700 ring-amber-200',
  restricted: 'bg-amber-50 text-amber-700 ring-amber-200',
  probation: 'bg-amber-50 text-amber-700 ring-amber-200',
  quarantine: 'bg-purple-50 text-purple-700 ring-purple-200',
  draft: 'bg-slate-100 text-slate-600 ring-slate-200',
  maintenance: 'bg-slate-100 text-slate-600 ring-slate-200',
  discontinued: 'bg-slate-100 text-slate-500 ring-slate-200',
  blocked: 'bg-red-50 text-red-700 ring-red-200',
  expired: 'bg-red-50 text-red-700 ring-red-200',
  critical: 'bg-red-50 text-red-700 ring-red-200',
  non_compliant: 'bg-red-50 text-red-700 ring-red-200',
  waste: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  out: 'bg-red-50 text-red-700 ring-red-200',
};
