import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { invokeFn, rpc, supabase } from '../../lib/supabase';
import { fmtDate } from '../../lib/format';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DataTable, Field, Input, Modal, Notice, PageHeader, Select, usePrompt, useToast } from '../../components/ui';

export default function Users() {
  const { session } = useAuth(); const toast = useToast(); const ask = usePrompt(); const qc = useQueryClient();
  const [inviting, setInviting] = useState(false); const [roleFor, setRoleFor] = useState<Record<string, string>>({});
  const roles = useQuery({ queryKey: ['roles'], queryFn: async () => (await supabase.from('roles').select('*').order('name')).data ?? [] });
  const users = useQuery({ queryKey: ['staff-users'], queryFn: async () => {
    const [p, ur] = await Promise.all([supabase.from('profiles').select('*').eq('is_staff', true).order('full_name'), supabase.from('user_roles').select('user_id, roles(code,name)')]);
    return (p.data ?? []).map((u) => ({ ...u, roles: (ur.data ?? []).filter((x) => x.user_id === u.id).map((x) => x.roles as unknown as { code: string; name: string }) }));
  } });
  const refresh = () => qc.invalidateQueries({ queryKey: ['staff-users'] });
  const assign = useMutation({ mutationFn: (v: { u: string; r: string; on: boolean }) => rpc(v.on ? 'assign_role' : 'revoke_role', { p_user: v.u, p_role_code: v.r }), onSuccess: () => { toast.success('Roles updated'); refresh(); }, onError: toast.error });
  const active = useMutation({ mutationFn: (v: { u: string; on: boolean }) => invokeFn('admin-users', { action: v.on ? 'enable' : 'disable', user_id: v.u }), onSuccess: () => { toast.success('Updated'); refresh(); }, onError: toast.error });
  return (
    <>
      <PageHeader title="Staff Users" subtitle="Super Admin manages staff accounts and role assignments. Users cannot change their own roles." actions={<Button size="sm" icon={<UserPlus className="h-4 w-4" />} onClick={() => setInviting(true)}>Invite staff</Button>} />
      <Card>
        <DataTable loading={users.isLoading} error={users.error} rows={users.data} columns={[
          { key: 'full_name', label: 'Name', render: (r) => <>{r.full_name || '—'}<div className="text-xs text-navy-400">{r.email}</div></> },
          { key: 'designation', label: 'Designation' },
          { key: 'roles', label: 'Roles', render: (r) => (
            <div className="flex flex-wrap items-center gap-1">
              {r.roles.map((x: { code: string; name: string }) => (
                <span key={x.code} className="inline-flex items-center gap-1 rounded-full bg-navy-50 px-2 py-0.5 text-xs">{x.name}
                  {r.id !== session?.user.id && <button aria-label={`Remove ${x.name}`} className="text-red-600" onClick={async () => { if (await ask({ title: `Remove role ${x.name}?`, danger: true }) !== null) assign.mutate({ u: r.id, r: x.code, on: false }); }}>×</button>}</span>
              ))}
              {r.id !== session?.user.id && <span className="flex gap-1"><Select className="!py-1 text-xs" value={roleFor[r.id] ?? ''} onChange={(e) => setRoleFor({ ...roleFor, [r.id]: e.target.value })}><option value="">+ role</option>{roles.data?.filter((x) => !r.roles.some((y: { code: string }) => y.code === x.code)).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</Select>
                {roleFor[r.id] && <Button size="sm" onClick={() => { assign.mutate({ u: r.id, r: roleFor[r.id], on: true }); setRoleFor({ ...roleFor, [r.id]: '' }); }}>Add</Button>}</span>}
            </div>) },
          { key: 'is_active', label: 'Status', render: (r) => <Badge status={r.is_active ? 'active' : 'suspended'}>{r.is_active ? 'Active' : 'Disabled'}</Badge> },
          { key: 'created_at', label: 'Since', render: (r) => fmtDate(r.created_at) },
          { key: 'a', label: '', render: (r) => r.id !== session?.user.id && <Button size="sm" variant="ghost" onClick={async () => { if (await ask({ title: r.is_active ? 'Disable this user?' : 'Enable this user?', message: r.is_active ? 'They will be signed out and unable to sign in.' : undefined, danger: r.is_active }) !== null) active.mutate({ u: r.id, on: !r.is_active }); }}>{r.is_active ? 'Disable' : 'Enable'}</Button> },
        ]} />
      </Card>
      {inviting && <InviteModal roles={roles.data ?? []} onClose={() => setInviting(false)} onDone={() => { setInviting(false); refresh(); }} />}
    </>
  );
}

function InviteModal({ roles, onClose, onDone }: { roles: { code: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [v, setV] = useState({ email: '', full_name: '', designation: '', phone: '', role: 'maker' });
  const m = useMutation({ mutationFn: () => invokeFn('admin-users', { action: 'invite', ...v }), onSuccess: () => { toast.success('Invitation sent'); onDone(); }, onError: toast.error });
  return (
    <Modal open onClose={onClose} title="Invite staff user">
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="space-y-4">
        <Field label="Full name" required><Input value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} required /></Field>
        <Field label="E-mail" required><Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} required /></Field>
        <Field label="Designation"><Input value={v.designation} onChange={(e) => setV({ ...v, designation: e.target.value })} /></Field>
        <Field label="Mobile"><Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
        <Field label="Initial role" required><Select value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>{roles.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</Select></Field>
        <Notice>The user receives an e-mail link to set their own password. Grant only the permissions they need.</Notice>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Send invitation</Button></div>
      </form>
    </Modal>
  );
}
