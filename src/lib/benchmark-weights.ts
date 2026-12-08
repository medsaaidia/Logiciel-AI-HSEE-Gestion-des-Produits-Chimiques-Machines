/* Benchmark pillar definitions — kept in a client-safe module (no db imports) so the
 * HSEE Country Manager dashboard can display the same weights the server scores with. */

/** Relative weight of each benchmark pillar (sums to 1) */
export const PILLAR_WEIGHTS = { storage: 0.25, documentation: 0.3, sds: 0.25, alerts: 0.2 } as const;

export type PillarKey = keyof typeof PILLAR_WEIGHTS;

export const PILLARS: { key: PillarKey; label: string; hint: string; weight: number }[] = [
  { key: 'storage', label: 'Storage & segregation', hint: 'Mean storage-location compliance score', weight: PILLAR_WEIGHTS.storage },
  { key: 'documentation', label: 'Register & documents', hint: 'Mean per-chemical compliance (classification, PPE, waste, storage)', weight: PILLAR_WEIGHTS.documentation },
  { key: 'sds', label: 'SDS coverage', hint: 'Share of the register covered by a valid safety data sheet', weight: PILLAR_WEIGHTS.sds },
  { key: 'alerts', label: 'Alert pressure', hint: 'Open critical / high / medium alerts, net of penalties', weight: PILLAR_WEIGHTS.alerts },
];
