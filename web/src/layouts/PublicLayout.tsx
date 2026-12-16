import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AtSign, Globe, Mail, Menu, Phone, Share2, Video, X } from 'lucide-react';
import clsx from 'clsx';
import { supabase } from '../lib/supabase';
import { useI18n } from '../i18n/I18n';
import { useAuth } from '../auth/AuthProvider';

export type Org = { name_en: string; name_bn: string; short: string; address: string; phone: string; email: string; website: string; facebook?: string; linkedin?: string; youtube?: string };

// eslint-disable-next-line react-refresh/only-export-components
export function useOrg() {
  return useQuery({
    queryKey: ['setting', 'organization'], staleTime: 5 * 60_000,
    queryFn: async () => ((await supabase.from('app_settings').select('value').eq('key', 'organization').maybeSingle()).data?.value ?? {}) as Org,
  });
}

export function Logo({ light }: { light?: boolean }) {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-3" aria-label="BTCCI home">
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-md border-2 border-gold-500 bg-navy-800 font-serif text-lg font-bold text-gold-400">BT</div>
      <div className="leading-tight">
        <div className={clsx('font-serif text-xl font-bold tracking-wide', light ? 'text-white' : 'text-navy-800')}>BTCCI</div>
        <div className={clsx('hidden whitespace-nowrap text-[10px] uppercase tracking-[.18em] sm:block', !light && 'xl:hidden 2xl:block', light ? 'text-gold-300' : 'text-gold-600')}>Bangladesh Thai Chamber of Commerce &amp; Industry</div>
      </div>
    </Link>
  );
}

export function LangSwitch({ dark }: { dark?: boolean }) {
  const { lang, setLang } = useI18n();
  return (
    <div className={clsx('flex overflow-hidden rounded border text-xs', dark ? 'border-white/30' : 'border-navy-200')} role="group" aria-label="Language">
      {(['en', 'bn'] as const).map((l) => (
        <button key={l} onClick={() => setLang(l)} aria-pressed={lang === l}
          className={clsx('px-2 py-0.5', lang === l ? 'bg-gold-500 text-white' : dark ? 'text-white/80' : 'text-navy-500')}>{l === 'en' ? 'EN' : 'বাং'}</button>
      ))}
    </div>
  );
}

export default function PublicLayout() {
  const { t, pick } = useI18n(); const { session, member, isStaff } = useAuth();
  const org = useOrg().data;
  const [open, setOpen] = useState(false);
  const menu = useQuery({
    queryKey: ['menu', 'main'], staleTime: 5 * 60_000,
    queryFn: async () => (await supabase.from('cms_menu_items').select('*').eq('menu', 'main').eq('is_active', true).is('parent_id', null).order('sort_order')).data ?? [],
  });
  const items = menu.data ?? [];
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
      <div className="bg-navy-900 text-xs text-navy-200">
        <div className="container-page flex flex-wrap items-center justify-between gap-2 py-1.5">
          <div className="flex flex-wrap gap-4">
            {org?.phone && <span className="flex items-center gap-1"><Phone className="h-3 w-3 text-gold-400" />{org.phone}</span>}
            {org?.email && <a href={`mailto:${org.email}`} className="flex items-center gap-1 hover:text-white"><Mail className="h-3 w-3 text-gold-400" />{org.email}</a>}
          </div>
          <div className="flex items-center gap-3">
            <Link to="/track" className="hover:text-white">{t('nav.track')}</Link>
            {isStaff && <Link to="/admin" className="hover:text-white">{t('nav.admin')}</Link>}
            <LangSwitch dark />
          </div>
        </div>
      </div>
      <header className="sticky top-0 z-40 border-b border-navy-100 bg-white/95 backdrop-blur">
        <div className="container-page flex items-center justify-between py-3">
          <Logo />
          <nav className="hidden items-center gap-1 xl:flex" aria-label="Main">
            {items.map((m) => (
              <NavLink key={m.id} to={m.url} end={m.url === '/'} className={({ isActive }) => clsx('whitespace-nowrap rounded px-2.5 py-2 text-sm font-medium', isActive ? 'text-gold-600' : 'text-navy-700 hover:text-gold-600')}>
                {pick(m, 'label')}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link to={session && member ? '/portal' : '/login'} className="hidden whitespace-nowrap rounded-md bg-navy-800 px-4 py-2 text-sm font-medium text-white hover:bg-navy-700 sm:inline-flex">
              {session && member ? t('nav.portal') : t('nav.memberLogin')}
            </Link>
            <button className="rounded p-2 xl:hidden" onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open}>{open ? <X /> : <Menu />}</button>
          </div>
        </div>
        {open && (
          <nav className="border-t border-navy-100 bg-white xl:hidden" aria-label="Mobile">
            <div className="container-page grid grid-cols-2 gap-1 py-3">
              {items.map((m) => <Link key={m.id} to={m.url} onClick={() => setOpen(false)} className="rounded px-3 py-2 text-sm hover:bg-navy-50">{pick(m, 'label')}</Link>)}
              <Link to={session && member ? '/portal' : '/login'} onClick={() => setOpen(false)} className="col-span-2 rounded bg-navy-800 px-3 py-2 text-center text-sm text-white">{t('nav.memberLogin')}</Link>
            </div>
          </nav>
        )}
      </header>
      <main id="main" className="flex-1"><Outlet /></main>
      <footer className="bg-navy-900 text-navy-200">
        <div className="h-1 bg-gold-500" />
        <div className="container-page grid gap-8 py-12 md:grid-cols-4">
          <div className="md:col-span-2">
            <Logo light />
            <p className="mt-4 max-w-md text-sm leading-relaxed text-navy-300">{org?.address}</p>
            <div className="mt-4 flex gap-3">
              {org?.facebook && <a href={org.facebook} aria-label="Facebook" className="hover:text-gold-400"><Share2 className="h-5 w-5" /></a>}
              {org?.linkedin && <a href={org.linkedin} aria-label="LinkedIn" className="hover:text-gold-400"><AtSign className="h-5 w-5" /></a>}
              {org?.youtube && <a href={org.youtube} aria-label="YouTube" className="hover:text-gold-400"><Video className="h-5 w-5" /></a>}
              {org?.website && <a href={org.website} aria-label="Website" className="hover:text-gold-400"><Globe className="h-5 w-5" /></a>}
            </div>
          </div>
          <div>
            <h4 className="mb-3 font-sans text-xs font-semibold uppercase tracking-widest text-gold-400">Membership</h4>
            <ul className="space-y-2 text-sm">
              <li><Link to="/apply" className="hover:text-white">{t('nav.apply')}</Link></li>
              <li><Link to="/track" className="hover:text-white">{t('nav.track')}</Link></li>
              <li><Link to="/directory" className="hover:text-white">{t('directory.title')}</Link></li>
              <li><Link to="/login" className="hover:text-white">{t('nav.memberLogin')}</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="mb-3 font-sans text-xs font-semibold uppercase tracking-widest text-gold-400">Chamber</h4>
            <ul className="space-y-2 text-sm">
              {items.slice(1, 7).map((m) => <li key={m.id}><Link to={m.url} className="hover:text-white">{pick(m, 'label')}</Link></li>)}
              <li><Link to="/staff-login" className="hover:text-white">{t('nav.staff')}</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10 py-4 text-center text-xs text-navy-400">© {new Date().getFullYear()} {org?.name_en ?? 'BTCCI'}. {t('footer.rights')}</div>
      </footer>
    </div>
  );
}
