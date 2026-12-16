import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown, FileUp } from 'lucide-react';
import { rpc, supabase, unwrap } from '../../lib/supabase';
import { fmtDateTime } from '../../lib/format';
import { exportExcel, parseSpreadsheet } from '../../lib/export';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DataTable, Notice, PageHeader, Select, usePrompt, useToast } from '../../components/ui';

const TEMPLATE = ['full_name', 'company_name', 'category', 'email', 'phone', 'designation', 'company_address', 'website', 'sector', 'nid_number', 'joined_on', 'valid_until_year', 'source_number'];
export default function Imports() {
  const { session, can } = useAuth(); const toast = useToast(); const ask = usePrompt(); const qc = useQueryClient();
  const [sel, setSel] = useState<string | null>(null); const [filter, setFilter] = useState('');
  const batches = useQuery({ queryKey: ['import-batches'], queryFn: async () => (await supabase.from('import_batches').select('*').order('created_at', { ascending: false })).data ?? [] });
  const cur = batches.data?.find((b) => b.id === sel);
  const rows = useQuery({ queryKey: ['import-rows', sel, filter], enabled: !!sel, queryFn: async () => { let q = supabase.from('import_rows').select('*').eq('batch_id', sel!).order('row_number').limit(1000); if (filter) q = q.eq('outcome', filter); return (await q).data ?? []; } });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['import-batches'] }); qc.invalidateQueries({ queryKey: ['import-rows'] }); };
  const stage = useMutation({
    mutationFn: async (file: File) => {
      const data = await parseSpreadsheet(file);
      if (!data.length) throw new Error('The file has no data rows.');
      if (!('company_name' in data[0])) throw new Error('Missing required column "company_name". Download the template.');
      const b = (unwrap(await supabase.from('import_batches').insert({ source_file: file.name }).select('id')) as { id: string }[])[0];
      for (let i = 0; i < data.length; i += 500) unwrap(await supabase.from('import_rows').insert(data.slice(i, i + 500).map((d, k) => ({ batch_id: b.id, row_number: i + k + 2, data: d }))).select('id'));
      await rpc('validate_import_batch', { p_batch: b.id });
      return b.id;
    },
    onSuccess: (id) => { toast.success('File staged and validated (dry run). Nothing has been imported yet.'); setSel(id); refresh(); }, onError: toast.error,
  });
  const act = useMutation({ mutationFn: ({ fn }: { fn: string }) => rpc(fn, { p_batch: sel }), onSuccess: () => { toast.success('Done'); refresh(); }, onError: toast.error });
  return (
    <>
      <PageHeader title="Member Data Import" subtitle="Dry-run validation → review errors & duplicates → commit. Board positions are NOT imported here." actions={<>
        <Button size="sm" variant="outline" icon={<FileDown className="h-4 w-4" />} onClick={() => exportExcel('btcci-member-import-template', TEMPLATE.map((k) => ({ key: k, label: k })), [{ full_name: 'Rahim Uddin', company_name: 'Example Ltd', category: 'General', email: 'rahim@example.com', phone: '01711000000', valid_until_year: '2026', source_number: '(old number, for reference only)' }])}>Template</Button>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-navy-800 px-3 py-1.5 text-xs font-medium text-white"><FileUp className="h-4 w-4" />{stage.isPending ? 'Processing…' : 'Upload .xlsx / .csv'}<input type="file" className="hidden" accept=".xlsx,.csv" disabled={stage.isPending} onChange={(e) => e.target.files?.[0] && stage.mutate(e.target.files[0])} /></label>
      </>} />
      <Notice>Categories must be General, Associate or Honorary (Corporate is rejected). Imported members receive <strong>no membership number</strong> — numbers are assigned via Number Reconciliation, because source-list numbers are known to be incorrect. Do not assume a final member count; import only the approved reconciled dataset.</Notice>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Batches">
          <ul className="-mx-2 space-y-1">{(batches.data ?? []).map((b) => <li key={b.id}><button onClick={() => setSel(b.id)} className={`w-full rounded px-2 py-2 text-left text-sm ${sel === b.id ? 'bg-gold-50' : 'hover:bg-navy-50'}`}><div className="truncate font-medium">{b.source_file}</div><div className="flex items-center gap-2 text-xs text-navy-400"><Badge status={b.status} />{fmtDateTime(b.created_at)}</div></button></li>)}</ul>
        </Card>
        <Card title={cur ? cur.source_file : 'Select a batch'} className="lg:col-span-2" actions={cur && <>
          <Button size="sm" variant="outline" onClick={() => exportExcel(`import-report-${cur.id.slice(0, 8)}`, [{ key: 'row_number', label: 'Row' }, { key: 'outcome', label: 'Outcome' }, { key: 'messages', label: 'Messages', value: (r: any) => (r.messages ?? []).join('; ') }, { key: 'company', label: 'Company', value: (r: any) => r.data?.company_name }], rows.data ?? [])}>Error report</Button>
          {['staged', 'validated'].includes(cur.status) && <Button size="sm" variant="outline" onClick={() => act.mutate({ fn: 'validate_import_batch' })}>Re-validate</Button>}
          {cur.status === 'validated' && (cur.imported_by !== session?.user.id || can('roles.manage')) && <Button size="sm" variant="gold" onClick={async () => { if (await ask({ title: `Commit ${cur.valid_rows} valid row(s)?`, message: 'Errors and duplicates are skipped. Members are created as Active without membership numbers.', confirmLabel: 'Commit import' }) !== null) act.mutate({ fn: 'commit_import_batch' }); }}>Commit</Button>}
          {cur.status === 'committed' && <Button size="sm" variant="danger" onClick={async () => { if (await ask({ title: 'Roll back this import?', message: 'Imported members are archived. Not possible once numbers, invoices or accounts exist.', danger: true }) !== null) act.mutate({ fn: 'rollback_import_batch' }); }}>Roll back</Button>}
        </>}>
          {!cur ? <p className="text-sm text-navy-400">Upload a file to start a dry run.</p> : <>
            <div className="mb-4 grid grid-cols-4 gap-2 text-center text-sm">{[['Total', cur.total_rows, ''], ['Valid', cur.valid_rows, 'valid'], ['Errors', cur.error_rows, 'error'], ['Duplicates', cur.duplicate_rows, 'duplicate']].map(([l, v, f]) => (
              <button key={l as string} onClick={() => setFilter(f as string)} className={`rounded border p-2 ${filter === f ? 'border-gold-400 bg-gold-50' : 'border-navy-100'}`}><div className="text-xl font-semibold">{v as number}</div><div className="text-xs text-navy-400">{l}</div></button>))}</div>
            {cur.status === 'validated' && cur.imported_by === session?.user.id && !can('roles.manage') && <div className="mb-3"><Notice tone="warn">A different authorised user must commit this import.</Notice></div>}
            <Select className="mb-3 max-w-[12rem]" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">All rows</option>{['valid', 'error', 'duplicate', 'imported', 'skipped'].map((x) => <option key={x}>{x}</option>)}</Select>
            <DataTable loading={rows.isLoading} rows={rows.data} columns={[{ key: 'row_number', label: 'Row' }, { key: 'c', label: 'Company', render: (r) => r.data?.company_name }, { key: 'n', label: 'Name', render: (r) => r.data?.full_name }, { key: 'cat', label: 'Category', render: (r) => r.data?.category }, { key: 'outcome', label: 'Outcome', render: (r) => <Badge status={r.outcome} /> }, { key: 'messages', label: 'Messages', render: (r) => <span className="text-xs text-red-700">{(r.messages ?? []).join('; ')}</span> }]} />
          </>}
        </Card>
      </div>
    </>
  );
}
