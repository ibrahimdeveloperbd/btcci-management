import { ResourceManager } from '../../components/crud/ResourceManager';
import { bdt, fmtDate } from '../../lib/format';
import { Badge, Notice, PageHeader } from '../../components/ui';

const cat = [{ value: 'general', label: 'General' }, { value: 'associate', label: 'Associate' }, { value: 'honorary', label: 'Honorary' }];
export default function Fees() {
  return (
    <>
      <PageHeader title="Fees & Offers" subtitle="Effective-dated fee schedules. Changing a fee never alters invoices already issued." />
      <div className="mb-6"><Notice>To change a fee: set an <em>Effective to</em> date on the current row, then add a new row with the new amount and <em>Effective from</em> date. Leave Category empty to apply to all categories.</Notice></div>
      <div className="space-y-6">
        <ResourceManager config={{
          table: 'fee_schedules', title: 'Fee schedules', canDelete: false, order: { column: 'effective_from' },
          fields: [
            { name: 'fee_type', label: 'Fee type', type: 'select', required: true, options: [{ value: 'registration', label: 'Registration (one-time)' }, { value: 'renewal', label: 'Annual / renewal' }] },
            { name: 'category_code', label: 'Category (blank = all)', type: 'select', options: cat },
            { name: 'amount', label: 'Amount (BDT)', type: 'number', required: true },
            { name: 'effective_from', label: 'Effective from', type: 'date', required: true }, { name: 'effective_to', label: 'Effective to', type: 'date' },
            { name: 'description', label: 'Description' }, { name: 'is_active', label: 'Active', type: 'boolean', default: true },
          ],
          columns: [{ key: 'fee_type', label: 'Type' }, { key: 'category_code', label: 'Category', render: (r) => r.category_code ?? 'All' }, { key: 'amount', label: 'Amount', render: (r) => bdt(r.amount) },
            { key: 'effective_from', label: 'From', render: (r) => fmtDate(r.effective_from) }, { key: 'effective_to', label: 'To', render: (r) => fmtDate(r.effective_to) }, { key: 'is_active', label: 'Active', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> }],
        }} />
        <ResourceManager config={{
          table: 'fee_discounts', title: 'Discounts & special offers', order: { column: 'valid_from' },
          fields: [
            { name: 'name', label: 'Offer name', required: true }, { name: 'applies_to', label: 'Applies to', type: 'select', required: true, options: [{ value: 'registration', label: 'Registration fee' }, { value: 'renewal', label: 'Annual fees' }, { value: 'any', label: 'Both' }] },
            { name: 'discount_type', label: 'Type', type: 'select', required: true, options: [{ value: 'percent', label: 'Percent' }, { value: 'fixed', label: 'Fixed amount (BDT)' }] },
            { name: 'value', label: 'Value', type: 'number', required: true }, { name: 'min_years', label: 'Minimum years paid', type: 'number', default: 1 },
            { name: 'valid_from', label: 'Valid from', type: 'date', required: true }, { name: 'valid_to', label: 'Valid to', type: 'date' }, { name: 'is_active', label: 'Active', type: 'boolean', default: true },
          ],
          columns: [{ key: 'name', label: 'Offer' }, { key: 'applies_to', label: 'Applies to' }, { key: 'value', label: 'Value', render: (r) => r.discount_type === 'percent' ? `${r.value}%` : bdt(r.value) },
            { key: 'min_years', label: 'Min years' }, { key: 'valid_from', label: 'From', render: (r) => fmtDate(r.valid_from) }, { key: 'valid_to', label: 'To', render: (r) => fmtDate(r.valid_to) }, { key: 'is_active', label: 'Active', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> }],
        }} />
      </div>
    </>
  );
}
