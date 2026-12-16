import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { supabase } from '../../lib/supabase';
import { fmtDateTime } from '../../lib/format';
import { useAuth } from '../../auth/AuthProvider';
import { Button, Card, Empty, PageHeader, Spinner } from '../../components/ui';

export default function Notifications() {
  const { member } = useAuth(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-notifications'], queryFn: async () => (await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100)).data ?? [] });
  // Realtime: new notifications appear without refresh (falls back to manual refresh if Realtime is unavailable)
  useEffect(() => {
    if (!member) return;
    const ch = supabase.channel(`notif-${member.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `member_id=eq.${member.id}` },
      () => { qc.invalidateQueries({ queryKey: ['my-notifications'] }); qc.invalidateQueries({ queryKey: ['notif-unread'] }); }).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [member, qc]);
  const markAll = useMutation({
    mutationFn: async () => { await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null); },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['my-notifications'] }); qc.invalidateQueries({ queryKey: ['notif-unread'] }); },
  });
  return (
    <>
      <PageHeader title="Notifications" actions={<Button size="sm" variant="outline" onClick={() => markAll.mutate()}>Mark all as read</Button>} />
      <Card>
        {q.isLoading ? <Spinner /> : !q.data?.length ? <Empty title="No notifications" /> : (
          <ul className="divide-y divide-navy-50">{q.data.map((n) => (
            <li key={n.id} className={clsx('flex gap-3 py-3', !n.read_at && 'font-medium')}>
              <span className={clsx('mt-2 h-2 w-2 shrink-0 rounded-full', n.read_at ? 'bg-navy-100' : 'bg-gold-500')} />
              <div className="flex-1"><div>{n.title}</div><div className="text-sm font-normal text-navy-500">{n.body}</div><div className="text-xs font-normal text-navy-300">{fmtDateTime(n.created_at)}</div></div>
              {n.link && <Link to={n.link} className="text-sm text-gold-600 hover:underline">Open</Link>}
            </li>))}</ul>
        )}
      </Card>
    </>
  );
}
