import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { rpc, supabase, unwrap } from '../../lib/supabase';
import { fmtDate } from '../../lib/format';
import { useAuth } from '../../auth/AuthProvider';
import { Button, Card, DL, Field, Input, Notice, PageHeader, useToast } from '../../components/ui';

export default function Profile() {
  const { member, refresh } = useAuth(); const toast = useToast();
  const [v, setV] = useState({ full_name: member?.full_name ?? '', designation: member?.designation ?? '', phone: member?.phone ?? '' });
  const [req, setReq] = useState({ nid_number: '', date_of_birth: '' });
  const save = useMutation({
    mutationFn: async () => { const d = unwrap(await supabase.from('members').update(v).eq('id', member!.id).select()); if (!(d as unknown[]).length) throw new Error('Not saved'); },
    onSuccess: () => { toast.success('Profile updated'); refresh(); }, onError: toast.error,
  });
  const change = useMutation({
    mutationFn: () => rpc('request_profile_change', { p_changes: Object.fromEntries(Object.entries(req).filter(([, x]) => x)) }),
    onSuccess: () => { toast.success('Change request sent for verification'); setReq({ nid_number: '', date_of_birth: '' }); }, onError: toast.error,
  });
  const pw = useMutation({
    mutationFn: async () => { const { error } = await supabase.auth.resetPasswordForEmail(member!.email, { redirectTo: `${location.origin}/set-password` }); if (error) throw error; },
    onSuccess: () => toast.success('A password reset link has been sent to your e-mail.'), onError: toast.error,
  });
  if (!member) return null;
  return (
    <>
      <PageHeader title="Personal Profile" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Contact details">
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-4">
            <Field label="Full name" required><Input value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} required /></Field>
            <Field label="Designation"><Input value={v.designation} onChange={(e) => setV({ ...v, designation: e.target.value })} /></Field>
            <Field label="Mobile"><Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
            <Field label="E-mail" hint="Contact the secretariat to change your login e-mail."><Input value={member.email ?? ''} disabled /></Field>
            <Button type="submit" loading={save.isPending}>Save</Button>
          </form>
        </Card>
        <div className="space-y-6">
          <Card title="Verified identity">
            <DL items={[['NID', member.nid_number ? `•••• ${String(member.nid_number).slice(-4)}` : '—'], ['Date of birth', fmtDate(member.date_of_birth)]]} />
            <form onSubmit={(e) => { e.preventDefault(); change.mutate(); }} className="mt-5 space-y-3 border-t border-navy-100 pt-4">
              <Notice>Changes to identity fields are reviewed by the secretariat before they take effect.</Notice>
              <Field label="Corrected NID number"><Input value={req.nid_number} onChange={(e) => setReq({ ...req, nid_number: e.target.value })} inputMode="numeric" /></Field>
              <Field label="Corrected date of birth"><Input type="date" value={req.date_of_birth} onChange={(e) => setReq({ ...req, date_of_birth: e.target.value })} /></Field>
              <Button type="submit" variant="outline" disabled={!req.nid_number && !req.date_of_birth} loading={change.isPending}>Request change</Button>
            </form>
          </Card>
          <Card title="Security"><Button variant="outline" onClick={() => pw.mutate()} loading={pw.isPending}>Send password reset link</Button></Card>
        </div>
      </div>
    </>
  );
}
