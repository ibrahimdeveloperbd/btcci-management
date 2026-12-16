import { ResourceManager } from '../../components/crud/ResourceManager';
import { bdt } from '../../lib/format';
import { Badge, PageHeader } from '../../components/ui';

export default function FinanceSetup() {
  return (
    <>
      <PageHeader title="Income/Expense Heads & Accounts" subtitle="Heads are fully configurable. Heads linked to system flows (registration / subscription fee) cannot be removed." />
      <div className="space-y-6">
        <ResourceManager config={{
          table: 'finance_heads', title: 'Income & expense heads', canDelete: false, sortable: true,
          filters: [{ name: 'head_type', label: 'Type', options: [{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }] }],
          fields: [
            { name: 'head_type', label: 'Type', type: 'select', required: true, options: [{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }] },
            { name: 'code', label: 'Code', required: true }, { name: 'name_en', label: 'Name (English)', required: true }, { name: 'name_bn', label: 'Name (Bangla)' },
            { name: 'sort_order', label: 'Display order', type: 'number', default: 0 }, { name: 'is_active', label: 'Active', type: 'boolean', default: true },
          ],
          columns: [{ key: 'head_type', label: 'Type' }, { key: 'code', label: 'Code' }, { key: 'name_en', label: 'Name' }, { key: 'system_key', label: 'System link', render: (r) => r.system_key ?? '—' }, { key: 'is_active', label: 'Active', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> }],
        }} />
        <ResourceManager config={{
          table: 'finance_accounts', title: 'Cash & bank accounts', canDelete: false, order: { column: 'name', ascending: true },
          fields: [
            { name: 'name', label: 'Account name', required: true }, { name: 'account_type', label: 'Type', type: 'select', required: true, options: [{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank' }, { value: 'mobile_banking', label: 'Mobile banking' }] },
            { name: 'bank_name', label: 'Bank / provider' }, { name: 'account_no', label: 'Account number' }, { name: 'opening_balance', label: 'Opening balance', type: 'number', default: 0 }, { name: 'is_active', label: 'Active', type: 'boolean', default: true },
          ],
          columns: [{ key: 'name', label: 'Account' }, { key: 'account_type', label: 'Type' }, { key: 'bank_name', label: 'Bank' }, { key: 'opening_balance', label: 'Opening', render: (r) => bdt(r.opening_balance) }, { key: 'is_active', label: 'Active', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> }],
        }} />
      </div>
    </>
  );
}
