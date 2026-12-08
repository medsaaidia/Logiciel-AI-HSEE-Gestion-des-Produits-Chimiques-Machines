import { destroySession, sessionClearCookie } from '@/lib/auth';
import { getSessionUser } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { ok, publicRoute } from '@/lib/api';

export const POST = publicRoute(async () => {
  const user = await getSessionUser();
  await destroySession();
  if (user) {
    logAudit({ userId: user.id, userName: user.name, action: 'logout', entityType: 'session', entityId: user.id, entityLabel: user.email });
  }
  const res = ok({ success: true });
  res.headers.append('set-cookie', sessionClearCookie());
  return res;
});
