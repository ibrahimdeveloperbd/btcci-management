import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileDown } from 'lucide-react';
import { orIlike, rpc, supabase } from '../../lib/supabase';
import { bdt, fmtDate, titleCase } from '../../lib/format';
import { invoicePdf } from '../../lib/documents';
import { exportExcel } from '../../lib/export';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DataTable, Input, PageHeader, Pager, Select, useToast } from '../../components/ui';
import { RecordPaymentModal } from './billing';
import { invoiceTerms } from '../portal/Invoices';

const SIZE = 25;
export default function Invoices() {
  const { can } = useAuth(); const qc = useQueryClient(); const toast = useToast();
  const [status, setStatus] = useState('open'); const [q, setQ] = useState(''); const [page, setPage] = useState(0); const [paying, setPaying] = useState<Record<string, any> | null>(null);
  const build = () => {
    let qy = supabase.from('invoices').select('*, members!inner(id,company_name,membership_number)', { count: 'exact' });
    if (status === 'open') qy = qy.in('status', ['issued', 'partially_paid']); else if (status) qy = qy.eq('status', status);
    if (q.trim()) qy = qy.or(orIlike(['invoice_number'], q));
    return qy.order('issue_date', { ascending: false });
  };
  const list = useQuery({ queryKey: ['invoices', status, q, page], queryFn: async () => { const { data, count, error } = await build().range(page * SIZE, page * SIZE + SIZE - 1); if (error) throw error; return { rows: data ?? [], count: count ?? 0 }; } });
  return (
    <>
      <PageHeader title="Invoices" actions={<Button size="sm" variant="outline" icon={<FileDown className="h-4 w-4" />} onClick={async () => {
        try { const { data } = await build().limit(5000); await rpc('log_export', { p_entity: 'invoices', p_count: data?.length ?? 0, p_format: 'xlsx' });
          await exportExcel('btcci-invoices', [{ key: 'invoice_number', label: 'Invoice' }, { key: 'm', label: 'Member', value: (r: any) => r.members?.company_name }, { key: 'n', label: 'Membership No', value: (r: any) => r.members?.membership_number },
            { key: 'issue_date', label: 'Issued' }, { key: 'due_date', label: 'Due' }, { key: 'total_amount', label: 'Total' }, { key: 'paid_amount', label: 'Paid' }, { key: 'status', label: 'Status' }, { key: 'source', label: 'Source' }], data ?? []);
        } catch (e) { toast.error(e); } }}>Excel</Button>} />
      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          <Input className="max-w-xs" placeholder="Search invoice no…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          <Select className="max-w-[12rem]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}><option value="open">Unpaid</option><option value="">All</option>{['issued', 'partially_paid', 'paid', 'cancelled'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select>
        </div>
        <DataTable loading={list.isLoading} error={list.error} rows={list.data?.rows} columns={[
          { key: 'invoice_number', label: 'Invoice', className: 'font-mono' },
          { key: 'm', label: 'Member', render: (r) => <Link className="hover:text-gold-600" to={`/admin/members/${r.members.id}`}>{r.members.company_name}<div className="text-xs text-navy-400">{r.members.membership_number}</div></Link> },
          { key: 'issue_date', label: 'Issued', render: (r) => fmtDate(r.issue_date) }, { key: 'due_date', label: 'Due', render: (r) => fmtDate(r.due_date) },
          { key: 'total_amount', label: 'Total', render: (r) => bdt(r.total_amount) }, { key: 'bal', label: 'Balance', render: (r) => bdt(Number(r.total_amount) - Number(r.paid_amount)) },
          { key: 'source', label: 'Source', render: (r) => titleCase(r.source) }, { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
          { key: 'a', label: '', render: (r) => <div className="flex gap-1"><Button size="sm" variant="ghost" aria-label="PDF" onClick={async () => invoicePdf(r, await invoiceTerms())}><Download className="h-4 w-4" /></Button>
            {can('payments.record') && ['issued', 'partially_paid'].includes(r.status) && <Button size="sm" variant="gold" onClick={() => setPaying(r)}>Record payment</Button>}</div> },
        ]} />
        <Pager page={page} pageSize={SIZE} total={list.data?.count ?? 0} onPage={setPage} />
      </Card>
      {paying && <RecordPaymentModal invoice={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); qc.invalidateQueries({ queryKey: ['invoices'] }); }} />}
    </>
  );
}
