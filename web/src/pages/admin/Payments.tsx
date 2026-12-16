import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, FileDown } from 'lucide-react';
import { rpc, signedUrl, supabase } from '../../lib/supabase';
import { bdt, fmtDate, titleCase } from '../../lib/format';
import { receiptPdf } from '../../lib/documents';
import { exportExcel } from '../../lib/export';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DataTable, Input, PageHeader, Pager, usePrompt, useToast } from '../../components/ui';

const SIZE = 25;
export default function Payments() {
  const { can } = useAuth(); const qc = useQueryClient(); const toast = useToast(); const ask = usePrompt();
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`); const [to, setTo] = useState(new Date().toISOString().slice(0, 10)); const [page, setPage] = useState(0);
  const build = () => supabase.from('payments').select('*, members(company_name,membership_number), invoices(invoice_number), receipts(*)', { count: 'exact' }).gte('payment_date', from).lte('payment_date', to).order('payment_date', { ascending: false });
  const list = useQuery({ queryKey: ['payments', from, to, page], queryFn: async () => { const { data, count, error } = await build().range(page * SIZE, page * SIZE + SIZE - 1); if (error) throw error; return { rows: data ?? [], count: count ?? 0 }; } });
  const rev = useMutation({ mutationFn: (v: { id: string; r: string }) => rpc('reverse_payment', { p_payment: v.id, p_reason: v.r }), onSuccess: () => { toast.success('Payment reversed. Review the member’s validity.'); qc.invalidateQueries({ queryKey: ['payments'] }); }, onError: toast.error });
  return (
    <>
      <PageHeader title="Payments & Money Receipts" actions={<Button size="sm" variant="outline" icon={<FileDown className="h-4 w-4" />} onClick={async () => {
        const { data } = await build().limit(5000); await rpc('log_export', { p_entity: 'payments', p_count: data?.length ?? 0, p_format: 'xlsx' });
        await exportExcel('btcci-payments', [{ key: 'payment_date', label: 'Date' }, { key: 'r', label: 'Receipt', value: (r: any) => (Array.isArray(r.receipts) ? r.receipts[0] : r.receipts)?.receipt_number }, { key: 'i', label: 'Invoice', value: (r: any) => r.invoices?.invoice_number },
          { key: 'm', label: 'Member', value: (r: any) => r.members?.company_name }, { key: 'amount', label: 'Amount' }, { key: 'method', label: 'Method' }, { key: 'reference_no', label: 'Reference' }, { key: 'status', label: 'Status' }], data ?? []);
      }}>Excel</Button>} />
      <Card>
        <div className="mb-4 flex flex-wrap items-end gap-2"><label><span className="label">From</span><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label><span className="label">To</span><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></div>
        <DataTable loading={list.isLoading} error={list.error} rows={list.data?.rows} columns={[
          { key: 'payment_date', label: 'Date', render: (r) => fmtDate(r.payment_date) }, { key: 'm', label: 'Member', render: (r) => <>{r.members?.company_name}<div className="text-xs text-navy-400">{r.members?.membership_number}</div></> },
          { key: 'i', label: 'Invoice', render: (r) => r.invoices?.invoice_number }, { key: 'amount', label: 'Amount', render: (r) => bdt(r.amount) },
          { key: 'method', label: 'Method', render: (r) => <>{titleCase(r.method)}<div className="text-xs text-navy-400">{r.reference_no}</div></> }, { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
          { key: 'a', label: '', render: (r) => { const rc = Array.isArray(r.receipts) ? r.receipts[0] : r.receipts; return <div className="flex gap-1">
            {rc && <Button size="sm" variant="outline" onClick={() => receiptPdf(rc)}>{rc.receipt_number}</Button>}
            {r.evidence_path && <Button size="sm" variant="ghost" aria-label="Evidence" onClick={async () => window.open(await signedUrl('finance-docs', r.evidence_path), '_blank', 'noopener')}><Eye className="h-4 w-4" /></Button>}
            {can('payments.reverse') && r.status === 'confirmed' && <Button size="sm" variant="ghost" onClick={async () => { const x = await ask({ title: 'Reverse payment', message: 'A reversal entry is posted to the ledger. The original record is kept.', requireText: true, textLabel: 'Reason', danger: true }); if (x) rev.mutate({ id: r.id, r: x }); }}>Reverse</Button>}
          </div>; } },
        ]} />
        <Pager page={page} pageSize={SIZE} total={list.data?.count ?? 0} onPage={setPage} />
      </Card>
    </>
  );
}
