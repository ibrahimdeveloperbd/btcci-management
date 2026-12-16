import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fmtDateTime } from '../../lib/format';
import { useI18n } from '../../i18n/I18n';
import { Empty, Spinner, Tabs } from '../../components/ui';
import { PageHero } from './Shared';

export default function Events() {
  const { pick } = useI18n(); const [when, setWhen] = useState('upcoming');
  const q = useQuery({
    queryKey: ['events-public', when],
    queryFn: async () => {
      const now = new Date().toISOString();
      let qy = supabase.from('events').select('*').in('status', ['published', 'scheduled']);
      qy = when === 'upcoming' ? qy.gte('starts_at', now).order('starts_at') : qy.lt('starts_at', now).order('starts_at', { ascending: false });
      return (await qy.limit(60)).data ?? [];
    },
  });
  return (
    <>
      <PageHero title="Events" eyebrow="Calendar" />
      <div className="container-page py-10">
        <Tabs value={when} onChange={setWhen} tabs={[{ value: 'upcoming', label: 'Upcoming' }, { value: 'past', label: 'Past events' }]} />
        {q.isLoading ? <Spinner /> : !q.data?.length ? <Empty title={when === 'upcoming' ? 'No upcoming events announced.' : 'No past events.'} /> : (
          <div className="grid gap-6 md:grid-cols-2">
            {q.data.map((e) => {
              const d = new Date(e.starts_at);
              return (
                <Link key={e.id} to={`/events/${e.slug}`} className="card flex overflow-hidden hover:border-gold-300">
                  <div className="w-24 shrink-0 bg-navy-800 py-4 text-center text-white"><div className="text-3xl font-semibold">{d.getDate()}</div><div className="text-xs uppercase text-gold-300">{d.toLocaleString('en', { month: 'short', year: 'numeric' })}</div></div>
                  <div className="p-5"><h2 className="font-sans text-lg font-semibold">{pick(e, 'title')}</h2>
                    <div className="mt-1 text-sm text-navy-400">{fmtDateTime(e.starts_at)}</div>
                    {e.venue && <div className="mt-1 flex items-center gap-1 text-sm text-navy-500"><MapPin className="h-3.5 w-3.5" />{e.venue}</div>}
                    {e.registration_enabled && when === 'upcoming' && <span className="mt-2 inline-block rounded bg-gold-50 px-2 py-0.5 text-xs text-gold-700">Registration open for members</span>}</div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
