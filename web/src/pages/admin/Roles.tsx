import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { rpc, supabase, unwrap } from '../../lib/supabase';
import { Badge, Button, Card, Field, Input, Modal, Notice, PageHeader, Spinner, useToast } from '../../components/ui';

export default function Roles() {
  const toast = useToast(); const qc = useQueryClient();
  const [sel, setSel] = useState<string | null>(null); const [draft, setDraft] = useState<Set<string> | null>(null); const [creating, setCreating] = useState(false);
  const data = useQuery({ queryKey: ['roles-matrix'], queryFn: async () => {
    const [r, p, rp] = await Promise.all([supabase.from('roles').select('*').order('is_system', { ascending: false }).order('name'), supabase.from('permissions').select('*').order('module').order('code'), supabase.from('role_permissions').select('*')]);
    return { roles: r.data ?? [], perms: p.data ?? [], rp: rp.data ?? [] };
  } });
  const role = data.data?.roles.find((r) => r.id === sel) ?? data.data?.roles[0];
  const current = useMemo(() => new Set((data.data?.rp ?? []).filter((x) => x.role_id === role?.id).map((x) => x.permission_code)), [data.data, role]);
  const perms = draft ?? current;
  const modules = useMemo(() => Object.entries((data.data?.perms ?? []).reduce<Record<string, { code: string; description: string }[]>>((a, p) => ({ ...a, [p.module]: [...(a[p.module] ?? []), p] }), {})), [data.data]);
  const save = useMutation({ mutationFn: () => rpc('set_role_permissions', { p_role: role!.id, p_perms: [...perms] }), onSuccess: () => { toast.success('Permissions saved'); setDraft(null); qc.invalidateQueries({ queryKey: ['roles-matrix'] }); }, onError: toast.error });
  if (data.isLoading) return <Spinner />;
  const isSuper = role?.code === 'super_admin';
  return (
    <>
      <PageHeader title="Roles & Permissions" actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New role</Button>} />
      <div className="grid gap-6 lg:grid-cols-4">
        <Card title="Roles">
          <ul className="-mx-2 space-y-1">{data.data!.roles.map((r) => (
            <li key={r.id}><button onClick={() => { setSel(r.id); setDraft(null); }} className={`w-full rounded px-2 py-2 text-left text-sm ${r.id === role?.id ? 'bg-gold-50 font-semibold' : 'hover:bg-navy-50'}`}>{r.name}{r.is_system && <span className="ml-2 text-[10px] uppercase text-navy-400">baseline</span>}</button></li>))}</ul>
        </Card>
        <Card title={`Permissions — ${role?.name ?? ''}`} className="lg:col-span-3" actions={!isSuper && <Button size="sm" disabled={!draft} loading={save.isPending} onClick={() => save.mutate()}>Save changes</Button>}>
          {role?.description && <p className="mb-4 text-sm text-navy-500">{role.description}</p>}
          {isSuper ? <Notice>Super Admin always has every permission.</Notice> : (
            <div className="grid gap-6 md:grid-cols-2">
              {modules.map(([mod, ps]) => (
                <fieldset key={mod}><legend className="label">{mod}</legend>
                  {ps.map((p) => (
                    <label key={p.code} className="flex items-start gap-2 py-1 text-sm"><input type="checkbox" className="mt-1 accent-gold-500" checked={perms.has(p.code)} onChange={(e) => { const n = new Set(perms); if (e.target.checked) n.add(p.code); else n.delete(p.code); setDraft(n); }} />
                      <span>{p.description} <span className="font-mono text-[10px] text-navy-300">{p.code}</span></span></label>))}
                </fieldset>
              ))}
            </div>
          )}
          {['maker', 'accounts_officer', 'approver', 'cashier'].includes(role?.code ?? '') && <div className="mt-4"><Notice>Separation of duties is enforced per voucher regardless of permissions: one person cannot act at two stages of the same voucher.</Notice></div>}
          {draft && <div className="mt-3"><Badge status="pending">Unsaved changes</Badge></div>}
        </Card>
      </div>
      {creating && <NewRole onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); setSel(id); qc.invalidateQueries({ queryKey: ['roles-matrix'] }); }} />}
    </>
  );
}

function NewRole({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const toast = useToast(); const [v, setV] = useState({ code: '', name: '', description: '' });
  const m = useMutation({ mutationFn: async () => (unwrap(await supabase.from('roles').insert(v).select('id')) as { id: string }[])[0].id, onSuccess: onDone, onError: toast.error });
  return (
    <Modal open onClose={onClose} title="New role">
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="space-y-4">
        <Field label="Name" required><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value, code: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') })} required /></Field>
        <Field label="Code" required hint="lowercase_with_underscores"><Input value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} pattern="^[a-z][a-z0-9_]*$" required /></Field>
        <Field label="Description"><Input value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Create</Button></div>
      </form>
    </Modal>
  );
}
