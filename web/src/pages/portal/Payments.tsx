import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { bdt, fmtDate, titleCase } from '../../lib/format';
import { receiptPdf } from '../../lib/documents';
import { Badge, Button, Card, DataTable, PageHeader } from '../../components/ui';

export default function Payments() {
  const q = useQuery({ queryKey: ['my-payments'], queryFn: async () => (await supabase.from('payments').select('*, invoices(invoice_number), receipts(*)').order('payment_date', { ascending: false })).data ?? [] });
  return (
    <>
      <PageHeader title="Payment History" />
      <Card>
        <DataTable loading={q.isLoading} error={q.error} rows={q.data} empty="No payments recorded yet." columns={[
          { key: 'payment_date', label: 'Date', render: (r) => fmtDate(r.payment_date) }, { key: 'inv', label: 'Invoice', render: (r) => r.invoices?.invoice_number },
          { key: 'amount', label: 'Amount', render: (r) => bdt(r.amount) }, { key: 'method', label: 'Method', render: (r) => titleCase(r.method) },
          { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
          { key: 'rc', label: 'Receipt', render: (r) => { const rc = Array.isArray(r.receipts) ? r.receipts[0] : r.receipts; return rc ? <Button size="sm" variant="outline" icon={<Download className="h-3.5 w-3.5" />} onClick={() => receiptPdf(rc)}>{rc.receipt_number}</Button> : '—'; } },
        ]} />
      </Card>
    </>
  );
}
