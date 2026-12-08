'use client';
/*
 * Keeps notifications current without a background service: at most once every 30 minutes
 * per browser session, the app quietly asks the server to re-evaluate the alerts (which also
 * flushes the mail queue). A save performs the same sweep inline, so this is only the
 * catch-up path for alerts that mature with time — expiring SDS, the monthly count.
 * Set HSEE_ALERT_PUMP=0 to switch it off.
 */
import { useEffect } from 'react';

const KEY = 'hsee.a…mp.at';
const EVERY_MS = 30 * 60 * 1000;

export default function AlertPump() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_HSEE_ALERT_PUMP === '0') return;
    let cancelled = false;
    const go = () => {
      const last = Number(localStorage.getItem(KEY) ?? 0);
      if (Date.now() - last < EVERY_MS) return;
      localStorage.setItem(KEY, String(Date.now()));
      fetch('/api/alerts/sweep', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (!cancelled && d?.mail?.sent) console.debug('[hsee] alertes:', d.found, '· mails envoyés:', d.mail.sent); })
        .catch(() => { /* a laptop offline must never break a screen */ });
    };
    const t = setTimeout(go, 4000);
    return () => { cancelled = true; clearTimeout(t); };
  }, []);
  return null;
}
