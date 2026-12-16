import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip, Legend } from 'recharts';
import { FileDown } from 'lucide-react';
import { rpc, supabase } from '../../lib/supabase';
import { bdt, fmtDate, titleCase } from '../../lib/format';
import { exportExcel, exportPdf, type Column } from '../../lib/export';
import { Button, Card, DataTable, PageHeader, Select, Tabs, useToast } from '../../components/ui';

const COLORS = ['#18263D', '#9B742C', '#5C6F92', '#D6B472', '#8E9DB8', '#6A4C1C'];
type R = Record<string, any>;
const REPORTS: Record<string, { label: string; cols: Column<R>[]; load: (y: number) => Promise<R[]> }> = {
  roster: { label: 'Member roster', cols: [{ key: 'membership_number', label: 'No.' }, { key: 'company_name', label: 'Company' }, { key: 'full_name', label: 'Representative' }, { key: 'category_code', label: 'Category' }, { key: 'status', label: 'Status' }, { key: 'valid_until', label: 'Valid until' }, { key: 'email', label: 'E-mail' }, { key: 'phone', label: 'Phone' }],
    load: async () => (await supabase.from('members').select('membership_number,company_name,full_name,category_code,status,valid_until,email,phone').neq('status', 'archived').order('membership_number', { nullsFirst: false })).data ?? [] },
  dues: { label: 'Outstanding dues', cols: [{ key: 'invoice_number', label: 'Invoice' }, { key: 'm', label: 'Member', value: (r) => r.members?.company_name }, { key: 'n', label: 'No.', value: (r) => r.members?.membership_number }, { key: 'due_date', label: 'Due' }, { key: 'bal', label: 'Balance', value: (r) => Number(r.total_amount) - Number(r.paid_amount) }],
    load: async () => (await supabase.from('invoices').select('invoice_number,due_date,total_amount,paid_amount,members(company_name,membership_number)').in('status', ['issued', 'partially_paid']).order('due_date')).data ?? [] },
  renewals: { label: 'Renewal status', cols: [{ key: 'membership_number', label: 'No.' }, { key: 'company_name', label: 'Company' }, { key: 'category_code', label: 'Category' }, { key: 'valid_until', label: 'Valid until' }, { key: 'state', label: 'This year', value: (r) => (r.valid_until && r.valid_until >= `${new Date().getFullYear()}-12-31` ? 'Paid' : 'Unpaid') }],
    load: async () => (await supabase.from('members').select('membership_number,company_name,category_code,valid_until').in('status', ['active', 'inactive']).neq('category_code', 'honorary').order('membership_number', { nullsFirst: false })).data ?? [] },
  collections: { label: 'Collections (payments)', cols: [{ key: 'payment_date', label: 'Date' }, { key: 'm', label: 'Member', value: (r) => r.members?.company_name }, { key: 'amount', label: 'Amount' }, { key: 'method', label: 'Method' }, { key: 'reference_no', label: 'Reference' }],
    load: async (y) => (await supabase.from('payments').select('payment_date,amount,method,reference_no,members(company_name)').eq('status', 'confirmed').gte('payment_date', `${y}-01-01`).lte('payment_date', `${y}-12-31`).order('payment_date')).data ?? [] },
  applications: { label: 'Applications', cols: [{ key: 'tracking_id', label: 'Tracking' }, { key: 'company_name', label: 'Company' }, { key: 'category_code', label: 'Category' }, { key: 'status', label: 'Status' }, { key: 'submitted_at', label: 'Submitted' }],
    load: async (y) => (await supabase.from('membership_applications').select('tracking_id,company_name,category_code,status,submitted_at').gte('submitted_at', `${y}-01-01`).lte('submitted_at', `${y}-12-31T23:59:59`).order('submitted_at')).data ?? [] },
};

export default function Reports() {
  const toast = useToast(); const [rep, setRep] = useState('roster'); const [year, setYear] = useState(new Date().getFullYear());
  const stats = useQuery({ queryKey: ['dashboard'], queryFn: () => rpc<R>('dashboard_stats') });
  const data = useQuery({ queryKey: ['report', rep, year], queryFn: () => REPORTS[rep].load(year) });
  const r = REPORTS[rep];
  const byCat = Object.entries(stats.data?.by_category ?? {}).map(([name, value]) => ({ name: titleCase(name), value: Number(value) }));
  const byStatus = [['Active', stats.data?.members_active], ['Inactive/Suspended', stats.data?.members_inactive], ['Left', stats.data?.members_left], ['Pending', stats.data?.members_pending]].map(([name, value]) => ({ name, value: Number(value ?? 0) }));
  const exp = async (kind: 'xlsx' | 'pdf') => {
    try { await rpc('log_export', { p_entity: `report:${rep}`, p_count: data.data?.length ?? 0, p_format: kind });
      if (kind === 'xlsx') await exportExcel(`btcci-${rep}-${year}`, r.cols, data.data ?? []); else await exportPdf(`btcci-${rep}-${year}`, `${r.label} — ${year}`, r.cols, data.data ?? []); } catch (e) { toast.error(e); }
  };
  return (
    <>
      <PageHeader title="Membership Reports & Analytics" />
      <div className="mb-6 grid gap-6 md:grid-cols-2">
        {[['Members by category', byCat], ['Members by status', byStatus]].map(([title, d]) => (
          <Card key={title as string} title={title as string}><div className="h-56"><ResponsiveContainer><PieChart><Pie data={d as R[]} dataKey="value" nameKey="name" outerRadius={80} label>{(d as R[]).map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip /><Legend /></PieChart></ResponsiveContainer></div></Card>
        ))}
      </div>
      <Card title="Reports" actions={<><Button size="sm" variant="outline" icon={<FileDown className="h-4 w-4" />} onClick={() => exp('xlsx')}>Excel</Button><Button size="sm" variant="outline" icon={<FileDown className="h-4 w-4" />} onClick={() => exp('pdf')}>PDF</Button></>}>
        <Tabs value={rep} onChange={setRep} tabs={Object.entries(REPORTS).map(([value, x]) => ({ value, label: x.label }))} />
        {['collections', 'applications'].includes(rep) && <div className="mb-4 w-40"><Select value={year} onChange={(e) => setYear(Number(e.target.value))}>{[0, 1, 2, 3, 4].map((d) => <option key={d}>{new Date().getFullYear() - d}</option>)}</Select></div>}
        <DataTable loading={data.isLoading} error={data.error} rows={(data.data ?? []).slice(0, 300).map((x, i) => ({ ...x, id: x.id ?? i }))} columns={r.cols.map((c) => ({ key: c.key, label: c.label, render: (row: R) => {
          const v = c.value ? c.value(row) : row[c.key];
          if (['amount', 'bal'].includes(c.key)) return bdt(v as number);
          if (/date|until|_at$/.test(c.key)) return fmtDate(v as string);
          return String(v ?? '—');
        } }))} />
        {(data.data?.length ?? 0) > 300 && <p className="mt-2 text-xs text-navy-400">Showing first 300 of {data.data!.length} rows. Export for the full report.</p>}
      </Card>
    </>
  );
}
