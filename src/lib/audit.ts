import { run } from './db';

export interface AuditInput {
  userId?: number | null;
  userName?: string;
  action: string;
  entityType: string;
  entityId?: number | null;
  entityLabel?: string;
  details?: Record<string, unknown>;
}

export function logAudit(input: AuditInput) {
  try {
    run(
      `INSERT INTO audit_log (user_id, user_name, action, entity_type, entity_id, entity_label, details)
       VALUES (?,?,?,?,?,?,?)`,
      input.userId ?? null,
      input.userName ?? 'system',
      input.action,
      input.entityType,
      input.entityId ?? null,
      input.entityLabel ?? '',
      JSON.stringify(input.details ?? {})
    );
  } catch (e) {
    console.error('audit log failed', e);
  }
}

/** Compute a lightweight diff between prev/next objects for audit details */
export function diff(prev: any, next: any, fields: string[]): Record<string, { from: any; to: any }> {
  const changes: Record<string, { from: any; to: any }> = {};
  for (const f of fields) {
    const a = prev?.[f];
    const b = next?.[f];
    if (JSON.stringify(a) !== JSON.stringify(b)) changes[f] = { from: a ?? null, to: b ?? null };
  }
  return changes;
}
