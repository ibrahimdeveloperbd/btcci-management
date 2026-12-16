import { ResourceManager } from '../../components/crud/ResourceManager';
import { Badge, Notice, PageHeader } from '../../components/ui';

export default function Governance() {
  return (
    <>
      <PageHeader title="Board & Committees" />
      <div className="mb-6"><Notice>Board positions and history are managed here, separately from the member master data.</Notice></div>
      <div className="space-y-6">
        <ResourceManager config={{ table: 'board_terms', title: 'Board terms', order: { column: 'start_year' },
          fields: [{ name: 'title', label: 'Title', required: true, hint: 'e.g. Board of Directors 2025–2027' }, { name: 'start_year', label: 'Start year', type: 'number', required: true }, { name: 'end_year', label: 'End year', type: 'number' }, { name: 'is_current', label: 'Current board', type: 'boolean', hint: 'Only one term can be current' }],
          columns: [{ key: 'title', label: 'Term' }, { key: 'start_year', label: 'From' }, { key: 'end_year', label: 'To' }, { key: 'is_current', label: '', render: (r) => r.is_current && <Badge status="active">Current</Badge> }] }} />
        <ResourceManager config={{ table: 'board_members', title: 'Board members', sortable: true, select: '*, board_terms(title), board_positions(name_en)',
          fields: [{ name: 'term_id', label: 'Term', type: 'relation', required: true, relation: { table: 'board_terms', label: 'title', order: 'start_year' } },
            { name: 'position_id', label: 'Position', type: 'relation', required: true, relation: { table: 'board_positions', label: 'name_en', order: 'rank' } },
            { name: 'person_name', label: 'Name', required: true }, { name: 'company', label: 'Company' },
            { name: 'member_id', label: 'Linked member record (optional)', type: 'relation', relation: { table: 'members', label: 'company_name', order: 'company_name' } },
            { name: 'photo_url', label: 'Photo', type: 'image', full: true }, { name: 'bio_en', label: 'Bio (English)', type: 'textarea' }, { name: 'bio_bn', label: 'Bio (Bangla)', type: 'textarea' }, { name: 'sort_order', label: 'Order', type: 'number', default: 0 }],
          columns: [{ key: 'p', label: '', render: (r) => r.photo_url && <img src={r.photo_url} alt="" className="h-10 w-10 rounded-full object-cover" /> }, { key: 'person_name', label: 'Name' }, { key: 'pos', label: 'Position', render: (r) => r.board_positions?.name_en }, { key: 't', label: 'Term', render: (r) => r.board_terms?.title }] }} />
        <ResourceManager config={{ table: 'board_positions', title: 'Board positions', order: { column: 'rank', ascending: true },
          fields: [{ name: 'name_en', label: 'Position (English)', required: true }, { name: 'name_bn', label: 'Position (Bangla)' }, { name: 'rank', label: 'Rank (1 = highest)', type: 'number', required: true }],
          columns: [{ key: 'rank', label: 'Rank' }, { key: 'name_en', label: 'Position' }] }} />
        <ResourceManager config={{ table: 'past_presidents', title: 'Past Presidents', order: { column: 'from_year' },
          fields: [{ name: 'person_name', label: 'Name', required: true }, { name: 'company', label: 'Company' }, { name: 'from_year', label: 'From year', type: 'number', required: true }, { name: 'to_year', label: 'To year', type: 'number' }, { name: 'photo_url', label: 'Photo', type: 'image', full: true }],
          columns: [{ key: 'person_name', label: 'Name' }, { key: 'from_year', label: 'From' }, { key: 'to_year', label: 'To' }] }} />
        <ResourceManager config={{ table: 'committees', title: 'Standing committees', sortable: true,
          fields: [{ name: 'name_en', label: 'Name (English)', required: true }, { name: 'name_bn', label: 'Name (Bangla)' }, { name: 'term_label', label: 'Term', hint: 'e.g. 2025–2027' }, { name: 'description', label: 'Description', type: 'textarea' }, { name: 'is_active', label: 'Active', type: 'boolean', default: true }, { name: 'sort_order', label: 'Order', type: 'number', default: 0 }],
          columns: [{ key: 'name_en', label: 'Committee' }, { key: 'term_label', label: 'Term' }, { key: 'is_active', label: 'Active', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> }] }} />
        <ResourceManager config={{ table: 'committee_members', title: 'Committee members', sortable: true, select: '*, committees(name_en)',
          fields: [{ name: 'committee_id', label: 'Committee', type: 'relation', required: true, relation: { table: 'committees', label: 'name_en' } }, { name: 'person_name', label: 'Name', required: true },
            { name: 'role', label: 'Role', required: true, default: 'Member', hint: 'Chairman, Co-Chairman, Member…' }, { name: 'company', label: 'Company' },
            { name: 'member_id', label: 'Linked member (optional)', type: 'relation', relation: { table: 'members', label: 'company_name', order: 'company_name' } }, { name: 'sort_order', label: 'Order', type: 'number', default: 0 }],
          columns: [{ key: 'c', label: 'Committee', render: (r) => r.committees?.name_en }, { key: 'person_name', label: 'Name' }, { key: 'role', label: 'Role' }] }} />
      </div>
    </>
  );
}
