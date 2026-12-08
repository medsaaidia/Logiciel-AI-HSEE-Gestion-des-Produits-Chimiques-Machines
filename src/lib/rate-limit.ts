/*
 * Small in-process throttle for the credential endpoint.
 *
 * Single-process Node, so a Map is enough to stop password guessing and account
 * enumeration by volume; it is intentionally NOT a distributed limiter. If the app is
 * ever run with several replicas, move this to Redis (or the edge) and keep the API.
 */
type Bucket = { hits: number; first: number; blockedUntil?: number };

const WINDOW_MS = 10 * 60_000;   // 10 minutes
const MAX_HITS = 6;              // failures allowed in the window
const BLOCK_MS = 10 * 60_000;    // cooldown once the window is exhausted

const buckets = new Map<string, Bucket>();

/** @returns `null` when the attempt may proceed, otherwise the retry delay in seconds. */
export function checkLimit(key: string): number | null {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b) return null;
  if (b.blockedUntil && b.blockedUntil > now) return Math.ceil((b.blockedUntil - now) / 1000);
  if (now - b.first > WINDOW_MS) { buckets.delete(key); return null; }
  return null;
}

export function noteFailure(key: string): void {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now - b.first > WINDOW_MS) { buckets.set(key, { hits: 1, first: now }); return; }
  b.hits += 1;
  if (b.hits >= MAX_HITS) { b.blockedUntil = now + BLOCK_MS; b.hits = 0; b.first = now; }
}

export function clearLimit(key: string): void { buckets.delete(key); }

/** Periodic sweep so a long-lived process does not grow the map without bound. */
export function sweepLimits(): void {
  const now = Date.now();
  for (const [k, b] of buckets) if (now - b.first > WINDOW_MS * 2) buckets.delete(k);
}
