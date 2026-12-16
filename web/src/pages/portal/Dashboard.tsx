import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarCheck, FileText, IdCard, ShieldCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { bdt, fmtDate, isCurrentYearCovered } from '../../lib/format';
import { useAuth } from '../../auth/AuthProvider';
import { useI18n } from '../../i18n/I18n';
import { Badge, Button, Card, Notice, PageHeader, StatCard } from '../../components/ui';

export default function PortalDashboard() {
  const { member } = useAuth(); const { t } = useI18n();
  const open = useQuery({ queryKey: ['my-open-invoices'], queryFn: async () => (await supabase.from('invoices').select('id,invoice_number,total_amount,paid_amount,due_date,status').in('status', ['issued', 'partially_paid']).order('due_date')).data ?? [] });
  const notes = useQuery({ queryKey: ['my-notifications', 5], queryFn: async () => (await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(5)).data ?? [] });
  if (!member) return null;
  const covered = isCurrentYearCovered(member.valid_until);
  const due = (open.data ?? []).reduce((s, i) => s + Number(i.total_amount) - Number(i.paid_amount), 0);
  return (
    <>
      <PageHeader title={`Welcome, ${member.full_name.split(' ')[0]}`} subtitle={member.company_name} />
      {member.status === 'pending_approval' && <div className="mb-4"><Notice tone="warn">Your membership record is awaiting approval by the secretariat.</Notice></div>}
      {member.verification_status !== 'verified' && (
        <div className="mb-4"><Notice tone="warn">
          Profile verification: <Badge status={member.verification_status} />. Please complete your <a className="underline" href="/portal/company">company profile</a> and upload <a className="underline" href="/portal/documents">documents</a>, then submit for verification.
        </Notice></div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Membership No." value={member.membership_number ?? 'Pending'} icon={<IdCard />} />
        <StatCard label="Status" value={<Badge status={member.status} />} icon={<ShieldCheck />} tone="gold" />
        <StatCard label="Valid until" value={fmtDate(member.valid_until)} icon={<CalendarCheck />} tone={covered ? 'green' : 'red'} />
        <StatCard label="Outstanding" value={bdt(due)} icon={<FileText />} tone={due > 0 ? 'red' : 'green'} to="/portal/invoices" />
      </div>
      {!covered && member.category_code !== 'honorary' && member.status !== 'pending_approval' && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
          <div className="flex items-center gap-2 text-amber-900"><AlertTriangle className="h-5 w-5" />Your membership for {new Date().getFullYear()} is not yet renewed.</div>
          <Button variant="gold" to="/portal/renewal">{t('portal.renewal')}</Button>
        </div>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Unpaid invoices" actions={<Button size="sm" variant="ghost" to="/portal/invoices">{t('common.viewAll')}</Button>}>
          {!open.data?.length ? <p className="text-sm text-navy-400">No unpaid invoices.</p> : (
            <ul className="divide-y divide-navy-50 text-sm">{open.data.map((i) => (
              <li key={i.id} className="flex justify-between py-2"><span>{i.invoice_number}<span className="ml-2 text-xs text-navy-400">due {fmtDate(i.due_date)}</span></span><span className="font-semibold">{bdt(Number(i.total_amount) - Number(i.paid_amount))}</span></li>))}</ul>
          )}
        </Card>
        <Card title={t('portal.notifications')} actions={<Button size="sm" variant="ghost" to="/portal/notifications">{t('common.viewAll')}</Button>}>
          {!notes.data?.length ? <p className="text-sm text-navy-400">No notifications.</p> : (
            <ul className="space-y-3 text-sm">{notes.data.map((n) => <li key={n.id}><div className="font-medium">{n.title}</div><div className="text-navy-500">{n.body}</div></li>)}</ul>
          )}
        </Card>
      </div>
    </>
  );
}
