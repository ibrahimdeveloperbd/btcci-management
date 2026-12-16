import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../lib/supabase';
import { ResourceManager } from '../../components/crud/ResourceManager';
import { Badge, Button, Card, Field, Input, PageHeader, Textarea, useToast } from '../../components/ui';

const DIR_FIELDS = ['membership_number', 'company_name', 'representative', 'designation', 'category_code', 'sector', 'website', 'company_email', 'company_phone', 'company_address', 'logo_path', 'valid_until'];
export default function Settings() {
  const toast = useToast(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: async () => Object.fromEntries(((await supabase.from('app_settings').select('*')).data ?? []).map((s) => [s.key, s.value])) });
  const [org, setOrg] = useState<Record<string, string>>({}); const [flags, setFlags] = useState<Record<string, boolean>>({}); const [dir, setDir] = useState<string[]>([]); const [terms, setTerms] = useState('');
  useEffect(() => { if (!q.data) return; setOrg(q.data.organization ?? {}); setDir(q.data.directory_fields ?? []); setTerms(q.data.invoice_terms ?? '');
    setFlags({ allow_partial_payments: !!q.data.allow_partial_payments, email_enabled: q.data.email_enabled !== false, sms_enabled: q.data.sms_enabled !== false, event_registration_enabled: q.data.event_registration_enabled !== false }); }, [q.data]);
  const save = useMutation({ mutationFn: async (rows: { key: string; value: unknown }[]) => { for (const r of rows) unwrap(await supabase.from('app_settings').update({ value: r.value }).eq('key', r.key).select()); },
    onSuccess: () => { toast.success('Settings saved'); qc.invalidateQueries(); }, onError: toast.error });
  return (
    <>
      <PageHeader title="System Settings" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Organisation & contact" actions={<Button size="sm" onClick={() => save.mutate([{ key: 'organization', value: org }])}>Save</Button>}>
          <div className="grid gap-3 sm:grid-cols-2">
            {[['name_en', 'Name (English)'], ['name_bn', 'Name (Bangla)'], ['short', 'Short name'], ['phone', 'Phone'], ['email', 'E-mail'], ['website', 'Website'], ['facebook', 'Facebook URL'], ['linkedin', 'LinkedIn URL'], ['youtube', 'YouTube URL']].map(([k, l]) => (
              <Field key={k} label={l}><Input value={org[k] ?? ''} onChange={(e) => setOrg({ ...org, [k]: e.target.value })} /></Field>))}
            <Field label="Address" className="sm:col-span-2"><Textarea rows={2} value={org.address ?? ''} onChange={(e) => setOrg({ ...org, address: e.target.value })} /></Field>
          </div>
        </Card>
        <div className="space-y-6">
          <Card title="Policies & switches" actions={<Button size="sm" onClick={() => save.mutate(Object.entries(flags).map(([key, value]) => ({ key, value })))}>Save</Button>}>
            {[['allow_partial_payments', 'Allow partial payments against invoices (policy decision)'], ['email_enabled', 'Send transactional e-mails'], ['sms_enabled', 'Send transactional SMS'], ['event_registration_enabled', 'Members can register for events']].map(([k, l]) => (
              <label key={k} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" className="accent-gold-500" checked={!!flags[k]} onChange={(e) => setFlags({ ...flags, [k]: e.target.checked })} />{l}</label>))}
          </Card>
          <Card title="Public directory fields" actions={<Button size="sm" onClick={() => save.mutate([{ key: 'directory_fields', value: dir }])}>Save</Button>}>
            <p className="mb-2 text-xs text-navy-400">Company name is always shown. NID and private documents are never public.</p>
            <div className="grid grid-cols-2 gap-1">{DIR_FIELDS.filter((f) => f !== 'company_name').map((f) => (
              <label key={f} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-gold-500" checked={dir.includes(f)} onChange={(e) => setDir(e.target.checked ? [...dir, f] : dir.filter((x) => x !== f))} />{f.replace(/_/g, ' ')}</label>))}</div>
          </Card>
          <Card title="Invoice terms" actions={<Button size="sm" onClick={() => save.mutate([{ key: 'invoice_terms', value: terms }])}>Save</Button>}><Textarea rows={3} value={terms} onChange={(e) => setTerms(e.target.value)} /></Card>
        </div>
      </div>
      <div className="mt-6">
        <ResourceManager config={{ table: 'business_sectors', title: 'Business sectors', sortable: true, canDelete: false,
          fields: [{ name: 'name_en', label: 'Sector (English)', required: true }, { name: 'name_bn', label: 'Sector (Bangla)' }, { name: 'is_active', label: 'Active', type: 'boolean', default: true }, { name: 'sort_order', label: 'Order', type: 'number', default: 0 }],
          columns: [{ key: 'name_en', label: 'Sector' }, { key: 'name_bn', label: 'Bangla' }, { key: 'is_active', label: 'Active', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> }] }} />
      </div>
    </>
  );
}
