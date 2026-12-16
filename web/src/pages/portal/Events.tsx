import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { rpc, supabase } from '../../lib/supabase';
import { fmtDateTime } from '../../lib/format';
import { useI18n } from '../../i18n/I18n';
import { Badge, Button, Card, Empty, Notice, PageHeader, Spinner, useToast } from '../../components/ui';

export default function PortalEvents() {
  const { pick } = useI18n(); const toast = useToast(); const qc = useQueryClient();
  const enabled = useQuery({ queryKey: ['setting', 'event_registration_enabled'], queryFn: async () => (await supabase.from('app_settings').select('value').eq('key', 'event_registration_enabled').maybeSingle()).data?.value !== false });
  const events = useQuery({ queryKey: ['portal-events'], queryFn: async () => (await supabase.from('events').select('*').in('status', ['published', 'scheduled']).eq('registration_enabled', true).gte('starts_at', new Date().toISOString()).order('starts_at')).data ?? [] });
  const mine = useQuery({ queryKey: ['my-registrations'], queryFn: async () => (await supabase.from('event_registrations').select('*')).data ?? [] });
  const reg = useMutation({ mutationFn: (id: string) => rpc('register_for_event', { p_event: id, p_attendees: 1 }), onSuccess: () => { toast.success('Registered'); qc.invalidateQueries({ queryKey: ['my-registrations'] }); }, onError: toast.error });
  const cancel = useMutation({ mutationFn: async (id: string) => { const { error } = await supabase.from('event_registrations').update({ status: 'cancelled' }).eq('id', id); if (error) throw error; }, onSuccess: () => qc.invalidateQueries({ queryKey: ['my-registrations'] }), onError: toast.error });
  if (enabled.data === false) return <><PageHeader title="Events" /><Notice>Event registration is currently not available.</Notice></>;
  return (
    <>
      <PageHeader title="Event Registration" />
      {events.isLoading ? <Spinner /> : !events.data?.length ? <Card><Empty title="No events are open for registration." /></Card> : (
        <div className="grid gap-4 md:grid-cols-2">
          {events.data.map((e) => {
            const r = mine.data?.find((m) => m.event_id === e.id && m.status === 'registered');
            return (
              <Card key={e.id}>
                <h3 className="font-sans text-lg font-semibold">{pick(e, 'title')}</h3>
                <div className="mt-1 text-sm text-navy-500">{fmtDateTime(e.starts_at)}</div>
                {e.venue && <div className="flex items-center gap-1 text-sm text-navy-500"><MapPin className="h-3.5 w-3.5" />{e.venue}</div>}
                <div className="mt-4 flex items-center gap-2">
                  {r ? <><Badge status="registered" /><Button size="sm" variant="outline" onClick={() => cancel.mutate(r.id)}>Cancel</Button></>
                     : <Button size="sm" variant="gold" loading={reg.isPending} onClick={() => reg.mutate(e.id)}>Register</Button>}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
