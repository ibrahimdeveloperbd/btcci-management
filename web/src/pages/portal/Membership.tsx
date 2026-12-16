import { useQuery } from '@tanstack/react-query';
import { Award, IdCard } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fmtDate, fmtDateTime, titleCase } from '../../lib/format';
import { certificatePdf, membershipCardPdf } from '../../lib/documents';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DL, Notice, PageHeader } from '../../components/ui';

export default function Membership() {
  const { member } = useAuth();
  const hist = useQuery({ queryKey: ['my-status-history'], queryFn: async () => (await supabase.from('member_status_history').select('*').order('changed_at', { ascending: false })).data ?? [] });
  if (!member) return null;
  const canDocs = !!member.membership_number && member.status === 'active';
  const m = { ...member, membership_number: member.membership_number ?? '' } as unknown as Parameters<typeof certificatePdf>[0];
  return (
    <>
      <PageHeader title="Membership" />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Membership details" className="lg:col-span-2">
          <DL items={[['Membership No.', member.membership_number ?? 'Pending'], ['Category', titleCase(member.category_code)], ['Status', <Badge key="s" status={member.status} />],
            ['Profile verification', <Badge key="v" status={member.verification_status} />], ['Member since', fmtDate(member.joined_on)], ['Valid until', fmtDate(member.valid_until)]]} />
        </Card>
        <div className="space-y-4">
          {/* Membership card preview */}
          <div className="aspect-[86/54] rounded-xl bg-navy-800 p-5 text-white shadow-card">
            <div className="font-serif text-xl font-bold text-gold-400">BTCCI</div>
            <div className="text-[9px] uppercase tracking-widest text-navy-300">Bangladesh Thai Chamber of Commerce &amp; Industry</div>
            <div className="mt-4 font-semibold">{member.full_name}</div><div className="text-xs text-navy-300">{member.company_name}</div>
            <div className="mt-2 flex items-end justify-between"><span className="font-mono text-lg text-gold-300">{member.membership_number ?? '—'}</span><span className="text-[10px] uppercase">{member.category_code}</span></div>
          </div>
          {!canDocs && <Notice tone="warn">Card and certificate are available once your membership is active and numbered.</Notice>}
          <Button className="w-full" icon={<IdCard className="h-4 w-4" />} disabled={!canDocs} onClick={() => membershipCardPdf(m)}>Download membership card</Button>
          <Button className="w-full" variant="gold" icon={<Award className="h-4 w-4" />} disabled={!canDocs} onClick={() => certificatePdf(m)}>Download certificate</Button>
        </div>
      </div>
      <Card title="Status history" className="mt-6">
        <ul className="space-y-2 text-sm">{(hist.data ?? []).map((h) => (
          <li key={h.id} className="flex flex-wrap items-center gap-2"><span className="w-40 text-navy-400">{fmtDateTime(h.changed_at)}</span><span className="text-xs uppercase text-navy-400">{h.kind}</span><Badge status={h.to_value} />{h.remarks && <span className="text-navy-500">— {h.remarks}</span>}</li>))}</ul>
      </Card>
    </>
  );
}
