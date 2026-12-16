import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { bdt, fmtDate } from '../../lib/format';
import { invoicePdf } from '../../lib/documents';
import { Badge, Button, Card, DataTable, Notice, PageHeader } from '../../components/ui';

// eslint-disable-next-line react-refresh/only-export-components
export async function invoiceTerms() {
  return String((await supabase.from('app_settings').select('value').eq('key', 'invoice_terms').maybeSingle()).data?.value ?? '');
}

export default function Invoices() {
  const q = useQuery({ queryKey: ['my-invoices'], queryFn: async () => (await supabase.from('invoices').select('*').order('issue_date', { ascending: false })).data ?? [] });
  return (
    <>
      <PageHeader title="Invoices" />
      <Notice>To pay an invoice, use the payment details provided by the BTCCI secretariat. Payments are confirmed by BTCCI staff, after which your receipt appears under Payment History.</Notice>
      <Card className="mt-4">
        <DataTable loading={q.isLoading} error={q.error} rows={q.data} empty="No invoices yet." columns={[
          { key: 'invoice_number', label: 'Invoice' }, { key: 'issue_date', label: 'Issued', render: (r) => fmtDate(r.issue_date) },
          { key: 'due_date', label: 'Due', render: (r) => fmtDate(r.due_date) }, { key: 'total_amount', label: 'Amount', render: (r) => bdt(r.total_amount) },
          { key: 'bal', label: 'Balance', render: (r) => bdt(Number(r.total_amount) - Number(r.paid_amount)) },
          { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
          { key: 'pdf', label: '', render: (r) => <Button size="sm" variant="outline" icon={<Download className="h-3.5 w-3.5" />} onClick={async () => invoicePdf(r, await invoiceTerms())}>PDF</Button> },
        ]} />
      </Card>
    </>
  );
}
