import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { ResourceManager, publishAtField, statusCol, statusField } from '../../../components/crud/ResourceManager';
import { supabase } from '../../../lib/supabase';
import { fmtDateTime } from '../../../lib/format';
import { exportExcel } from '../../../lib/export';
import { Badge, Button, DataTable, Modal, PageHeader } from '../../../components/ui';

export default function EventsCms() {
  const [regs, setRegs] = useState<{ id: string; title_en: string } | null>(null);
  return (
    <>
      <PageHeader title="Events" />
      <ResourceManager config={{
        table: 'events', title: 'Events', searchFields: ['title_en'], order: { column: 'starts_at' },
        fields: [
          { name: 'title_en', label: 'Title (English)', required: true }, { name: 'title_bn', label: 'Title (Bangla)' },
          { name: 'slug', label: 'URL slug', type: 'slug', from: 'title_en', required: true }, { name: 'venue', label: 'Venue' },
          { name: 'starts_at', label: 'Starts', type: 'datetime', required: true }, { name: 'ends_at', label: 'Ends', type: 'datetime' },
          { name: 'cover_image', label: 'Cover image', type: 'image', full: true },
          { name: 'description_en', label: 'Description (English, HTML)', type: 'html' }, { name: 'description_bn', label: 'Description (Bangla, HTML)', type: 'html' },
          { name: 'registration_enabled', label: 'Member registration open', type: 'boolean' }, { name: 'registration_deadline', label: 'Registration deadline', type: 'datetime' },
          { name: 'capacity', label: 'Capacity (attendees)', type: 'number' }, { name: 'members_only', label: 'Members only', type: 'boolean' }, statusField, publishAtField,
        ],
        columns: [{ key: 'title_en', label: 'Event' }, { key: 'starts_at', label: 'Starts', render: (r) => fmtDateTime(r.starts_at) }, { key: 'reg', label: 'Registration', render: (r) => r.registration_enabled ? 'Open' : '—' }, statusCol],
        rowActions: (r) => r.registration_enabled && <Button size="sm" variant="ghost" aria-label="Registrations" onClick={() => setRegs({ id: r.id, title_en: r.title_en })}><Users className="h-3.5 w-3.5" /></Button>,
      }} />
      {regs && <Registrations ev={regs} onClose={() => setRegs(null)} />}
    </>
  );
}

function Registrations({ ev, onClose }: { ev: { id: string; title_en: string }; onClose: () => void }) {
  const q = useQuery({ queryKey: ['event-regs', ev.id], queryFn: async () => (await supabase.from('event_registrations').select('*, members(membership_number,company_name)').eq('event_id', ev.id).order('created_at')).data ?? [] });
  return (
    <Modal open onClose={onClose} title={`Registrations — ${ev.title_en}`} wide>
      <div className="mb-3 flex justify-between text-sm"><span>{q.data?.filter((r) => r.status === 'registered').reduce((a, r) => a + r.attendees, 0) ?? 0} attendees registered</span>
        <Button size="sm" variant="outline" onClick={() => exportExcel(`registrations-${ev.id.slice(0, 8)}`, [{ key: 'n', label: 'Membership No', value: (r: any) => r.members?.membership_number }, { key: 'c', label: 'Company', value: (r: any) => r.members?.company_name }, { key: 'name', label: 'Name' }, { key: 'email', label: 'E-mail' }, { key: 'phone', label: 'Phone' }, { key: 'attendees', label: 'Attendees' }, { key: 'status', label: 'Status' }], q.data ?? [])}>Excel</Button></div>
      <DataTable loading={q.isLoading} rows={q.data} columns={[{ key: 'c', label: 'Member', render: (r) => <>{r.members?.company_name}<div className="text-xs text-navy-400">{r.members?.membership_number}</div></> }, { key: 'name', label: 'Name' }, { key: 'phone', label: 'Phone' }, { key: 'attendees', label: 'Pax' }, { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> }]} />
    </Modal>
  );
}
