// Shared billing dialogs: create invoice, record payment.
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { rpc, supabase, uploadFile } from '../../lib/supabase';
import { bdt } from '../../lib/format';
import { Button, Field, Input, Modal, Notice, Select, Textarea, useToast } from '../../components/ui';

export function CreateInvoiceModal({ member, onClose, onDone }: { member: Record<string, any>; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [years, setYears] = useState(member.registration_fee_paid ? 1 : 1);
  const [reg, setReg] = useState(!member.registration_fee_paid);
  const [due, setDue] = useState(30); const [notes, setNotes] = useState('');
  const m = useMutation({ mutationFn: () => rpc('create_member_invoice', { p_member: member.id, p_years: years, p_include_registration: reg, p_due_days: due, p_notes: notes || null }),
    onSuccess: () => { toast.success('Invoice issued'); onDone(); }, onError: toast.error });
  return (
    <Modal open onClose={onClose} title={`New invoice — ${member.company_name}`}>
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="space-y-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-gold-500" checked={reg} disabled={member.registration_fee_paid} onChange={(e) => setReg(e.target.checked)} />
          Include one-time registration fee {member.registration_fee_paid && '(already paid — not charged again)'}</label>
        <Field label="Annual membership years" hint="Years start from the member's next uncovered membership year."><Select value={years} onChange={(e) => setYears(Number(e.target.value))}>{[0, 1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y}</option>)}</Select></Field>
        <Field label="Due in (days)"><Input type="number" min={1} value={due} onChange={(e) => setDue(Number(e.target.value))} /></Field>
        <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Notice>Amounts are taken from the active fee schedule and offers at the time of issue, and are then frozen on the invoice.</Notice>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending} disabled={!reg && years === 0}>Issue invoice</Button></div>
      </form>
    </Modal>
  );
}

export function RecordPaymentModal({ invoice, onClose, onDone }: { invoice: Record<string, any>; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const outstanding = Number(invoice.total_amount) - Number(invoice.paid_amount);
  const [v, setV] = useState({ amount: String(outstanding), method: 'bank_transfer', reference: '', date: new Date().toISOString().slice(0, 10), account: '', remarks: '' });
  const [file, setFile] = useState<File | null>(null);
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: async () => (await supabase.from('finance_accounts').select('id,name').eq('is_active', true).order('name')).data ?? [] });
  const m = useMutation({
    mutationFn: async () => {
      const evidence = file ? await uploadFile('finance-docs', 'payments', file) : null;
      return rpc<{ receipt_number: string }>('record_payment', { p_invoice: invoice.id, p_amount: Number(v.amount), p_method: v.method, p_reference: v.reference || null,
        p_payment_date: v.date, p_account: v.account || null, p_remarks: v.remarks || null, p_evidence: evidence });
    },
    onSuccess: (r) => { toast.success(`Payment recorded — receipt ${r.receipt_number}. Notifications queued.`); onDone(); }, onError: toast.error,
  });
  return (
    <Modal open onClose={onClose} title={`Record payment — ${invoice.invoice_number}`}>
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="grid gap-4 sm:grid-cols-2">
        <div className="text-sm sm:col-span-2">Outstanding: <strong>{bdt(outstanding)}</strong></div>
        <Field label="Amount (BDT)" required><Input type="number" step="0.01" min="0.01" max={outstanding} value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
        <Field label="Method" required><Select value={v.method} onChange={(e) => setV({ ...v, method: e.target.value })}>{['bank_transfer', 'cheque', 'cash', 'bkash', 'nagad', 'rocket', 'card', 'other'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</Select></Field>
        <Field label="Reference / transaction no." required={v.method !== 'cash'}><Input value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} /></Field>
        <Field label="Payment date" required><Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
        <Field label="Deposited to account"><Select value={v.account} onChange={(e) => setV({ ...v, account: e.target.value })}><option value="">—</option>{accounts.data?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label="Evidence (optional)"><Input type="file" accept=".pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        <Field label="Remarks" className="sm:col-span-2"><Textarea rows={2} value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Notice>Confirming records the payment, issues a money receipt, extends validity when the invoice is fully paid, and queues the e-mail/SMS confirmation.</Notice></div>
        <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" variant="gold" loading={m.isPending}>Confirm payment</Button></div>
      </form>
    </Modal>
  );
}
