import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../../lib/supabase';
import { Button, Field, Input, Modal, Notice, Select, Textarea, useToast } from '../../components/ui';

const FIELDS: [string, string, 'text' | 'email' | 'date' | 'textarea'][] = [
  ['full_name', 'Representative name', 'text'], ['designation', 'Designation', 'text'], ['email', 'E-mail', 'email'], ['phone', 'Mobile', 'text'],
  ['nid_number', 'NID', 'text'], ['date_of_birth', 'Date of birth', 'date'], ['company_name', 'Company name', 'text'], ['company_name_bn', 'Company name (Bangla)', 'text'],
  ['company_address', 'Company address', 'textarea'], ['business_type', 'Nature of business', 'text'], ['trade_license_no', 'Trade licence', 'text'], ['tin_no', 'TIN', 'text'],
  ['website', 'Website', 'text'], ['company_phone', 'Company phone', 'text'], ['company_email', 'Company e-mail', 'email'], ['joined_on', 'Member since', 'date'],
  ['internal_remarks', 'Internal remarks (staff only)', 'textarea'],
];

export default function MemberForm({ member, onClose, onSaved }: { member?: Record<string, any>; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast(); const isNew = !member?.id;
  const [v, setV] = useState<Record<string, any>>(() => ({
    category_code: member?.category_code ?? 'general', business_sector_id: member?.business_sector_id ?? '', show_in_directory: member?.show_in_directory ?? true,
    ...Object.fromEntries(FIELDS.map(([k]) => [k, member?.[k] ?? ''])),
  }));
  const sectors = useQuery({ queryKey: ['sectors-all'], queryFn: async () => (await supabase.from('business_sectors').select('id,name_en').order('name_en')).data ?? [] });
  const save = useMutation({
    mutationFn: async () => {
      if (!v.full_name?.trim() || !v.company_name?.trim()) throw new Error('Representative and company name are required.');
      if (v.nid_number && !/^(\d{10}|\d{13}|\d{17})$/.test(v.nid_number)) throw new Error('NID must be 10, 13 or 17 digits.');
      const payload = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === '' ? null : x]));
      const res = isNew ? await supabase.from('members').insert(payload).select('id') : await supabase.from('members').update(payload).eq('id', member!.id).select('id');
      const d = unwrap(res) as { id: string }[]; if (!d.length) throw new Error('Not saved — permission denied.');
      return d[0].id;
    },
    onSuccess: (id) => { toast.success(isNew ? 'Member created with status Pending Approval' : 'Member updated'); onSaved(id); }, onError: toast.error,
  });
  return (
    <Modal open onClose={onClose} title={isNew ? 'Add member' : 'Edit member'} wide>
      {isNew && <div className="mb-4"><Notice>New records start as <strong>Pending Approval</strong>. A membership number is allocated only when an authorised user approves the member.</Notice></div>}
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="grid gap-4 md:grid-cols-2">
        <Field label="Category" required>
          {/* Corporate is not a membership category. Honorary is invitation-based (staff only). */}
          <Select value={v.category_code} onChange={(e) => setV({ ...v, category_code: e.target.value })} disabled={!isNew}>
            <option value="general">General</option><option value="associate">Associate</option><option value="honorary">Honorary (Board invitation)</option>
          </Select>
        </Field>
        <Field label="Business sector"><Select value={v.business_sector_id} onChange={(e) => setV({ ...v, business_sector_id: e.target.value })}><option value="">—</option>{sectors.data?.map((s) => <option key={s.id} value={s.id}>{s.name_en}</option>)}</Select></Field>
        {FIELDS.map(([k, label, type]) => (
          <Field key={k} label={label} required={k === 'full_name' || k === 'company_name'} className={type === 'textarea' ? 'md:col-span-2' : ''}>
            {type === 'textarea' ? <Textarea rows={2} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} /> : <Input type={type} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}
          </Field>
        ))}
        <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" className="accent-gold-500" checked={!!v.show_in_directory} onChange={(e) => setV({ ...v, show_in_directory: e.target.checked })} />Show in public directory</label>
        <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
      </form>
    </Modal>
  );
}
