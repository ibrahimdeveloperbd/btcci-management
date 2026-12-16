import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileDown } from 'lucide-react';
import { rpc, supabase } from '../../lib/supabase';
import { bdt, fmtDate, titleCase } from '../../lib/format';
import { exportExcel, exportPdf } from '../../lib/export';
import { Button, Card, DataTable, Input, PageHeader, Tabs, useToast } from '../../components/ui';

type S = { head_id: string; head_name: string; direction: 'in' | 'out'; total: number };
export default function FinanceReports() {
  const toast = useToast(); const y = new Date().getFullYear();
  const [from, setFrom] = useState(`${y}-01-01`); const [to, setTo] = useState(new Date().toISOString().slice(0, 10)); const [tab, setTab] = useState('summary');
  const sum = useQuery({ queryKey: ['fin-summary', from, to], queryFn: () => rpc<S[]>('finance_summary', { p_from: from, p_to: to }) });
  const ledger = useQuery({ queryKey: ['ledger', from, to], enabled: tab === 'ledger', queryFn: async () => (await supabase.from('ledger_entries').select('*, finance_heads(name_en), finance_accounts(name)').gte('entry_date', from).lte('entry_date', to).order('entry_date').order('id').limit(5000)).data ?? [] });
  const inc = (sum.data ?? []).filter((s) => s.direction === 'in'); const exp = (sum.data ?? []).filter((s) => s.direction === 'out');
  const ti = inc.reduce((a, b) => a + Number(b.total), 0), te = exp.reduce((a, b) => a + Number(b.total), 0);
  const doExport = async (kind: 'xlsx' | 'pdf') => {
    try {
      await rpc('log_export', { p_entity: `finance:${tab}`, p_count: tab === 'summary' ? sum.data?.length ?? 0 : ledger.data?.length ?? 0, p_format: kind });
      if (tab === 'summary') {
        const rows = [...inc.map((r) => ({ ...r, kind: 'Income' })), ...exp.map((r) => ({ ...r, kind: 'Expense' })), { kind: 'Net', head_name: 'Income − Expense', total: ti - te }];
        const cols = [{ key: 'kind', label: 'Type' }, { key: 'head_name', label: 'Head' }, { key: 'total', label: 'Amount (BDT)' }];
        if (kind === 'xlsx') await exportExcel(`income-expense-${from}-${to}`, cols, rows); else await exportPdf(`income-expense-${from}-${to}`, `Income & Expense Statement ${fmtDate(from)} – ${fmtDate(to)}`, cols, rows);
      } else {
        const cols = [{ key: 'entry_date', label: 'Date' }, { key: 'h', label: 'Head', value: (r: any) => r.finance_heads?.name_en }, { key: 'a', label: 'Account', value: (r: any) => r.finance_accounts?.name }, { key: 'direction', label: 'In/Out' }, { key: 'amount', label: 'Amount' }, { key: 'source_type', label: 'Source' }, { key: 'description', label: 'Description' }];
        if (kind === 'xlsx') await exportExcel(`ledger-${from}-${to}`, cols, ledger.data ?? []); else await exportPdf(`ledger-${from}-${to}`, `Ledger ${fmtDate(from)} – ${fmtDate(to)}`, cols, ledger.data ?? []);
      }
    } catch (e) { toast.error(e); }
  };
  return (
    <>
      <PageHeader title="Financial Reports" subtitle="Calculated only from posted ledger entries (confirmed payments and paid vouchers, net of reversals)." actions={<><Button size="sm" variant="outline" icon={<FileDown className="h-4 w-4" />} onClick={() => doExport('xlsx')}>Excel</Button><Button size="sm" variant="outline" icon={<FileDown className="h-4 w-4" />} onClick={() => doExport('pdf')}>PDF</Button></>} />
      <div className="mb-4 flex flex-wrap items-end gap-2"><label><span className="label">From</span><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label><span className="label">To</span><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></div>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'summary', label: 'Income & expense statement' }, { value: 'ledger', label: 'Ledger' }]} />
      {tab === 'summary' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {[['Income', inc, ti], ['Expense', exp, te]].map(([title, rows, total]) => (
            <Card key={title as string} title={title as string}>
              <table className="w-full text-sm"><tbody>{(rows as S[]).map((r) => <tr key={r.head_id ?? r.head_name} className="border-b border-navy-50"><td className="py-2">{r.head_name}</td><td className="py-2 text-right">{bdt(r.total)}</td></tr>)}
                <tr className="font-semibold"><td className="py-2">Total</td><td className="py-2 text-right">{bdt(total as number)}</td></tr></tbody></table>
            </Card>
          ))}
          <Card className="lg:col-span-2"><div className="flex justify-between text-lg"><span>Net surplus / (deficit)</span><strong className={ti - te >= 0 ? 'text-emerald-700' : 'text-red-700'}>{bdt(ti - te)}</strong></div></Card>
        </div>
      ) : (
        <Card>
          <DataTable loading={ledger.isLoading} rows={ledger.data} columns={[
            { key: 'entry_date', label: 'Date', render: (r) => fmtDate(r.entry_date) }, { key: 'h', label: 'Head', render: (r) => r.finance_heads?.name_en ?? '—' }, { key: 'a', label: 'Account', render: (r) => r.finance_accounts?.name ?? '—' },
            { key: 'direction', label: 'In/Out', render: (r) => (r.direction === 'in' ? 'In' : 'Out') }, { key: 'amount', label: 'Amount', render: (r) => <span className={Number(r.amount) < 0 ? 'text-red-700' : ''}>{bdt(r.amount)}</span> },
            { key: 'source_type', label: 'Source', render: (r) => titleCase(r.source_type) }, { key: 'description', label: 'Description' },
          ]} />
        </Card>
      )}
    </>
  );
}
