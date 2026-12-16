import { useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import {
  BarChart3, BookOpen, Building2, ClipboardList, FileSpreadsheet, FileText, Gauge, Globe, History, Image, Inbox, KeyRound, Landmark,
  LogOut, Menu, MessageSquare, Newspaper, Receipt, RefreshCw, Settings, ShieldCheck, Upload, UserCheck, Users, Wallet, X, CalendarDays, Hash, Coins,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { Spinner } from '../components/ui';
import { LangSwitch } from './PublicLayout';

type Item = { to: string; label: string; icon: ReactNode; perm?: string };
const groups: { title: string; items: Item[] }[] = [
  { title: 'Overview', items: [{ to: '/admin', label: 'Dashboard', icon: <Gauge /> }] },
  { title: 'Membership', items: [
    { to: '/admin/applications', label: 'Applications', icon: <ClipboardList />, perm: 'applications.view' },
    { to: '/admin/members', label: 'Members', icon: <Users />, perm: 'members.view' },
    { to: '/admin/verification', label: 'Profile Verification', icon: <UserCheck />, perm: 'members.verify' },
    { to: '/admin/reconciliation', label: 'Number Reconciliation', icon: <Hash />, perm: 'members.reconcile' },
    { to: '/admin/imports', label: 'Data Import', icon: <Upload />, perm: 'imports.manage' },
  ] },
  { title: 'Billing', items: [
    { to: '/admin/invoices', label: 'Invoices', icon: <FileText />, perm: 'invoices.view' },
    { to: '/admin/payments', label: 'Payments & Receipts', icon: <Receipt />, perm: 'payments.view' },
    { to: '/admin/renewals', label: 'Renewals', icon: <RefreshCw />, perm: 'invoices.create' },
    { to: '/admin/fees', label: 'Fees & Offers', icon: <Coins />, perm: 'fees.configure' },
  ] },
  { title: 'Finance', items: [
    { to: '/admin/vouchers', label: 'Vouchers & Approvals', icon: <Wallet />, perm: 'vouchers.view' },
    { to: '/admin/finance-setup', label: 'Heads & Accounts', icon: <Landmark />, perm: 'finance.view' },
    { to: '/admin/reports', label: 'Reports', icon: <BarChart3 />, perm: 'reports.membership' },
    { to: '/admin/finance-reports', label: 'Financial Reports', icon: <FileSpreadsheet />, perm: 'reports.finance' },
  ] },
  { title: 'Communications', items: [
    { to: '/admin/communications', label: 'SMS & E-mail', icon: <MessageSquare />, perm: 'communications.view' },
    { to: '/admin/messages', label: 'Contact Messages', icon: <Inbox />, perm: 'cms.manage' },
  ] },
  { title: 'Website', items: [
    { to: '/admin/cms/home', label: 'Homepage & Menus', icon: <Globe />, perm: 'cms.manage' },
    { to: '/admin/cms/pages', label: 'Pages', icon: <BookOpen />, perm: 'cms.manage' },
    { to: '/admin/cms/news', label: 'News & Notices', icon: <Newspaper />, perm: 'cms.manage' },
    { to: '/admin/cms/events', label: 'Events', icon: <CalendarDays />, perm: 'cms.manage' },
    { to: '/admin/cms/media', label: 'Gallery & Publications', icon: <Image />, perm: 'cms.manage' },
    { to: '/admin/governance', label: 'Board & Committees', icon: <Building2 />, perm: 'governance.manage' },
  ] },
  { title: 'Administration', items: [
    { to: '/admin/users', label: 'Staff Users', icon: <ShieldCheck />, perm: 'users.manage' },
    { to: '/admin/roles', label: 'Roles & Permissions', icon: <KeyRound />, perm: 'roles.manage' },
    { to: '/admin/settings', label: 'System Settings', icon: <Settings />, perm: 'settings.manage' },
    { to: '/admin/audit', label: 'Audit Logs', icon: <History />, perm: 'audit.view' },
  ] },
];

export default function AdminLayout() {
  const { session, loading, isStaff, profile, can, signOut } = useAuth();
  const loc = useLocation(); const [open, setOpen] = useState(false);
  if (loading) return <Spinner />;
  if (!session) return <Navigate to="/staff-login" state={{ from: loc.pathname }} replace />;
  if (!isStaff) return <Navigate to={'/portal'} replace />;
  const nav = (
    <nav className="space-y-5 py-4" aria-label="Admin">
      {groups.map((g) => {
        const visible = g.items.filter((i) => !i.perm || can(i.perm) || (i.perm === 'reports.membership' && can('reports.finance')));
        if (!visible.length) return null;
        return (
          <div key={g.title}>
            <div className="px-5 pb-1 text-[10px] font-semibold uppercase tracking-[.2em] text-gold-400/80">{g.title}</div>
            {visible.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.to === '/admin'} onClick={() => setOpen(false)}
                className={({ isActive }) => clsx('flex items-center gap-3 border-l-2 px-5 py-2 text-sm [&_svg]:h-4 [&_svg]:w-4',
                  isActive ? 'border-gold-400 bg-white/5 text-white' : 'border-transparent text-navy-200 hover:bg-white/5 hover:text-white')}>
                {i.icon}{i.label}
              </NavLink>
            ))}
          </div>
        );
      })}
    </nav>
  );
  return (
    <div className="flex min-h-screen bg-paper">
      <aside className={clsx('fixed inset-y-0 left-0 z-40 w-64 overflow-y-auto bg-navy-800 transition-transform lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <div className="grid h-9 w-9 place-items-center rounded border-2 border-gold-500 font-serif font-bold text-gold-400">BT</div>
          <div><div className="font-serif text-lg font-bold text-white">BTCCI</div><div className="text-[10px] uppercase tracking-widest text-gold-400">Staff Workspace</div></div>
        </div>
        {nav}
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-navy-900/40 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-navy-100 bg-white px-4 py-3 sm:px-6">
          <button className="rounded p-1 lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X /> : <Menu />}</button>
          <Link to="/" className="hidden text-xs text-navy-400 hover:text-gold-600 sm:block">← Public website</Link>
          <div className="ml-auto flex items-center gap-4">
            <LangSwitch />
            <div className="text-right text-xs"><div className="font-semibold text-navy-700">{profile?.full_name || profile?.email}</div><div className="text-navy-400">{profile?.email}</div></div>
            <button onClick={signOut} className="rounded p-2 text-navy-500 hover:bg-navy-50" aria-label="Sign out"><LogOut className="h-4 w-4" /></button>
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-6 lg:p-8"><Outlet /></main>
      </div>
    </div>
  );
}
