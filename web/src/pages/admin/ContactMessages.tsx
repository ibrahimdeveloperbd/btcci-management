import { ResourceManager } from '../../components/crud/ResourceManager';
import { fmtDateTime } from '../../lib/format';
import { Badge, PageHeader } from '../../components/ui';

export default function ContactMessages() {
  return (
    <>
      <PageHeader title="Contact Messages" subtitle="Messages submitted through the public Contact page." />
      <ResourceManager config={{ table: 'contact_messages', title: 'Inbox', canDelete: false, searchFields: ['name', 'email', 'subject'],
        filters: [{ name: 'status', label: 'Status', options: [{ value: 'new', label: 'New' }, { value: 'read', label: 'Read' }, { value: 'closed', label: 'Closed' }] }],
        fields: [{ name: 'name', label: 'Name' }, { name: 'email', label: 'E-mail' }, { name: 'phone', label: 'Phone' }, { name: 'subject', label: 'Subject' }, { name: 'message', label: 'Message', type: 'textarea' },
          { name: 'status', label: 'Status', type: 'select', options: [{ value: 'new', label: 'New' }, { value: 'read', label: 'Read' }, { value: 'closed', label: 'Closed' }] }],
        columns: [{ key: 'created_at', label: 'Received', render: (r) => fmtDateTime(r.created_at) }, { key: 'name', label: 'From', render: (r) => <>{r.name}<div className="text-xs text-navy-400">{r.email}</div></> }, { key: 'subject', label: 'Subject' }, { key: 'status', label: 'Status', render: (r) => <Badge status={r.status === 'new' ? 'pending' : r.status === 'read' ? 'reviewed' : 'completed'}>{r.status}</Badge> }] }} />
    </>
  );
}
