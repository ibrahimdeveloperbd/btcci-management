import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertCircle, ClipboardList, Coins, FileWarning, RefreshCw, UserCheck, Users, Wallet } from 'lucide-react';
import { rpc, supabase } from '../../lib/supabase';
import { bdt, fmtDateTime } from '../../lib/format';
import { useAuth } from '../../auth/AuthProvider';
import { Card, ErrorBox, PageHeader, Spinner, StatCard } from '../../components/ui';

type Stats = Record<string, any>;
export default function AdminDashboard() {
  const { profile, can } = useAuth(); const qc = useQueryClient();
  const s = useQuery({ queryKey: ['dashboard'], queryFn: () => rpc<Stats>('dashboard_stats'), refetchInterval: 60_000 });
  const recent = useQuery({ queryKey: ['recent-activity'], enabled: can('audit.view'), queryFn: async () => (await supabase.from('audit_logs').select('*').order('occurred_at', { ascending: false }).limit(8)).data ?? [] });
  // Realtime: refresh dashboard when applications / payments change; polling above is the safe fallback.
  useEffect(() => {
    const ch = supabase.channel('admin-dash')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'membership_applications' }, () => qc.invalidateQueries({ queryKey: ['dashboard'] }))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'payments' }, () => qc.invalidateQueries({ queryKey: ['dashboard'] }))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [qc]);
  if (s.isLoading) return <Spinner />;
  if (s.error) return <ErrorBox error={s.error} />;
  const d = s.data ?? {};
  const monthly = (d.monthly ?? []).map((m: Stats) => ({ month: m.month, Income: Number(m.income ?? 0), Expense: Number(m.expense ?? 0) }));
  return (
    <>
      <PageHeader title="Dashboard" subtitle={`Welcome back${profile?.full_name ? ', ' + profile.full_name : ''}.`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active members" value={d.members_active ?? 0} icon={<Users />} to="/admin/members?status=active" />
        <StatCard label="Open applications" value={d.applications_open ?? 0} icon={<ClipboardList />} tone="gold" to="/admin/applications" />
        <StatCard label="Renewals due (this year)" value={d.renewals_due ?? 0} icon={<RefreshCw />} tone="red" to="/admin/renewals" />
        <StatCard label="Pending approval" value={d.members_pending ?? 0} icon={<AlertCircle />} tone="gold" to="/admin/members?status=pending_approval" />
        <StatCard label="Verification pending" value={d.verification_pending ?? 0} icon={<UserCheck />} to="/admin/verification" />
        <StatCard label="Outstanding dues" value={bdt(d.outstanding)} icon={<FileWarning />} tone="red" to="/admin/invoices" />
        {d.income_ytd != null && <StatCard label="Income (YTD, posted)" value={bdt(d.income_ytd)} icon={<Coins />} tone="green" />}
        {d.expense_ytd != null ? <StatCard label="Expense (YTD, posted)" value={bdt(d.expense_ytd)} icon={<Wallet />} /> : <StatCard label="Vouchers in workflow" value={d.vouchers_pending ?? 0} icon={<Wallet />} to="/admin/vouchers" />}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Members by status" className="lg:col-span-1">
          <dl className="space-y-2 text-sm">
            {[['Active', d.members_active], ['Inactive / suspended', d.members_inactive], ['Left', d.members_left], ['Pending approval', d.members_pending]].map(([k, v]) => <div key={k} className="flex justify-between"><dt>{k}</dt><dd className="font-semibold">{v ?? 0}</dd></div>)}
            <div className="border-t border-navy-100 pt-2" />
            {Object.entries(d.by_category ?? {}).map(([k, v]) => <div key={k} className="flex justify-between capitalize"><dt>{k}</dt><dd className="font-semibold">{String(v)}</dd></div>)}
          </dl>
        </Card>
        <Card title="Income vs expense — last 12 months (posted ledger)" className="lg:col-span-2">
          {monthly.length ? (
            <div className="h-64"><ResponsiveContainer><BarChart data={monthly}><CartesianGrid strokeDasharray="3 3" stroke="#E1E6EF" /><XAxis dataKey="month" fontSize={11} /><YAxis fontSize={11} /><Tooltip formatter={(v) => bdt(Number(v))} /><Legend /><Bar dataKey="Income" fill="#18263D" /><Bar dataKey="Expense" fill="#9B742C" /></BarChart></ResponsiveContainer></div>
          ) : <p className="text-sm text-navy-400">{d.monthly === null ? 'Financial charts require the reports.finance permission.' : 'No posted transactions yet.'}</p>}
        </Card>
      </div>
      {can('audit.view') && (
        <Card title="Recent activity" className="mt-6">
          <ul className="divide-y divide-navy-50 text-sm">{(recent.data ?? []).map((a) => (
            <li key={a.id} className="flex flex-wrap gap-3 py-2"><span className="w-40 text-navy-400">{fmtDateTime(a.occurred_at)}</span><span className="font-medium">{a.action}</span><span className="text-navy-500">{a.entity}</span>{a.note && <span className="text-navy-400">— {a.note}</span>}</li>))}</ul>
        </Card>
      )}
    </>
  );
}
