import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { fmtDateTime } from '../../lib/format';
import { Card, DataTable, Input, Modal, PageHeader, Pager } from '../../components/ui';

const SIZE = 50;
export default function AuditLogs() {
  const [entity, setEntity] = useState(''); const [action, setAction] = useState(''); const [page, setPage] = useState(0); const [view, setView] = useState<Record<string, any> | null>(null);
  const q = useQuery({ queryKey: ['audit', entity, action, page], queryFn: async () => {
    let qy = supabase.from('audit_logs').select('*', { count: 'exact' }).order('occurred_at', { ascending: false });
    if (entity) qy = qy.ilike('entity', `%${entity}%`); if (action) qy = qy.ilike('action', `%${action}%`);
    const { data, count, error } = await qy.range(page * SIZE, page * SIZE + SIZE - 1); if (error) throw error;
    const ids = [...new Set((data ?? []).map((d) => d.actor_id).filter(Boolean))];
    const names = ids.length ? (await supabase.from('profiles').select('id,full_name,email').in('id', ids)).data ?? [] : [];
    return { rows: (data ?? []).map((d) => ({ ...d, actor: names.find((n) => n.id === d.actor_id)?.full_name || names.find((n) => n.id === d.actor_id)?.email || (d.actor_id ? d.actor_id.slice(0, 8) : 'system') })), count: count ?? 0 };
  } });
  return (
    <>
      <PageHeader title="Audit Logs" subtitle="Append-only record of approvals, financial actions, number allocation, role changes, publishing, imports and exports." />
      <Card>
        <div className="mb-4 flex gap-2"><Input className="max-w-xs" placeholder="Entity (e.g. members)" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(0); }} /><Input className="max-w-xs" placeholder="Action (e.g. APPROVED)" value={action} onChange={(e) => { setAction(e.target.value); setPage(0); }} /></div>
        <DataTable loading={q.isLoading} error={q.error} rows={q.data?.rows} onRowClick={setView} columns={[
          { key: 'occurred_at', label: 'When', render: (r) => fmtDateTime(r.occurred_at) }, { key: 'actor', label: 'User' }, { key: 'action', label: 'Action', className: 'font-mono text-xs' },
          { key: 'entity', label: 'Entity' }, { key: 'entity_id', label: 'Record', className: 'font-mono text-xs', render: (r) => String(r.entity_id ?? '').slice(0, 12) }, { key: 'note', label: 'Note' },
        ]} />
        <Pager page={page} pageSize={SIZE} total={q.data?.count ?? 0} onPage={setPage} />
      </Card>
      <Modal open={!!view} onClose={() => setView(null)} title={`${view?.action} — ${view?.entity}`} wide>
        <div className="grid gap-4 md:grid-cols-2 text-xs">
          <div><div className="label">Before</div><pre className="max-h-96 overflow-auto rounded bg-navy-50 p-2">{JSON.stringify(view?.old_data, null, 2)}</pre></div>
          <div><div className="label">After</div><pre className="max-h-96 overflow-auto rounded bg-navy-50 p-2">{JSON.stringify(view?.new_data, null, 2)}</pre></div>
        </div>
      </Modal>
    </>
  );
}
