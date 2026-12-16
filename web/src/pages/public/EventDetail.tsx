import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, MapPin } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fmtDateTime } from '../../lib/format';
import { useI18n } from '../../i18n/I18n';
import { useAuth } from '../../auth/AuthProvider';
import { Button, Spinner } from '../../components/ui';
import { Html, PageHero } from './Shared';
import NotFound from './NotFound';

export default function EventDetail() {
  const { slug } = useParams(); const { pick } = useI18n(); const { member } = useAuth();
  const q = useQuery({ queryKey: ['event', slug], queryFn: async () => (await supabase.from('events').select('*').eq('slug', slug!).maybeSingle()).data });
  if (q.isLoading) return <Spinner />;
  if (!q.data) return <NotFound />;
  const e = q.data; const upcoming = new Date(e.starts_at) > new Date();
  return (
    <>
      <PageHero title={pick(e, 'title')} eyebrow="Event" />
      <div className="container-page grid gap-10 py-12 lg:grid-cols-3">
        <article className="lg:col-span-2">{e.cover_image && <img src={e.cover_image} alt="" className="mb-6 w-full rounded-lg" />}<Html html={pick(e, 'description')} /></article>
        <aside className="card h-fit space-y-3 p-6 text-sm">
          <div className="flex gap-2"><CalendarDays className="h-4 w-4 text-gold-500" />{fmtDateTime(e.starts_at)}{e.ends_at && ` – ${fmtDateTime(e.ends_at)}`}</div>
          {e.venue && <div className="flex gap-2"><MapPin className="h-4 w-4 text-gold-500" />{e.venue}</div>}
          {e.registration_enabled && upcoming && (
            member ? <Button variant="gold" className="w-full" to="/portal/events">Register in Member Portal</Button>
                   : <Button variant="gold" className="w-full" to="/login">Member login to register</Button>
          )}
        </aside>
      </div>
    </>
  );
}
