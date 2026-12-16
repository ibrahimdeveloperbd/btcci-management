import { useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { Bell, Building2, CalendarDays, CreditCard, FileText, FolderOpen, IdCard, LayoutDashboard, LogOut, Menu, RefreshCw, User, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthProvider';
import { useI18n } from '../i18n/I18n';
import { supabase } from '../lib/supabase';
import { Badge, Spinner } from '../components/ui';
import { Logo, LangSwitch } from './PublicLayout';
import type { DictKey } from '../i18n/dict';

const items: { to: string; key: DictKey; icon: typeof User }[] = [
  { to: '/portal', key: 'portal.dashboard', icon: LayoutDashboard },
  { to: '/portal/profile', key: 'portal.profile', icon: User },
  { to: '/portal/company', key: 'portal.company', icon: Building2 },
  { to: '/portal/membership', key: 'portal.membership', icon: IdCard },
  { to: '/portal/invoices', key: 'portal.invoices', icon: FileText },
  { to: '/portal/payments', key: 'portal.payments', icon: CreditCard },
  { to: '/portal/renewal', key: 'portal.renewal', icon: RefreshCw },
  { to: '/portal/documents', key: 'portal.documents', icon: FolderOpen },
  { to: '/portal/notifications', key: 'portal.notifications', icon: Bell },
  { to: '/portal/events', key: 'portal.events', icon: CalendarDays },
];

export default function PortalLayout() {
  const { session, loading, member, signOut, isStaff } = useAuth(); const { t } = useI18n();
  const loc = useLocation(); const [open, setOpen] = useState(false);
  const unread = useQuery({
    queryKey: ['notif-unread', member?.id], enabled: !!member,
    queryFn: async () => (await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)).count ?? 0,
  });
  if (loading) return <Spinner />;
  if (!session) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (!member) return (
    <div className="container-page py-20 text-center">
      <h1 className="text-2xl font-semibold">No member record is linked to this account</h1>
      <p className="mt-2 text-navy-400">If you were recently approved, please use the activation link sent to your e-mail, or contact the BTCCI secretariat.</p>
      {isStaff && <a className="mt-4 inline-block text-gold-600 underline" href="/admin">Go to Admin Workspace</a>}
      <button onClick={signOut} className="mt-6 block w-full text-sm text-navy-500 underline">Sign out</button>
    </div>
  );
  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b border-navy-100 bg-white">
        <div className="container-page flex items-center justify-between py-3">
          <Logo />
          <div className="flex items-center gap-3">
            <LangSwitch />
            <div className="hidden text-right text-xs sm:block"><div className="font-semibold">{member.company_name}</div><div className="text-navy-400">{member.membership_number ?? 'Number pending'}</div></div>
            <button onClick={signOut} className="rounded p-2 hover:bg-navy-50" aria-label={t('nav.logout')}><LogOut className="h-4 w-4" /></button>
            <button className="rounded p-2 lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X /> : <Menu />}</button>
          </div>
        </div>
      </header>
      <div className="container-page flex gap-8 py-8">
        <aside className={clsx('w-60 shrink-0 lg:block', open ? 'block' : 'hidden')}>
          <div className="card overflow-hidden">
            <div className="bg-navy-800 p-4 text-white">
              <div className="text-xs uppercase tracking-widest text-gold-400">{t('nav.portal')}</div>
              <div className="mt-1 font-semibold">{member.full_name}</div>
              <div className="mt-2"><Badge status={member.status} /></div>
            </div>
            <nav className="py-2" aria-label="Member portal">
              {items.map(({ to, key, icon: Icon }) => (
                <NavLink key={to} to={to} end={to === '/portal'} onClick={() => setOpen(false)}
                  className={({ isActive }) => clsx('flex items-center gap-3 border-l-2 px-4 py-2 text-sm', isActive ? 'border-gold-500 bg-gold-50 text-navy-800' : 'border-transparent text-navy-500 hover:bg-navy-50')}>
                  <Icon className="h-4 w-4" />{t(key)}
                  {key === 'portal.notifications' && !!unread.data && <span className="ml-auto rounded-full bg-gold-500 px-1.5 text-[10px] text-white">{unread.data}</span>}
                </NavLink>
              ))}
            </nav>
          </div>
        </aside>
        <main className={clsx('min-w-0 flex-1', open && 'hidden lg:block')}><Outlet /></main>
      </div>
    </div>
  );
}
