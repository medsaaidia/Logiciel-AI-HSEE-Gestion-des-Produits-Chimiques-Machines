import { getSessionUser, ROLE_LABELS } from '@/lib/auth';
import { ok, publicRoute } from '@/lib/api';

export const GET = publicRoute(async () => {
  const user = await getSessionUser();
  if (!user) return ok({ user: null }, { status: 401 });
  return ok({ user, roleLabel: ROLE_LABELS[user.role] });
});
