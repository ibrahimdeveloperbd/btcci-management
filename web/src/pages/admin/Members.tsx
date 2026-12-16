import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileDown, Plus } from 'lucide-react';
import { orIlike, rpc, supabase } from '../../lib/supabase';
import { fmtDate, titleCase } from '../../lib/format';
import { exportExcel, exportPdf, type Column } from '../../lib/export';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DataTable, Input, PageHeader, Pager, Select, useToast } from '../../components/ui';
import MemberForm from './MemberForm';

const SIZE = 25;
const SELECT = 'id,membership_number,company_name,full_name,email,phone,category_code,status,verification_status,valid_until,joined_on,business_sectors(name_en)';
type M = Record<string, any> & { id: string };

export default function Members() {
  const nav = useNavigate(); const { can } = useAuth(); const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(''); const [page, setPage] = useState(0); const [adding, setAdding] = useState(false); const [sort, setSort] = useState('membership_number');
  const f = { status: params.get('status') ?? '', category: params.get('category') ?? '', verification: params.get('verification') ?? '' };
  const setF = (k: string, val: string) => { const p = new URLSearchParams(params); if (val) p.set(k, val); else p.delete(k); setParams(p); setPage(0); };
  const build = () => {
    let qy = supabase.from('members').select(SELECT, { count: 'exact' });
    if (f.status) qy = qy.eq('status', f.status); else qy = qy.neq('status', 'archived');
    if (f.category) qy = qy.eq('category_code', f.category);
    if (f.verification) qy = qy.eq('verification_status', f.verification);
    if (q.trim()) qy = qy.or(orIlike(['company_name', 'full_name', 'membership_number', 'email', 'phone'], q));
    return qy.order(sort, { ascending: sort !== 'created_at', nullsFirst: false });
  };
  const list = useQuery({ queryKey: ['members', f, q, page, sort], queryFn: async () => { const { data, count, error } = await build().range(page * SIZE, page * SIZE + SIZE - 1); if (error) throw error; return { rows: (data ?? []) as M[], count: count ?? 0 }; } });
  const cols: Column<M>[] = [
    { key: 'membership_number', label: 'Membership No' }, { key: 'company_name', label: 'Company' }, { key: 'full_name', label: 'Representative' },
    { key: 'category_code', label: 'Category' }, { key: 'sector', label: 'Sector', value: (r) => r.business_sectors?.name_en }, { key: 'email', label: 'E-mail' },
    { key: 'phone', label: 'Phone' }, { key: 'status', label: 'Status' }, { key: 'verification_status', label: 'Verification' }, { key: 'valid_until', label: 'Valid until' },
  ];
  const doExport = async (kind: 'xlsx' | 'pdf') => {
    try {
      const { data, error } = await build().limit(5000); if (error) throw error;
      await rpc('log_export', { p_entity: 'members', p_count: data?.length ?? 0, p_format: kind });
      if (kind === 'xlsx') await exportExcel('btcci-members', cols, (data ?? []) as M[]); else await exportPdf('btcci-members', 'Member list', cols, (data ?? []) as M[]);
    } catch (e) { toast.error(e); }
  };
  return (
    <>
      <PageHeader title="Members" actions={<>
        {can('members.export') && <><Button variant="outline" size="sm" icon={<FileDown className="h-4 w-4" />} onClick={() => doExport('xlsx')}>Excel</Button><Button variant="outline" size="sm" icon={<FileDown className="h-4 w-4" />} onClick={() => doExport('pdf')}>PDF</Button></>}
        {can('members.create') && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add member</Button>}
      </>} />
      <Card>
        <div className="mb-4 grid gap-2 md:grid-cols-5">
          <Input className="md:col-span-2" placeholder="Search name, company, number, e-mail, phone…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          <Select value={f.status} onChange={(e) => setF('status', e.target.value)}><option value="">Status: all (excl. archived)</option>{['pending_approval', 'active', 'inactive', 'suspended', 'left', 'archived'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select>
          <Select value={f.category} onChange={(e) => setF('category', e.target.value)}><option value="">Category: all</option><option value="general">General</option><option value="associate">Associate</option><option value="honorary">Honorary</option></Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value)}><option value="membership_number">Sort: number</option><option value="company_name">Sort: company</option><option value="valid_until">Sort: validity</option><option value="created_at">Sort: newest</option></Select>
        </div>
        <DataTable loading={list.isLoading} error={list.error} rows={list.data?.rows} onRowClick={(r) => nav(`/admin/members/${r.id}`)} columns={[
          { key: 'membership_number', label: 'No.', className: 'font-mono whitespace-nowrap', render: (r) => r.membership_number ?? <span className="text-navy-300">—</span> },
          { key: 'company_name', label: 'Company', render: (r) => <div><div className="font-medium">{r.company_name}</div><div className="text-xs text-navy-400">{r.full_name}</div></div> },
          { key: 'category_code', label: 'Category', render: (r) => titleCase(r.category_code) },
          { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
          { key: 'verification_status', label: 'Profile', render: (r) => <Badge status={r.verification_status} /> },
          { key: 'valid_until', label: 'Valid until', render: (r) => fmtDate(r.valid_until) },
        ]} />
        <Pager page={page} pageSize={SIZE} total={list.data?.count ?? 0} onPage={setPage} />
      </Card>
      {adding && <MemberForm onClose={() => setAdding(false)} onSaved={(id) => nav(`/admin/members/${id}`)} />}
    </>
  );
}
