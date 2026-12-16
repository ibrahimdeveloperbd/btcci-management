import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, Plus } from 'lucide-react';
import { rpc, supabase, unwrap } from '../../lib/supabase';
import { fmtDateTime } from '../../lib/format';
import { parseSpreadsheet } from '../../lib/export';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, Notice, PageHeader, usePrompt, useToast } from '../../components/ui';

export default function Reconciliation() {
  const { session } = useAuth(); const toast = useToast(); const ask = usePrompt(); const qc = useQueryClient();
  const [sel, setSel] = useState<string | null>(null); const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ['recons'], queryFn: async () => (await supabase.from('number_reconciliations').select('*').order('created_at', { ascending: false })).data ?? [] });
  const cur = list.data?.find((r) => r.id === sel);
  const items = useQuery({ queryKey: ['recon-items', sel], enabled: !!sel, queryFn: async () => (await supabase.from('number_reconciliation_items').select('*, members(company_name,membership_number)').eq('reconciliation_id', sel!).order('new_number')).data ?? [] });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['recons'] }); qc.invalidateQueries({ queryKey: ['recon-items', sel] }); };
  const act = useMutation({ mutationFn: ({ fn }: { fn: string }) => rpc(fn, { p_id: sel }), onSuccess: () => { toast.success('Done'); refresh(); }, onError: toast.error });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const rows = await parseSpreadsheet(file); // columns: company_name OR member_id, new_number
      const members = (await supabase.from('members').select('id,company_name,email').neq('status', 'archived')).data ?? [];
      const out: { reconciliation_id: string; member_id: string; new_number: string; note: string | null }[] = []; const errs: string[] = [];
      rows.forEach((r, i) => {
        const num = (r.new_number || '').trim().toUpperCase().replace(/^BTCCI-?/, 'BTCCI-');
        if (!/^BTCCI-\d{4,}$/.test(num)) return errs.push(`Row ${i + 2}: invalid new_number "${r.new_number}"`);
        const m = r.member_id ? members.find((x) => x.id === r.member_id) : members.filter((x) => x.company_name.trim().toLowerCase() === (r.company_name || '').trim().toLowerCase());
        const one = Array.isArray(m) ? (m.length === 1 ? m[0] : null) : m;
        if (!one) return errs.push(`Row ${i + 2}: member not found or ambiguous "${r.company_name || r.member_id}"`);
        out.push({ reconciliation_id: sel!, member_id: one.id, new_number: num, note: r.note || null });
      });
      const dupN = out.map((o) => o.new_number).filter((n, i, a) => a.indexOf(n) !== i);
      if (dupN.length) errs.push(`Duplicate target numbers: ${[...new Set(dupN)].join(', ')}`);
      if (errs.length) throw new Error(errs.slice(0, 15).join('\n'));
      unwrap(await supabase.from('number_reconciliation_items').delete().eq('reconciliation_id', sel!).select());
      unwrap(await supabase.from('number_reconciliation_items').insert(out).select('id'));
      return out.length;
    },
    onSuccess: (n) => { toast.success(`${n} mapping rows loaded`); refresh(); }, onError: toast.error,
  });
  return (
    <>
      <PageHeader title="Membership Number Reconciliation" subtitle="Controlled re-assignment of BTCCI-#### numbers: prepare a mapping → a different authorised user approves → apply." actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New reconciliation</Button>} />
      <Notice>Source-list numbers are known to be incorrect. Upload a reviewed mapping (.xlsx/.csv) with columns <code>company_name</code> (or <code>member_id</code>), <code>new_number</code>, optional <code>note</code>. Old numbers are never reused, and the sequence continues after the highest number in use.</Notice>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Batches">
          <ul className="-mx-2 space-y-1">{(list.data ?? []).map((r) => <li key={r.id}><button onClick={() => setSel(r.id)} className={`w-full rounded px-2 py-2 text-left text-sm ${sel === r.id ? 'bg-gold-50' : 'hover:bg-navy-50'}`}><div className="font-medium">{r.title}</div><div className="flex items-center gap-2 text-xs text-navy-400"><Badge status={r.status} />{fmtDateTime(r.created_at)}</div></button></li>)}</ul>
        </Card>
        <Card title={cur ? cur.title : 'Select a batch'} className="lg:col-span-2" actions={cur && <>
          {cur.status === 'draft' && <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-navy-200 px-3 py-1.5 text-xs"><FileUp className="h-3.5 w-3.5" />Upload mapping<input type="file" className="hidden" accept=".xlsx,.csv" onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])} /></label>}
          {cur.status === 'draft' && cur.created_by !== session?.user.id && <Button size="sm" onClick={async () => { if (await ask({ title: 'Approve this mapping?', message: `${items.data?.length ?? 0} members will be renumbered when applied.` }) !== null) act.mutate({ fn: 'approve_reconciliation' }); }}>Approve</Button>}
          {cur.status === 'approved' && <Button size="sm" variant="gold" onClick={async () => { if (await ask({ title: 'Apply reconciliation now?', message: 'Membership numbers will change for all listed members. This is audited and cannot be silently undone.', confirmLabel: 'Apply', danger: true }) !== null) act.mutate({ fn: 'apply_reconciliation' }); }}>Apply</Button>}
        </>}>
          {!cur ? <p className="text-sm text-navy-400">Choose or create a reconciliation batch.</p> : <>
            {cur.status === 'draft' && cur.created_by === session?.user.id && <div className="mb-3"><Notice tone="warn">You prepared this batch, so another authorised user must approve it.</Notice></div>}
            {upload.error && <div className="mb-3 whitespace-pre-wrap"><ErrorBox error={upload.error} /></div>}
            <DataTable loading={items.isLoading} rows={items.data} empty="No mapping rows yet." columns={[{ key: 'c', label: 'Member', render: (r) => r.members?.company_name }, { key: 'old', label: 'Old / current', render: (r) => r.old_number ?? r.members?.membership_number ?? '—' }, { key: 'new_number', label: 'New number', className: 'font-mono font-semibold' }, { key: 'note', label: 'Note' }]} />
          </>}
        </Card>
      </div>
      {creating && <NewBatch onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); setSel(id); refresh(); }} />}
    </>
  );
}
function NewBatch({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const toast = useToast(); const [title, setTitle] = useState(''); const [notes, setNotes] = useState('');
  const m = useMutation({ mutationFn: async () => (unwrap(await supabase.from('number_reconciliations').insert({ title, notes }).select('id')) as { id: string }[])[0].id, onSuccess: onDone, onError: toast.error });
  return <Modal open onClose={onClose} title="New reconciliation batch"><form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="space-y-4">
    <Field label="Title" required><Input value={title} onChange={(e) => setTitle(e.target.value)} required /></Field><Field label="Notes"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Create</Button></div></form></Modal>;
}
