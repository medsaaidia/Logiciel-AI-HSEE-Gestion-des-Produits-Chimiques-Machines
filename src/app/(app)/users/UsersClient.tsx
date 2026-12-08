'use client';
import { useCallback, useEffect, useState } from 'react';
import { useLang } from '@/components/lang';
import { fetchOk } from '@/lib/fetcher';
import { Icon } from '@/components/icons';
import {
  Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input,
  Modal, SearchInput, Select, StatusPill, TableSkeleton, useToast,
} from '@/components/ui';
import { ROLE_LABELS } from '@/lib/roles';
import { SITE_CODES, SITE_META } from '@/lib/sites';
import { cn, formatDateTime, relativeTime } from '@/lib/utils';

interface UserRow {
  id: number; name: string; email: string; role: string; site_code?: string | null; department: string; phone: string;
  active: number; created_at: string; active_sessions: number;
}

const BLANK = { name: '', email: '', password: '', role: 'operator', site_code: '', department: '', phone: '' };

export default function UsersClient({ role, currentUserId }: { role: string; currentUserId: number }) {
  const { tr } = useLang();
  const toast = useToast();
  const isAdmin = role === 'admin';

  const [items, setItems] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [draft, setDraft] = useState<any>(BLANK);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<UserRow | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const load = useCallback(() => {
    if (!isAdmin) { setLoading(false); return; }
    setLoading(true); setError('');
    fetchOk('/api/users')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('Failed to load users'))))
      .then(d => setItems(d.items ?? []))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [isAdmin]);
  useEffect(load, [load]);

  if (!isAdmin) {
    return (
      <Card>
        <ErrorState message="User management is restricted to administrators. Sign in with an admin account (admin@leoni.tn) to manage roles and access." />
      </Card>
    );
  }

  const filtered = items.filter(u => !q || `${u.name} ${u.email} ${u.role} ${u.department}`.toLowerCase().includes(q.toLowerCase()));

  const set = (k: string, v: any) => setDraft((d: any) => ({ ...d, [k]: v }));

  const openCreate = () => { setEditing(null); setDraft(BLANK); setFormOpen(true); };
  const openEdit = (u: UserRow) => { setEditing(u); setDraft({ ...BLANK, ...u, password: '' }); setFormOpen(true); };

  const save = async () => {
    if (!draft.name.trim() || !draft.email.trim()) { toast.warning('Name and email are required'); return; }
    if (!editing && !draft.password) { toast.warning('Initial password is required'); return; }
    setBusy(true);
    try {
      const res = await fetch(editing ? `/api/users/${editing.id}` : '/api/users', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(editing ? 'User updated' : 'User created', draft.email);
      setFormOpen(false);
      load();
    } catch (e: any) {
      toast.error('Save failed', e.message);
    } finally { setBusy(false); }
  };

  const doDelete = async () => {
    if (!deleting) return;
    setDelBusy(true);
    try {
      const res = await fetch(`/api/users/${deleting.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('User deleted', deleting.email);
      setItems(prev => prev.filter(u => u.id !== deleting.id));
      setDeleting(null);
    } catch (e: any) {
      toast.error('Delete failed', e.message);
      setDeleting(null);
    } finally { setDelBusy(false); }
  };

  const toggleActive = async (u: UserRow) => {
    const optimistic = items.map(x => x.id === u.id ? { ...x, active: u.active ? 0 : 1 } : x);
    setItems(optimistic);
    try {
      const res = await fetch(`/api/users/${u.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !u.active }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(u.active ? 'Account deactivated' : 'Account activated', u.email);
      load();
    } catch (e: any) {
      setItems(items);
      toast.error('Update failed', e.message);
    }
  };

  const roleColor = (r: string) => r === 'admin' ? 'purple' : r === 'country_manager' ? 'cyan' : r === 'hsee_manager' ? 'brand' : r === 'supervisor' ? 'blue' : 'slate';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">User management</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">{loading ? 'Loading…' : `${items.length} accounts · ${items.filter(u => u.active).length} active`}</p>
        </div>
        <Button icon="plus" onClick={openCreate}>New user</Button>
      </div>

      <div className="grid sm:grid-cols-5 gap-3">
        {[
          { l: 'Administrators', v: items.filter(u => u.role === 'admin').length, c: 'text-purple-600' },
          { l: 'HSEE country mgrs', v: items.filter(u => u.role === 'country_manager').length, c: 'text-cyan-600' },
          { l: 'HSEE managers', v: items.filter(u => u.role === 'hsee_manager').length, c: 'text-brand-600' },
          { l: 'Supervisors', v: items.filter(u => u.role === 'supervisor').length, c: 'text-blue-600' },
          { l: 'Operators', v: items.filter(u => u.role === 'operator').length, c: 'text-slate-600' },
        ].map(x => (
          <Card key={x.l} className="!p-3.5">
            <div className={cn('text-2xl font-extrabold tabular', x.c)}>{x.v}</div>
            <div className="text-[11.5px] font-semibold text-slate-500 mt-1">{x.l}</div>
          </Card>
        ))}
      </div>

      <Card padded={false} className="overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">Accounts & roles</h3>
          <SearchInput value={q} onChange={setQ} placeholder="Search users…" className="w-full sm:w-64" />
        </div>
        {loading ? <div className="p-5"><TableSkeleton rows={5} cols={6} /></div>
          : error ? <ErrorState message={error} onRetry={load} />
          : !filtered.length ? <EmptyState icon="users" title="No users match" />
          : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="text-left font-bold px-5 py-2.5">User</th>
                    <th scope="col" className="text-left font-bold px-3 py-2.5">Role</th>
                    <th scope="col" className="text-left font-bold px-3 py-2.5 hidden md:table-cell">Department</th>
                    <th scope="col" className="text-left font-bold px-3 py-2.5 hidden lg:table-cell">Last changes</th>
                    <th scope="col" className="text-left font-bold px-3 py-2.5">Sessions</th>
                    <th scope="col" className="text-left font-bold px-3 py-2.5">Status</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map(u => (
                    <tr key={u.id} className="group hover:bg-brand-50/40">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={u.name} />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate flex items-center gap-2">
                              {u.name}
                              {u.id === currentUserId ? <Badge color="amber">you</Badge> : null}
                            </div>
                            <div className="text-[11.5px] text-slate-400 truncate">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3"><Badge color={roleColor(u.role)}>{ROLE_LABELS[u.role as keyof typeof ROLE_LABELS] ?? u.role}</Badge></td>
                      <td className="px-3 py-3 hidden md:table-cell">
                        {u.site_code
                          ? <Badge color="blue">{u.site_code}</Badge>
                          : <Badge color="cyan">all plants</Badge>}
                      </td>
                      <td className="px-3 py-3 text-slate-600 hidden md:table-cell">{u.department || '—'}</td>
                      <td className="px-3 py-3 text-slate-500 text-[12px] hidden lg:table-cell">{formatDateTime(u.created_at)}</td>
                      <td className="px-3 py-3">
                        {u.active_sessions ? <Badge color="green" dot>{u.active_sessions} online</Badge> : <span className="text-slate-400 text-[12px]">none</span>}
                      </td>
                      <td className="px-3 py-3"><StatusPill status={u.active ? 'active' : 'blocked'} /></td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
                          <button onClick={() => openEdit(u)} className="p-1.5 rounded-md text-slate-500 hover:text-brand-700 hover:bg-brand-50" title="Edit"><Icon name="edit" className="w-4 h-4" /></button>
                          <button onClick={() => toggleActive(u)} disabled={u.id === currentUserId}
                            className="p-1.5 rounded-md text-slate-500 hover:text-amber-700 hover:bg-amber-50 disabled:opacity-30"
                            title={u.active ? 'Deactivate' : 'Activate'}>
                            <Icon name={u.active ? 'lock' : 'check'} className="w-4 h-4" />
                          </button>
                          <button onClick={() => setDeleting(u)} disabled={u.id === currentUserId}
                            className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 disabled:opacity-30" title="Delete">
                            <Icon name="trash" className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Card>

      <Card>
        <h3 className="text-sm font-bold text-slate-900 mb-3">Role permissions matrix</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead className="text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="text-left font-bold py-2">Capability</th>
                <th scope="col" className="text-center font-bold py-2">Admin</th>
                <th scope="col" className="text-center font-bold py-2">Country mgr</th>
                <th scope="col" className="text-center font-bold py-2">HSEE mgr</th>
                <th scope="col" className="text-center font-bold py-2">Supervisor</th>
                <th scope="col" className="text-center font-bold py-2">Operator</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[
                ['View register, sheets & reports', 1, 1, 1, 1, 1],
                ['Country overview & cross-site benchmark', 1, 1, 0, 0, 0],
                ['Drill down into any plant dashboard', 1, 1, 0, 0, 0],
                ['Generate safety sheets', 1, 1, 1, 1, 1],
                ['Create / edit chemicals, stock, locations, suppliers', 1, 1, 1, 1, 0],
                ['Upload SDS documents', 1, 1, 1, 1, 0],
                ['Record stock movements', 1, 1, 1, 1, 0],
                ['Delete records / manage SDS library', 1, 1, 1, 0, 0],
                ['Manage users & roles', 1, 0, 0, 0, 0],
              ].map(r => (
                <tr key={r[0] as string}>
                  <td className="py-2 text-slate-700 font-medium">{r[0]}</td>
                  {[r[1], r[2], r[3], r[4], r[5]].map((v, i) => (
                    <td key={i} className="text-center py-2">
                      {v ? <Icon name="check" className="w-4 h-4 text-emerald-600 mx-auto" strokeWidth={3} />
                        : <Icon name="x" className="w-4 h-4 text-slate-300 mx-auto" strokeWidth={3} />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={formOpen} onClose={() => setFormOpen(false)} size="md"
        title={editing ? `Edit ${editing.name}` : 'Create user'}
        subtitle={editing ? editing.email : 'New platform account with role-based access'}
        footer={<><Button variant="secondary" onClick={() => setFormOpen(false)} disabled={busy}>Cancel</Button>
          <Button onClick={save} loading={busy} icon="check">{editing ? 'Save changes' : 'Create user'}</Button></>}>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Full name" required><Input value={draft.name} onChange={e => set('name', e.target.value)} placeholder="Salma Ben Amor" /></Field>
          <Field label="Email" required><Input type="email" value={draft.email} onChange={e => set('email', e.target.value)} placeholder="name@leoni.tn" /></Field>
          <Field label="Role" required>
            <Select value={draft.role} onChange={e => set('role', e.target.value)}>
              <option value="operator">Operator (read-only)</option>
              <option value="supervisor">Supervisor (edit stock & chemicals)</option>
              <option value="hsee_manager">HSEE Manager — plant (manage + delete)</option>
              <option value="country_manager">HSEE Country Manager (all plants + benchmark)</option>
              <option value="admin">Administrator (full access)</option>
            </Select>
          </Field>
          <Field label="Plant scope"
            hint={draft.role === 'admin' || draft.role === 'country_manager'
              ? 'Country-wide roles see every plant.'
              : 'This account will only ever see and edit this plant\'s data.'}>
            <Select value={draft.site_code ?? ''} onChange={e => set('site_code', e.target.value)}>
              <option value="">{tr("Tous les sites (échelle pays)")}</option>
              {SITE_CODES.map(c => <option key={c} value={c}>{SITE_META[c]?.label ?? c}</option>)}
            </Select>
          </Field>
          <Field label="Department"><Input value={draft.department} onChange={e => set('department', e.target.value)} placeholder="HSEE / Production / Quality" /></Field>
          <Field label="Phone"><Input value={draft.phone} onChange={e => set('phone', e.target.value)} placeholder="+216 …" /></Field>
          <Field label={editing ? 'New password (optional)' : 'Initial password'} required={!editing} hint="min 6 characters">
            <Input type="password" value={draft.password} onChange={e => set('password', e.target.value)} placeholder={editing ? 'leave blank to keep current' : '••••••••'} />
          </Field>
          {editing ? (
            <p className="sm:col-span-2 text-[11.5px] text-slate-500 bg-slate-50 ring-1 ring-slate-200 rounded-lg p-3">
              Setting a password invalidates all existing sessions for this user.
            </p>
          ) : null}
        </div>
      </Modal>

      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={doDelete} busy={delBusy}
        title="Delete user?"
        message={<>Account <b>{deleting?.name} ({deleting?.email})</b> will be permanently removed. Their audit log entries remain for traceability.</>} />
    </div>
  );
}
