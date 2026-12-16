import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Paperclip, Plus } from 'lucide-react';
import { rpc, signedUrl, supabase, unwrap, uploadFile } from '../../lib/supabase';
import { bdt, fmtDate, fmtDateTime, titleCase } from '../../lib/format';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DataTable, DL, Field, Input, Modal, Notice, PageHeader, Select, Tabs, Textarea, usePrompt, useToast } from '../../components/ui';

type V = Record<string, any> & { id: string };
const QUEUES = [
  { value: 'mine', label: 'My vouchers' }, { value: 'submitted', label: 'Awaiting review' }, { value: 'reviewed', label: 'Awaiting approval' },
  { value: 'approved', label: 'Awaiting payment' }, { value: 'done', label: 'Paid / closed' }, { value: 'all', label: 'All' },
];

export default function Vouchers() {
  const { can, session } = useAuth(); const [tab, setTab] = useState(can('vouchers.create') ? 'mine' : can('vouchers.review') ? 'submitted' : can('vouchers.approve') ? 'reviewed' : can('vouchers.pay') ? 'approved' : 'all');
  const [editing, setEditing] = useState<V | null>(null); const [viewing, setViewing] = useState<V | null>(null);
  const me = session?.user.id;
  const list = useQuery({ queryKey: ['vouchers', tab], queryFn: async () => {
    let q = supabase.from('vouchers').select('*, finance_heads(name_en), finance_accounts(name)').order('created_at', { ascending: false }).limit(200);
    if (tab === 'mine') q = q.eq('maker_id', me!); else if (tab === 'done') q = q.in('status', ['paid', 'rejected', 'cancelled', 'reversed']); else if (tab !== 'all') q = q.eq('status', tab);
    return unwrap(await q) as V[];
  } });
  return (
    <>
      <PageHeader title="Vouchers & Approvals" subtitle="Maker → Accounts Officer → Approver → Cashier. One person can act at only one stage of a voucher." actions={can('vouchers.create') && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({} as V)}>New voucher</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={QUEUES} />
      <Card>
        <DataTable loading={list.isLoading} error={list.error} rows={list.data} onRowClick={setViewing} columns={[
          { key: 'voucher_number', label: 'No.', render: (r) => r.voucher_number ?? <span className="text-navy-300">Draft</span> },
          { key: 'voucher_type', label: 'Type', render: (r) => <span className={r.voucher_type === 'income' ? 'text-emerald-700' : 'text-red-700'}>{titleCase(r.voucher_type)}</span> },
          { key: 'voucher_date', label: 'Date', render: (r) => fmtDate(r.voucher_date) }, { key: 'head', label: 'Head', render: (r) => r.finance_heads?.name_en },
          { key: 'payee_payer', label: 'Payee / payer' }, { key: 'amount', label: 'Amount', render: (r) => bdt(r.amount) }, { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
        ]} />
      </Card>
      {editing && <VoucherForm v={editing} onClose={() => setEditing(null)} />}
      {viewing && <VoucherView id={viewing.id} onClose={() => setViewing(null)} onEdit={(v) => { setViewing(null); setEditing(v); }} />}
    </>
  );
}

function VoucherForm({ v, onClose }: { v: V; onClose: () => void }) {
  const toast = useToast(); const qc = useQueryClient(); const isNew = !v.id;
  const [f, setF] = useState({ voucher_type: v.voucher_type ?? 'expense', head_id: v.head_id ?? '', account_id: v.account_id ?? '', amount: v.amount ?? '', voucher_date: v.voucher_date ?? new Date().toISOString().slice(0, 10),
    payee_payer: v.payee_payer ?? '', description: v.description ?? '', payment_method: v.payment_method ?? 'cash', reference_no: v.reference_no ?? '' });
  const [files, setFiles] = useState<FileList | null>(null);
  const heads = useQuery({ queryKey: ['heads', f.voucher_type], queryFn: async () => (await supabase.from('finance_heads').select('id,name_en').eq('head_type', f.voucher_type).eq('is_active', true).order('sort_order')).data ?? [] });
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: async () => (await supabase.from('finance_accounts').select('id,name').eq('is_active', true)).data ?? [] });
  const save = useMutation({
    mutationFn: async (submit: boolean) => {
      if (!f.head_id || !Number(f.amount) || !f.payee_payer.trim() || !f.description.trim()) throw new Error('Head, amount, payee/payer and description are required.');
      const payload = { ...f, amount: Number(f.amount), account_id: f.account_id || null, reference_no: f.reference_no || null };
      const res = isNew ? await supabase.from('vouchers').insert(payload).select('id') : await supabase.from('vouchers').update(payload).eq('id', v.id).select('id');
      const id = (unwrap(res) as { id: string }[])[0]?.id; if (!id) throw new Error('Not saved');
      for (const file of Array.from(files ?? [])) {
        const p = await uploadFile('finance-docs', `vouchers/${id}`, file);
        unwrap(await supabase.from('voucher_attachments').insert({ voucher_id: id, storage_path: p, file_name: file.name }).select());
      }
      if (submit) await rpc('voucher_transition', { p_voucher: id, p_action: 'submit' });
    },
    onSuccess: (_, submit) => { toast.success(submit ? 'Voucher submitted for review' : 'Draft saved'); qc.invalidateQueries({ queryKey: ['vouchers'] }); onClose(); }, onError: toast.error,
  });
  return (
    <Modal open onClose={onClose} title={isNew ? 'New voucher' : `Edit ${v.voucher_number ?? 'draft'}`} wide>
      <form onSubmit={(e) => e.preventDefault()} className="grid gap-4 md:grid-cols-2">
        <Field label="Type" required><Select value={f.voucher_type} onChange={(e) => setF({ ...f, voucher_type: e.target.value, head_id: '' })}><option value="expense">Expense</option><option value="income">Income</option></Select></Field>
        <Field label={f.voucher_type === 'income' ? 'Income head' : 'Expense head'} required><Select value={f.head_id} onChange={(e) => setF({ ...f, head_id: e.target.value })}><option value="">Select…</option>{heads.data?.map((h) => <option key={h.id} value={h.id}>{h.name_en}</option>)}</Select></Field>
        <Field label="Amount (BDT)" required><Input type="number" step="0.01" min="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Date" required><Input type="date" value={f.voucher_date} onChange={(e) => setF({ ...f, voucher_date: e.target.value })} /></Field>
        <Field label={f.voucher_type === 'income' ? 'Received from' : 'Pay to'} required><Input value={f.payee_payer} onChange={(e) => setF({ ...f, payee_payer: e.target.value })} /></Field>
        <Field label="Cash / bank account"><Select value={f.account_id} onChange={(e) => setF({ ...f, account_id: e.target.value })}><option value="">—</option>{accounts.data?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label="Payment method"><Select value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })}>{['cash', 'bank_transfer', 'cheque', 'bkash', 'nagad', 'rocket', 'card', 'other'].map((x) => <option key={x} value={x}>{titleCase(x)}</option>)}</Select></Field>
        <Field label="Reference / cheque no."><Input value={f.reference_no} onChange={(e) => setF({ ...f, reference_no: e.target.value })} /></Field>
        <Field label="Description" required className="md:col-span-2"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Supporting documents" className="md:col-span-2"><Input type="file" multiple accept=".pdf,image/*" onChange={(e) => setFiles(e.target.files)} /></Field>
        <div className="flex justify-end gap-2 md:col-span-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" variant="outline" loading={save.isPending} onClick={() => save.mutate(false)}>Save draft</Button>
          <Button type="button" loading={save.isPending} onClick={() => save.mutate(true)}>Save & submit</Button>
        </div>
      </form>
    </Modal>
  );
}

function VoucherView({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (v: V) => void }) {
  const { can, session } = useAuth(); const toast = useToast(); const ask = usePrompt(); const qc = useQueryClient(); const me = session?.user.id;
  const q = useQuery({ queryKey: ['voucher', id], queryFn: async () => {
    const [v, a, att] = await Promise.all([
      supabase.from('vouchers').select('*, finance_heads(name_en), finance_accounts(name)').eq('id', id).single(),
      supabase.from('voucher_actions').select('*').eq('voucher_id', id).order('acted_at'),
      supabase.from('voucher_attachments').select('*').eq('voucher_id', id),
    ]);
    if (v.error) throw v.error;
    const actorIds = [...new Set([...(a.data ?? []).map((x) => x.actor_id), v.data.maker_id])];
    const names = (await supabase.from('profiles').select('id,full_name,email').in('id', actorIds)).data ?? [];
    return { v: v.data as V, actions: a.data ?? [], att: att.data ?? [], names: Object.fromEntries(names.map((n) => [n.id, n.full_name || n.email])) };
  } });
  const tr = useMutation({ mutationFn: (x: { action: string; comment?: string }) => rpc('voucher_transition', { p_voucher: id, p_action: x.action, p_comment: x.comment ?? null }),
    onSuccess: () => { toast.success('Voucher updated'); qc.invalidateQueries({ queryKey: ['vouchers'] }); qc.invalidateQueries({ queryKey: ['voucher', id] }); }, onError: toast.error });
  const rev = useMutation({ mutationFn: (r: string) => rpc('reverse_voucher', { p_voucher: id, p_reason: r }), onSuccess: () => { toast.success('Reversal posted'); qc.invalidateQueries({ queryKey: ['voucher', id] }); qc.invalidateQueries({ queryKey: ['vouchers'] }); }, onError: toast.error });
  const v = q.data?.v;
  const actedBefore = !!v && [v.maker_id, v.reviewed_by, v.approved_by].includes(me);
  const comment = async (title: string, required = false) => ask({ title, textLabel: 'Comment', requireText: required });
  return (
    <Modal open onClose={onClose} title={v ? `${titleCase(v.voucher_type)} voucher ${v.voucher_number ?? '(draft)'}` : 'Voucher'} wide>
      {!v ? null : (
        <div className="space-y-5">
          <div className="flex items-center gap-2"><Badge status={v.status} /><span className="text-lg font-semibold">{bdt(v.amount)}</span></div>
          <DL items={[['Head', v.finance_heads?.name_en], ['Date', fmtDate(v.voucher_date)], [v.voucher_type === 'income' ? 'Received from' : 'Pay to', v.payee_payer], ['Account', v.finance_accounts?.name], ['Method', titleCase(v.payment_method)], ['Reference', v.reference_no], ['Description', v.description], ['Prepared by', q.data!.names[v.maker_id]]]} />
          {!!q.data!.att.length && <div className="flex flex-wrap gap-2">{q.data!.att.map((a) => <Button key={a.id} size="sm" variant="outline" icon={<Paperclip className="h-3.5 w-3.5" />} onClick={async () => window.open(await signedUrl('finance-docs', a.storage_path), '_blank', 'noopener')}>{a.file_name}</Button>)}</div>}
          <div>
            <h4 className="label">Approval trail</h4>
            <ol className="space-y-2 border-l-2 border-gold-300 pl-4 text-sm">{q.data!.actions.map((a) => <li key={a.id}><strong>{titleCase(a.action)}</strong> by {q.data!.names[a.actor_id] ?? a.actor_id} · <span className="text-navy-400">{fmtDateTime(a.acted_at)}</span>{a.comment && <div className="text-navy-500">“{a.comment}”</div>}</li>)}</ol>
          </div>
          {actedBefore && ['submitted', 'reviewed', 'approved'].includes(v.status) && <Notice tone="warn">You have already acted on this voucher, so you cannot complete another stage (separation of duties).</Notice>}
          <div className="flex flex-wrap justify-end gap-2 border-t border-navy-100 pt-4">
            {v.maker_id === me && ['draft', 'returned'].includes(v.status) && <>
              <Button variant="outline" onClick={() => onEdit(v)}>Edit</Button>
              <Button variant="ghost" onClick={async () => { if (await ask({ title: 'Cancel this voucher?', danger: true }) !== null) tr.mutate({ action: 'cancel' }); }}>Cancel voucher</Button>
              <Button onClick={() => tr.mutate({ action: 'submit' })}>Submit</Button></>}
            {!actedBefore && v.status === 'submitted' && can('vouchers.review') && <>
              <Button variant="ghost" onClick={async () => { const c = await comment('Return for correction', true); if (c) tr.mutate({ action: 'return', comment: c }); }}>Return</Button>
              <Button variant="danger" onClick={async () => { const c = await comment('Reject voucher', true); if (c) tr.mutate({ action: 'reject', comment: c }); }}>Reject</Button>
              <Button onClick={async () => { const c = await comment('Mark as reviewed'); if (c !== null) tr.mutate({ action: 'review', comment: c }); }}>Mark reviewed</Button></>}
            {!actedBefore && v.status === 'reviewed' && can('vouchers.approve') && <>
              <Button variant="ghost" onClick={async () => { const c = await comment('Return for correction', true); if (c) tr.mutate({ action: 'return', comment: c }); }}>Return</Button>
              <Button variant="danger" onClick={async () => { const c = await comment('Reject voucher', true); if (c) tr.mutate({ action: 'reject', comment: c }); }}>Reject</Button>
              <Button variant="gold" onClick={async () => { const c = await comment('Approve voucher'); if (c !== null) tr.mutate({ action: 'approve', comment: c }); }}>Approve</Button></>}
            {!actedBefore && v.status === 'approved' && can('vouchers.pay') && <Button variant="gold" onClick={async () => { const c = await comment(v.voucher_type === 'income' ? 'Confirm amount received' : 'Confirm payment made'); if (c !== null) tr.mutate({ action: 'pay', comment: c }); }}>{v.voucher_type === 'income' ? 'Mark received & post' : 'Mark paid & post'}</Button>}
            {v.status === 'paid' && can('vouchers.reverse') && <Button variant="danger" onClick={async () => { const r = await ask({ title: 'Reverse posted voucher', message: 'A reversing ledger entry will be posted. The voucher is not deleted.', requireText: true, textLabel: 'Reason', danger: true }); if (r) rev.mutate(r); }}>Reverse</Button>}
          </div>
        </div>
      )}
      {q.isLoading && <Eye className="h-4 w-4 animate-pulse" />}
    </Modal>
  );
}
