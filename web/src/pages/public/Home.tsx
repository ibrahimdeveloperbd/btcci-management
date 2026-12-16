import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Award, Briefcase, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Factory, Globe, Handshake, Landmark, MapPin, Plane, Star, TrendingUp, Users, type LucideIcon } from 'lucide-react';

const ICONS: Record<string, LucideIcon> = { TrendingUp, Briefcase, Users, Landmark, Globe, Handshake, Plane, Factory, Award, Star };
import { supabase } from '../../lib/supabase';
import { fmtDate } from '../../lib/format';
import { useI18n } from '../../i18n/I18n';
import { Button } from '../../components/ui';
import { Section } from './Shared';
import { useLive } from './hooks';

type Item = { title_en?: string; title_bn?: string; text_en?: string; text_bn?: string; icon?: string };

export default function Home() {
  const { t, pick } = useI18n();
  const slides = useLive('cms_sliders', { order: 'sort_order', asc: true });
  const sections = useQuery({ queryKey: ['sections'], queryFn: async () => (await supabase.from('cms_sections').select('*').eq('is_visible', true).order('sort_order')).data ?? [] });
  const news = useLive('cms_posts', { order: 'publish_at', limit: 3 });
  const events = useQuery({ queryKey: ['upcoming-events'], queryFn: async () => (await supabase.from('events').select('*').in('status', ['published', 'scheduled']).gte('starts_at', new Date().toISOString()).order('starts_at').limit(4)).data ?? [] });
  const albums = useLive('gallery_albums', { order: 'event_date', limit: 4 });
  const leaders = useQuery({ queryKey: ['leaders'], queryFn: async () => (await supabase.from('board_members').select('*, board_positions(name_en,name_bn,rank), board_terms!inner(is_current)').eq('board_terms.is_current', true).order('sort_order').limit(4)).data ?? [] });
  const sec = (k: string) => sections.data?.find((s) => s.section_key === k);
  const [i, setI] = useState(0);
  const sl = slides.data ?? [];
  useEffect(() => { if (sl.length < 2) return; const id = setInterval(() => setI((x) => (x + 1) % sl.length), 6000); return () => clearInterval(id); }, [sl.length]);
  const cur = sl[i];
  const about = sec('about'), focus = sec('focus_areas'), benefits = sec('benefits'), cta = sec('membership_cta');

  return (
    <>
      {/* Hero slider */}
      <section className="relative overflow-hidden bg-navy-900 text-white md:h-[600px]">
        {cur?.image_url && <img src={cur.image_url} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40 transition-opacity duration-700" />}
        <div className="absolute inset-0 bg-gradient-to-r from-navy-900 via-navy-900/80 to-transparent" />
        <div className="container-page relative flex min-h-[480px] flex-col justify-center pb-20 pt-14 md:h-full md:pb-16 md:pt-0">
          <div className="mb-4 flex items-center gap-3 text-xs font-semibold uppercase tracking-[.3em] text-gold-400"><span className="h-px w-10 bg-gold-400" />Bangladesh · Thailand</div>
          <h1 className="max-w-3xl text-4xl font-semibold leading-tight md:text-6xl">{cur ? pick(cur, 'title') : t('home.heroFallback')}</h1>
          <p className="mt-5 max-w-xl text-lg text-navy-200">{cur ? pick(cur, 'subtitle') : t('home.heroSub')}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button variant="gold" size="lg" to={cur?.cta_url || '/apply'}>{(cur && pick(cur, 'cta_label')) || t('home.joinCta')} <ArrowRight className="h-4 w-4" /></Button>
            <Button variant="light" size="lg" to="/about">About BTCCI</Button>
          </div>
          {sl.length > 1 && (
            <div className="absolute bottom-8 right-4 flex items-center gap-2 sm:right-8">
              <button aria-label="Previous slide" onClick={() => setI((i - 1 + sl.length) % sl.length)} className="rounded-full border border-white/30 p-2 hover:border-gold-400"><ChevronLeft className="h-4 w-4" /></button>
              {sl.map((_, k) => <button key={k} aria-label={`Slide ${k + 1}`} onClick={() => setI(k)} className={`h-1.5 rounded-full transition-all ${k === i ? 'w-8 bg-gold-400' : 'w-3 bg-white/40'}`} />)}
              <button aria-label="Next slide" onClick={() => setI((i + 1) % sl.length)} className="rounded-full border border-white/30 p-2 hover:border-gold-400"><ChevronRight className="h-4 w-4" /></button>
            </div>
          )}
        </div>
      </section>

      {/* Focus areas */}
      {focus && (
        <section className="relative z-10 mt-8 md:-mt-16">
          <div className="container-page grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(focus.items as Item[]).map((it, k) => {
              const Icon = ICONS[it.icon ?? ''] ?? Star;
              return (
                <div key={k} className="card border-t-2 border-t-gold-500 p-6">
                  <Icon className="h-7 w-7 text-gold-500" />
                  <h3 className="mt-4 font-sans text-base font-semibold">{pick(it as Record<string, unknown>, 'title')}</h3>
                  <p className="mt-2 text-sm text-navy-500">{pick(it as Record<string, unknown>, 'text')}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* About + benefits */}
      {(about || benefits) && <Section>
        <div className="grid gap-12 lg:grid-cols-2">
          {about && (
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-[.25em] text-gold-600">Who we are</div>
              <h2 className="text-4xl font-semibold">{pick(about, 'title')}</h2><div className="gold-rule mt-3" />
              <p className="mt-6 text-lg leading-relaxed text-navy-600">{pick(about, 'body')}</p>
              <Button variant="outline" to="/about" className="mt-6">{t('common.readMore')} <ArrowRight className="h-4 w-4" /></Button>
            </div>
          )}
          {benefits && (
            <div className="card bg-navy-800 p-8 text-white">
              <h3 className="text-2xl font-semibold text-gold-300">{pick(benefits, 'title')}</h3>
              <ul className="mt-6 space-y-3">
                {(benefits.items as Item[]).map((b, k) => <li key={k} className="flex gap-3 text-navy-100"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-gold-400" />{pick(b as Record<string, unknown>, 'title')}</li>)}
              </ul>
              <Button variant="gold" to="/membership" className="mt-8">Membership details</Button>
            </div>
          )}
        </div>
      </Section>}

      {/* Leadership */}
      {!!leaders.data?.length && (
        <Section title={t('home.leadership')} eyebrow="Board of Directors" className="bg-white" action={<Button variant="outline" to="/board">{t('home.boardCta')}</Button>}>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {leaders.data.map((l) => (
              <div key={l.id} className="text-center">
                <div className="mx-auto aspect-[4/5] w-full max-w-[220px] overflow-hidden rounded-lg bg-navy-100">{l.photo_url && <img src={l.photo_url} alt={l.person_name} loading="lazy" className="h-full w-full object-cover" />}</div>
                <h3 className="mt-4 font-sans font-semibold">{l.person_name}</h3>
                <div className="text-sm text-gold-600">{pick(l.board_positions, 'name')}</div>
                {l.company && <div className="text-xs text-navy-400">{l.company}</div>}
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* News + events */}
      <Section>
        <div className="grid gap-12 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <div className="mb-6 flex items-end justify-between"><h2 className="text-3xl font-semibold">{t('home.latestNews')}</h2><Link to="/news" className="text-sm text-gold-600 hover:underline">{t('common.viewAll')} →</Link></div>
            <div className="grid gap-6 md:grid-cols-3">
              {(news.data ?? []).map((n) => (
                <Link key={n.id} to={`/news/${n.slug}`} className="card group overflow-hidden">
                  <div className="aspect-video bg-navy-100">{n.cover_image && <img src={n.cover_image} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />}</div>
                  <div className="p-4"><div className="text-[10px] uppercase tracking-widest text-gold-600">{n.post_type} · {fmtDate(n.publish_at ?? n.created_at)}</div>
                    <h3 className="mt-1 font-sans text-sm font-semibold group-hover:text-gold-700">{pick(n, 'title')}</h3></div>
                </Link>
              ))}
              {!news.isLoading && !news.data?.length && <p className="text-sm text-navy-400">{t('common.noData')}</p>}
            </div>
          </div>
          <div>
            <div className="mb-6 flex items-end justify-between"><h2 className="text-3xl font-semibold">{t('home.upcomingEvents')}</h2></div>
            <div className="space-y-3">
              {(events.data ?? []).map((e) => {
                const d = new Date(e.starts_at);
                return (
                  <Link key={e.id} to={`/events/${e.slug}`} className="card flex gap-4 p-4 hover:border-gold-300">
                    <div className="w-14 shrink-0 rounded bg-navy-800 py-2 text-center text-white"><div className="text-xl font-semibold">{d.getDate()}</div><div className="text-[10px] uppercase text-gold-300">{d.toLocaleString('en', { month: 'short' })}</div></div>
                    <div><h3 className="font-sans text-sm font-semibold">{pick(e, 'title')}</h3>{e.venue && <div className="mt-1 flex items-center gap-1 text-xs text-navy-400"><MapPin className="h-3 w-3" />{e.venue}</div>}</div>
                  </Link>
                );
              })}
              {!events.isLoading && !events.data?.length && <p className="flex items-center gap-2 text-sm text-navy-400"><CalendarDays className="h-4 w-4" />No upcoming events announced.</p>}
              <Link to="/events" className="block text-sm text-gold-600 hover:underline">{t('common.viewAll')} →</Link>
            </div>
          </div>
        </div>
      </Section>

      {/* Gallery */}
      {!!albums.data?.length && (
        <Section title={t('home.gallery')} className="bg-white" action={<Link to="/gallery" className="text-sm text-gold-600 hover:underline">{t('common.viewAll')} →</Link>}>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {albums.data.map((a) => (
              <Link key={a.id} to={`/gallery?album=${a.id}`} className="group relative aspect-square overflow-hidden rounded-lg bg-navy-100">
                {a.cover_image && <img src={a.cover_image} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-navy-900/90 p-3 text-sm font-medium text-white">{pick(a, 'title')}</div>
              </Link>
            ))}
          </div>
        </Section>
      )}

      {/* Membership CTA */}
      <section className="bg-gold-500">
        <div className="container-page flex flex-col items-center justify-between gap-6 py-12 text-white md:flex-row">
          <div><h2 className="text-3xl font-semibold">{cta ? pick(cta, 'title') : t('home.joinCta')}</h2><p className="mt-2 text-gold-50">{cta ? pick(cta, 'body') : ''}</p></div>
          <div className="flex gap-3"><Button size="lg" to="/apply">{t('nav.apply')}</Button><Button size="lg" variant="light" to="/track">{t('nav.track')}</Button></div>
        </div>
      </section>
    </>
  );
}
