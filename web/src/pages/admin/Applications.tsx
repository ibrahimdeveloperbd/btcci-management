import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { orIlike, supabase } from '../../lib/supabase';
import { fmtDateTime, titleCase } from '../../lib/format';
import { Badge, Card, DataTable, Input, PageHeader, Pager, Select } from '../../components/ui';

const SIZE = 25;
export default function Applications() {
  const nav = useNavigate();
  const [status, setStatus] = useState('open'); const [q, setQ] = useState(''); const [page, setPage] = useState(0);
  const list = useQuery({
    queryKey: ['applications', status, q, page],
    queryFn: async () => {
      let qy = supabase.from('membership_applications').select('id,tracking_id,company_name,applicant_name,applicant_email,category_code,status,submitted_at', { count: 'exact' });
      if (status === 'open') qy = qy.in('status', ['submitted', 'under_review', 'clarification_requested']); else if (status) qy = qy.eq('status', status);
      if (q.trim()) qy = qy.or(orIlike(['company_name', 'applicant_name', 'tracking_id', 'applicant_email'], q));
      const { data, count, error } = await qy.order('submitted_at', { ascending: false }).range(page * SIZE, page * SIZE + SIZE - 1);
      if (error) throw error; return { rows: data ?? [], count: count ?? 0 };
    },
  });
  return (
    <>
      <PageHeader title="Membership Applications" subtitle="Review, request clarification, approve or reject." />
      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          <Input className="max-w-xs" placeholder="Search company, name, tracking ID…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          <Select className="max-w-[14rem]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}>
            <option value="open">Open (needs action)</option><option value="">All</option>
            {['submitted', 'under_review', 'clarification_requested', 'approved', 'rejected', 'withdrawn'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
          </Select>
        </div>
        <DataTable loading={list.isLoading} error={list.error} rows={list.data?.rows} onRowClick={(r) => nav(`/admin/applications/${r.id}`)} columns={[
          { key: 'tracking_id', label: 'Tracking ID', className: 'font-mono' }, { key: 'company_name', label: 'Company' }, { key: 'applicant_name', label: 'Applicant' },
          { key: 'category_code', label: 'Category', render: (r) => titleCase(r.category_code) }, { key: 'submitted_at', label: 'Submitted', render: (r) => fmtDateTime(r.submitted_at) },
          { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
        ]} />
        <Pager page={page} pageSize={SIZE} total={list.data?.count ?? 0} onPage={setPage} />
      </Card>
    </>
  );
}
