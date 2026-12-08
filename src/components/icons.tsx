'use client';
import type { ReactNode } from 'react';

const P: Record<string, ReactNode> = {
  camera: (<><path d="M4 7h3l1.5-2h7L17 7h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z"/><circle cx="12" cy="14" r="3.4"/></>),
  grid: (<><rect x="3" y="3" width="7.5" height="7.5" rx="1.4"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.4"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.4"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.4"/></>),
  list: (<><path d="M9 6h12M9 12h12M9 18h12"/><path d="M3.5 6h.1M3.5 12h.1M3.5 18h.1"/></>),
  dashboard: (<><rect x="3" y="3" width="7.5" height="8" rx="1.5" /><rect x="13.5" y="3" width="7.5" height="5" rx="1.5" /><rect x="13.5" y="10.5" width="7.5" height="10.5" rx="1.5" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" /></>),
  flask: (<><path d="M9 3h6" /><path d="M10 3v6.2L4.7 18.6A2 2 0 0 0 6.4 21.6h11.2a2 2 0 0 0 1.7-3L14 9.2V3" /><path d="M7.5 15h9" /></>),
  box: (<><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" /><path d="M3 8l9 5 9-5" /><path d="M12 13v8" /></>),
  pin: (<><path d="M12 21.5s7-6.4 7-11.3A7 7 0 1 0 5 10.2c0 4.9 7 11.3 7 11.3z" /><circle cx="12" cy="10" r="2.6" /></>),
  truck: (<><path d="M2 5h12v11H2z" /><path d="M14 9h4.2L21 12v4h-7" /><circle cx="6" cy="18.5" r="2" /><circle cx="17.5" cy="18.5" r="2" /><path d="M8 18.5h7.5" /></>),
  book: (<><path d="M2.5 4.5h5.6A3.4 3.4 0 0 1 11.5 8v12.5a3.2 3.2 0 0 0-3.2-2.3H2.5z" /><path d="M21.5 4.5h-5.6a3.4 3.4 0 0 0-3.4 3.5v12.5a3.2 3.2 0 0 1 3.2-2.3h5.8z" /></>),
  shield: (<><path d="M12 21.7s7.6-3.4 7.6-9.7V5.3L12 2.4 4.4 5.3V12c0 6.3 7.6 9.7 7.6 9.7z" /><path d="M8.8 11.9l2.4 2.4 4.2-4.6" /></>),
  file: (<><path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z" /><path d="M14 2.5V8h5.5" /><path d="M8.5 13h7M8.5 17h7M8.5 9h2.5" /></>),
  chart: (<><path d="M3 21h18" /><path d="M6 21V11" /><path d="M11 21V5" /><path d="M16 21v-7" /><path d="M21 21H3" /></>),
  history: (<><path d="M3.2 12a8.8 8.8 0 1 0 2.6-6.3L3 8.4" /><path d="M3 3.4v5h5" /><path d="M12 7.5V12l3.2 2.6" /></>),
  users: (<><path d="M16 21v-2a4 4 0 0 0-4-4H6.5a4 4 0 0 0-4 4v2" /><circle cx="9.2" cy="7" r="3.8" /><path d="M21.5 21v-2a4 4 0 0 0-3-3.8" /><path d="M15.5 3.3a4 4 0 0 1 0 7.5" /></>),
  search: (<><circle cx="11" cy="11" r="7" /><path d="M20.5 20.5L16 16" /></>),
  bell: (<><path d="M18 8.5a6 6 0 0 0-12 0c0 6.7-2.7 8.7-2.7 8.7h17.4S18 15.2 18 8.5" /><path d="M13.7 20.7a2 2 0 0 1-3.4 0" /></>),
  plus: (<><path d="M12 5v14M5 12h14" /></>),
  edit: (<><path d="M16.8 3.5a2.6 2.6 0 1 1 3.7 3.7L7.5 20.2 2.6 21.6l1.4-4.9z" /></>),
  trash: (<><path d="M3.5 6h17" /><path d="M8.5 6V4.4A1.9 1.9 0 0 1 10.4 2.5h3.2a1.9 1.9 0 0 1 1.9 1.9V6" /><path d="M18.5 6l-.9 13.5a2 2 0 0 1-2 1.9H8.4a2 2 0 0 1-2-1.9L5.5 6" /><path d="M10 10.5v6M14 10.5v6" /></>),
  download: (<><path d="M21 15.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3.5" /><path d="M7.5 10.5L12 15l4.5-4.5" /><path d="M12 15V3" /></>),
  upload: (<><path d="M21 15.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3.5" /><path d="M7.5 8.5L12 4l4.5 4.5" /><path d="M12 4v11" /></>),
  printer: (<><path d="M6.5 9V2.5h11V9" /><path d="M6.5 18H4.5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h15a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6.5" y="14" width="11" height="7.5" rx="1" /></>),
  x: (<><path d="M18 6L6 18M6 6l12 12" /></>),
  menu: (<><path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h17" /></>),
  logout: (<><path d="M9.5 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4.5" /><path d="M16 16.5l4.5-4.5L16 7.5" /><path d="M20.5 12H9.5" /></>),
  alert: (<><path d="M10.3 3.9L1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9.5v4.2M12 17.3h.01" /></>),
  check: (<><path d="M21.8 11V12a9.8 9.8 0 1 1-5.8-8.9" /><path d="M21.8 4L12 13.8l-2.9-2.9" /></>),
  info: (<><circle cx="12" cy="12" r="9.3" /><path d="M12 11v5.5M12 7.7h.01" /></>),
  eye: (<><path d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" /></>),
  clock: (<><circle cx="12" cy="12" r="9.3" /><path d="M12 6.8V12l3.6 2.6" /></>),
  droplet: (<><path d="M12 2.7l5.6 5.7a8 8 0 1 1-11.3 0z" /></>),
  flame: (<><path d="M12 21.5a6.7 6.7 0 0 0 6.7-6.7c0-5-4.4-7.7-6.2-12.3-.3 2.9-1.9 4.7-3.6 6.2-1.7 1.5-3.6 3.3-3.6 6.1A6.7 6.7 0 0 0 12 21.5z" /></>),
  wind: (<><path d="M3 8.5h9.5a3 3 0 1 0-3-3" /><path d="M3 12.5h14a3 3 0 1 1-3 3" /><path d="M3 16.5h6.5a2.5 2.5 0 1 1-2.5 2.5" /></>),
  lock: (<><rect x="4.5" y="10.5" width="15" height="11" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>),
  mail: (<><rect x="2.5" y="5" width="19" height="14.5" rx="2" /><path d="M3 6.5l8.4 6a1.2 1.2 0 0 0 1.3 0l8.4-6" /></>),
  star: (<><path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z" /></>),
  chevronDown: (<><path d="M6 9.5l6 6 6-6" /></>),
  chevronLeft: (<><path d="M14.5 6l-6 6 6 6" /></>),
  chevronRight: (<><path d="M9.5 6l6 6-6 6" /></>),
  filter: (<><path d="M21.5 4h-19L9.5 12.6V19l5 2.2v-8.6z" /></>),
  building: (<><rect x="4.5" y="3" width="15" height="18.5" rx="1.5" /><path d="M9 7.5h2M13 7.5h2M9 11.5h2M13 11.5h2M9 15.5h2M13 15.5h2" /><path d="M10.5 21.5v-3h3v3" /></>),
  refresh: (<><path d="M20.8 12a8.8 8.8 0 1 1-2.6-6.3" /><path d="M21 3.4v5h-5" /></>),
  external: (<><path d="M18 13.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5.5" /><path d="M14.5 3H21v6.5" /><path d="M10.5 13.5L21 3" /></>),
  settings: (<><circle cx="12" cy="12" r="3.2" /><path d="M19.6 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-3-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-3l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.4 1z" /></>),
  hazard: (<><path d="M12 2.5L2.5 21h19z" /><path d="M12 10v4.5M12 17.6h.01" /></>),
  gloves: (<><path d="M6 21c-1.8-1.5-3-4-3-7 0-1.5.5-3 1.5-4.2L7 7.5V3.8a1.4 1.4 0 0 1 2.8 0v3.4-4a1.4 1.4 0 0 1 2.8 0v4-3.4a1.4 1.4 0 0 1 2.8 0v4-2.5a1.4 1.4 0 0 1 2.8 0V14c0 4.4-2.1 6-4 7z" /></>),
  medkit: (<><rect x="2.5" y="7" width="19" height="13.5" rx="2" /><path d="M8.5 7V5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2" /><path d="M12 11v5.5M9.5 13.8h5" /></>),
  trashWaste: (<><path d="M3.5 6.5h17" /><path d="M8 6.5l.8-3h6.4l.8 3" /><path d="M5.5 6.5l1 13a2 2 0 0 0 2 1.8h7a2 2 0 0 0 2-1.8l1-13" /><path d="M10 11v6M14 11v6" /></>),
  arrowRight: (<><path d="M4 12h16M14 6l6 6-6 6" /></>),
  layers: (<><path d="M12 2.5L2.5 7.7 12 13l9.5-5.3z" /><path d="M2.5 12.5L12 17.8l9.5-5.3" /><path d="M2.5 17.3L12 22.5l9.5-5.2" /></>),
  sparkle: <><path d="M12 3l1.9 4.6L18.5 9.5 13.9 11.4 12 16l-1.9-4.6L5.5 9.5 10.1 7.6z" /><path d="M18.5 15.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z" /></>,
  clipboard: (<><rect x="5" y="4.5" width="14" height="17" rx="2" /><path d="M9 4.5a3 3 0 0 1 6 0" /><path d="M9 11h6M9 15h6" /></>),
};

export type IconName = keyof typeof P | string;

export function Icon({ name, className = 'w-5 h-5', strokeWidth = 1.8 }: { name: IconName; className?: string; strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {P[name] ?? P.info}
    </svg>
  );
}

/** LEONI wordmark logo */
export function LeoniLogo({ className = '', light = false }: { className?: string; light?: boolean }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <svg width="30" height="30" viewBox="0 0 40 40" aria-hidden="true">
        <rect x="2" y="2" width="36" height="36" rx="8" fill={light ? '#ffffff' : '#1451de'} />
        <path d="M11 10v18.5c0 1.6 1.3 3 3 3h10" stroke={light ? '#1451de' : '#ffffff'} strokeWidth="4.2" strokeLinecap="round" fill="none" />
        <circle cx="27.5" cy="13.5" r="4.5" fill={light ? '#1451de' : '#ffffff'} />
      </svg>
      <div className="leading-none">
        <div className={`font-extrabold tracking-tight text-[17px] ${light ? 'text-white' : 'text-slate-900'}`}>LEONI</div>
        <div className={`text-[10px] font-semibold tracking-[0.14em] uppercase ${light ? 'text-blue-200' : 'text-brand-600'}`}>HSEE Platform</div>
      </div>
    </div>
  );
}
