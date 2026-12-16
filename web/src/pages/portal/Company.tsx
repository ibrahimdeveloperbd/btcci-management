import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Building2, Upload } from 'lucide-react';
import { publicUrl, rpc, supabase, unwrap, uploadFile } from '../../lib/supabase';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DL, Field, Input, Notice, PageHeader, Select, Textarea, useToast } from '../../components/ui';

const editable = ['company_address', 'business_sector_id', 'business_type', 'website', 'company_phone', 'company_email', 'company_description', 'show_in_directory'] as const;

export default function Company() {
  const { member, refresh } = useAuth(); const toast = useToast();
  const [v, setV] = useState<Record<string, any>>(() => Object.fromEntries(editable.map((k) => [k, member?.[k] ?? (k === 'show_in_directory' ? true : '')])));
  const [req, setReq] = useState({ company_name: '', trade_license_no: '', tin_no: '' });
  const sectors = useQuery({ queryKey: ['sectors'], queryFn: async () => (await supabase.from('business_sectors').select('id,name_en').eq('is_active', true).order('name_en')).data ?? [] });
  const save = useMutation({
    mutationFn: async () => {
      const payload = { ...v, business_sector_id: v.business_sector_id || null, company_email: v.company_email || null };
      const d = unwrap(await supabase.from('members').update(payload).eq('id', member!.id).select()); if (!(d as unknown[]).length) throw new Error('Not saved');
    },
    onSuccess: () => { toast.success('Company profile saved'); refresh(); }, onError: toast.error,
  });
  const logo = useMutation({
    mutationFn: async (f: File) => { const p = await uploadFile('member-public', member!.id, f); unwrap(await supabase.from('members').update({ logo_path: p }).eq('id', member!.id).select()); },
    onSuccess: () => { toast.success('Logo updated'); refresh(); }, onError: toast.error,
  });
  const submit = useMutation({ mutationFn: () => rpc('submit_profile_for_verification'), onSuccess: () => { toast.success('Submitted for verification'); refresh(); }, onError: toast.error });
  const change = useMutation({
    mutationFn: () => rpc('request_profile_change', { p_changes: Object.fromEntries(Object.entries(req).filter(([, x]) => x)) }),
    onSuccess: () => { toast.success('Change request sent'); setReq({ company_name: '', trade_license_no: '', tin_no: '' }); }, onError: toast.error,
  });
  if (!member) return null;
  return (
    <>
      <PageHeader title="Company Profile" actions={<>
        <Badge status={member.verification_status} />
        {member.verification_status !== 'verified' && member.verification_status !== 'pending' && <Button size="sm" variant="gold" onClick={() => submit.mutate()} loading={submit.isPending}>Submit for verification</Button>}
      </>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Company details" className="lg:col-span-2">
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="grid gap-4 sm:grid-cols-2">
            <Field label="Address" className="sm:col-span-2"><Textarea rows={2} value={v.company_address} onChange={(e) => setV({ ...v, company_address: e.target.value })} /></Field>
            <Field label="Business sector"><Select value={v.business_sector_id ?? ''} onChange={(e) => setV({ ...v, business_sector_id: e.target.value })}><option value="">—</option>{sectors.data?.map((s) => <option key={s.id} value={s.id}>{s.name_en}</option>)}</Select></Field>
            <Field label="Nature of business"><Input value={v.business_type} onChange={(e) => setV({ ...v, business_type: e.target.value })} /></Field>
            <Field label="Website"><Input value={v.website} onChange={(e) => setV({ ...v, website: e.target.value })} /></Field>
            <Field label="Company phone"><Input value={v.company_phone} onChange={(e) => setV({ ...v, company_phone: e.target.value })} /></Field>
            <Field label="Company e-mail"><Input type="email" value={v.company_email} onChange={(e) => setV({ ...v, company_email: e.target.value })} /></Field>
            <Field label="About the company" className="sm:col-span-2"><Textarea rows={4} value={v.company_description} onChange={(e) => setV({ ...v, company_description: e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="accent-gold-500" checked={!!v.show_in_directory} onChange={(e) => setV({ ...v, show_in_directory: e.target.checked })} />List my company in the public member directory</label>
            <div className="sm:col-span-2"><Button type="submit" loading={save.isPending}>Save</Button></div>
          </form>
        </Card>
        <div className="space-y-6">
          <Card title="Logo">
            <div className="grid h-32 place-items-center rounded border border-navy-100 bg-navy-50">{member.logo_path ? <img src={publicUrl('member-public', member.logo_path)} alt="Logo" className="max-h-28 object-contain" /> : <Building2 className="h-10 w-10 text-navy-300" />}</div>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm text-gold-600"><Upload className="h-4 w-4" />Upload logo (PNG/JPG, ≤2 MB)
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && logo.mutate(e.target.files[0])} /></label>
          </Card>
          <Card title="Registered details">
            <DL items={[['Company', member.company_name], ['Trade licence', member.trade_license_no], ['TIN', member.tin_no]]} />
            <form onSubmit={(e) => { e.preventDefault(); change.mutate(); }} className="mt-4 space-y-3 border-t border-navy-100 pt-4">
              <Notice>These fields change only after verification.</Notice>
              <Field label="New company name"><Input value={req.company_name} onChange={(e) => setReq({ ...req, company_name: e.target.value })} /></Field>
              <Field label="New trade licence no."><Input value={req.trade_license_no} onChange={(e) => setReq({ ...req, trade_license_no: e.target.value })} /></Field>
              <Field label="New TIN"><Input value={req.tin_no} onChange={(e) => setReq({ ...req, tin_no: e.target.value })} /></Field>
              <Button type="submit" size="sm" variant="outline" disabled={!Object.values(req).some(Boolean)} loading={change.isPending}>Request change</Button>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
