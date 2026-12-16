import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { fmtDateTime } from '../../lib/format';
import { Badge, Card, DataTable, PageHeader } from '../../components/ui';

export default function Verification() {
  const nav = useNavigate();
  const members = useQuery({ queryKey: ['verify-members'], queryFn: async () => (await supabase.from('members').select('id,membership_number,company_name,full_name,verification_status,updated_at').eq('verification_status', 'pending').order('updated_at')).data ?? [] });
  const docs = useQuery({ queryKey: ['verify-docs'], queryFn: async () => (await supabase.from('member_documents').select('id,doc_type,file_name,uploaded_at,member_id,members(company_name,membership_number)').eq('status', 'pending').order('uploaded_at')).data ?? [] });
  const changes = useQuery({ queryKey: ['verify-changes'], queryFn: async () => (await supabase.from('profile_change_requests').select('id,member_id,changes,requested_at,members(company_name,membership_number)').eq('status', 'pending').order('requested_at')).data ?? [] });
  return (
    <>
      <PageHeader title="Profile & Document Verification" subtitle="Separate from membership approval. Open a member to verify or reject." />
      <div className="space-y-6">
        <Card title={`Profiles submitted for verification (${members.data?.length ?? 0})`}>
          <DataTable loading={members.isLoading} rows={members.data} empty="Nothing waiting." onRowClick={(r) => nav(`/admin/members/${r.id}`)} columns={[{ key: 'membership_number', label: 'No.' }, { key: 'company_name', label: 'Company' }, { key: 'full_name', label: 'Representative' }, { key: 'verification_status', label: 'Status', render: (r) => <Badge status={r.verification_status} /> }, { key: 'updated_at', label: 'Updated', render: (r) => fmtDateTime(r.updated_at) }]} />
        </Card>
        <Card title={`Documents awaiting review (${docs.data?.length ?? 0})`}>
          <DataTable loading={docs.isLoading} rows={docs.data as any[]} empty="Nothing waiting." onRowClick={(r) => nav(`/admin/members/${r.member_id}`)} columns={[{ key: 'm', label: 'Member', render: (r) => <>{r.members?.company_name}<div className="text-xs text-navy-400">{r.members?.membership_number}</div></> }, { key: 'doc_type', label: 'Type' }, { key: 'file_name', label: 'File' }, { key: 'uploaded_at', label: 'Uploaded', render: (r) => fmtDateTime(r.uploaded_at) }]} />
        </Card>
        <Card title={`Change requests (${changes.data?.length ?? 0})`}>
          <DataTable loading={changes.isLoading} rows={changes.data as any[]} empty="Nothing waiting." onRowClick={(r) => nav(`/admin/members/${r.member_id}`)} columns={[{ key: 'm', label: 'Member', render: (r) => r.members?.company_name }, { key: 'changes', label: 'Fields', render: (r) => Object.keys(r.changes).join(', ') }, { key: 'requested_at', label: 'Requested', render: (r) => fmtDateTime(r.requested_at) }]} />
        </Card>
      </div>
    </>
  );
}
