import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { rpc, supabase } from '../../lib/supabase';
import { fmtDate, titleCase } from '../../lib/format';
import { Badge, Button, Card, DataTable, Notice, PageHeader, Select, usePrompt, useToast } from '../../components/ui';

export default function Renewals() {
  const toast = useToast(); const ask = usePrompt(); const y = new Date().getFullYear();
  const [year, setYear] = useState(y);
  const due = useQuery({ queryKey: ['renewals-due', year], queryFn: async () => (await supabase.from('members').select('id,membership_number,company_name,category_code,status,valid_until,email,phone')
    .in('status', ['active', 'inactive']).neq('category_code', 'honorary').not('membership_number', 'is', null).or(`valid_until.is.null,valid_until.lt.${year}-12-31`).order('membership_number')).data ?? [] });
  const run = useMutation({ mutationFn: () => rpc<number>('generate_annual_renewal_invoices', { p_year: year }), onSuccess: (n) => toast.success(`${n} renewal invoice(s) generated. Members already invoiced for ${year} were skipped.`), onError: toast.error });
  return (
    <>
      <PageHeader title="Membership Renewals" subtitle="Renewal invoices are generated automatically on 1 January by the scheduled job. You can also run it manually — it never duplicates." />
      <Card title="Generate renewal invoices" className="mb-6">
        <div className="flex flex-wrap items-end gap-3">
          <label><span className="label">Membership year</span><Select value={year} onChange={(e) => setYear(Number(e.target.value))}>{[y - 1, y, y + 1].map((v) => <option key={v} value={v}>{v}</option>)}</Select></label>
          <Button icon={<RefreshCw className="h-4 w-4" />} loading={run.isPending} onClick={async () => { if (await ask({ title: `Generate ${year} renewal invoices?`, message: 'One invoice per eligible member (active/inactive, numbered, not Honorary) who is not already covered or invoiced for this year. Members are notified by e-mail/SMS.', confirmLabel: 'Generate' }) !== null) run.mutate(); }}>Generate for {year}</Button>
        </div>
        <div className="mt-4"><Notice>Members who paid in advance (valid until {year}-12-31 or later) are skipped automatically.</Notice></div>
      </Card>
      <Card title={`Not yet covered for ${year} (${due.data?.length ?? 0})`}>
        <DataTable loading={due.isLoading} rows={due.data} columns={[
          { key: 'membership_number', label: 'No.' }, { key: 'company_name', label: 'Company' }, { key: 'category_code', label: 'Category', render: (r) => titleCase(r.category_code) },
          { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> }, { key: 'valid_until', label: 'Valid until', render: (r) => fmtDate(r.valid_until) },
        ]} />
      </Card>
    </>
  );
}
