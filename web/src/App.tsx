import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import PublicLayout from './layouts/PublicLayout';
import { Spinner } from './components/ui';
import { useAuth } from './auth/AuthProvider';
import { Denied } from './components/ui';
import Home from './pages/public/Home';

const L = (f: () => Promise<{ default: React.ComponentType }>) => { const C = lazy(f); return <Suspense fallback={<Spinner />}><C /></Suspense>; };
function Perm({ p, children }: { p: string | string[]; children: ReactNode }) {
  const { can } = useAuth();
  return (Array.isArray(p) ? p.some(can) : can(p)) ? <>{children}</> : <Denied />;
}
const P = (p: string | string[], f: () => Promise<{ default: React.ComponentType }>) => <Perm p={p}>{L(f)}</Perm>;

const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/about', element: L(() => import('./pages/public/CmsPage')) },
      { path: '/membership', element: L(() => import('./pages/public/CmsPage')) },
      { path: '/page/:slug', element: L(() => import('./pages/public/CmsPage')) },
      { path: '/board', element: L(() => import('./pages/public/Board')) },
      { path: '/committees', element: L(() => import('./pages/public/Committees')) },
      { path: '/directory', element: L(() => import('./pages/public/Directory')) },
      { path: '/news', element: L(() => import('./pages/public/News')) },
      { path: '/news/:slug', element: L(() => import('./pages/public/NewsDetail')) },
      { path: '/events', element: L(() => import('./pages/public/Events')) },
      { path: '/events/:slug', element: L(() => import('./pages/public/EventDetail')) },
      { path: '/gallery', element: L(() => import('./pages/public/Gallery')) },
      { path: '/publications', element: L(() => import('./pages/public/Publications')) },
      { path: '/contact', element: L(() => import('./pages/public/Contact')) },
      { path: '/apply', element: L(() => import('./pages/public/Apply')) },
      { path: '/track', element: L(() => import('./pages/public/Track')) },
      { path: '/login', element: L(() => import('./pages/public/Login')) },
      { path: '/staff-login', element: L(() => import('./pages/public/StaffLogin')) },
      { path: '/set-password', element: L(() => import('./pages/public/SetPassword')) },
      { path: '*', element: L(() => import('./pages/public/NotFound')) },
    ],
  },
  {
    path: '/portal', element: L(() => import('./layouts/PortalLayout')),
    children: [
      { index: true, element: L(() => import('./pages/portal/Dashboard')) },
      { path: 'profile', element: L(() => import('./pages/portal/Profile')) },
      { path: 'company', element: L(() => import('./pages/portal/Company')) },
      { path: 'membership', element: L(() => import('./pages/portal/Membership')) },
      { path: 'invoices', element: L(() => import('./pages/portal/Invoices')) },
      { path: 'payments', element: L(() => import('./pages/portal/Payments')) },
      { path: 'renewal', element: L(() => import('./pages/portal/Renewal')) },
      { path: 'documents', element: L(() => import('./pages/portal/Documents')) },
      { path: 'notifications', element: L(() => import('./pages/portal/Notifications')) },
      { path: 'events', element: L(() => import('./pages/portal/Events')) },
    ],
  },
  {
    path: '/admin', element: L(() => import('./layouts/AdminLayout')),
    children: [
      { index: true, element: L(() => import('./pages/admin/Dashboard')) },
      { path: 'applications', element: P('applications.view', () => import('./pages/admin/Applications')) },
      { path: 'applications/:id', element: P('applications.view', () => import('./pages/admin/ApplicationDetail')) },
      { path: 'members', element: P('members.view', () => import('./pages/admin/Members')) },
      { path: 'members/:id', element: P('members.view', () => import('./pages/admin/MemberDetail')) },
      { path: 'verification', element: P('members.verify', () => import('./pages/admin/Verification')) },
      { path: 'reconciliation', element: P('members.reconcile', () => import('./pages/admin/Reconciliation')) },
      { path: 'imports', element: P('imports.manage', () => import('./pages/admin/Imports')) },
      { path: 'invoices', element: P('invoices.view', () => import('./pages/admin/Invoices')) },
      { path: 'payments', element: P('payments.view', () => import('./pages/admin/Payments')) },
      { path: 'renewals', element: P('invoices.create', () => import('./pages/admin/Renewals')) },
      { path: 'fees', element: P('fees.configure', () => import('./pages/admin/Fees')) },
      { path: 'vouchers', element: P('vouchers.view', () => import('./pages/admin/Vouchers')) },
      { path: 'finance-setup', element: P('finance.view', () => import('./pages/admin/FinanceSetup')) },
      { path: 'reports', element: P(['reports.membership', 'reports.finance'], () => import('./pages/admin/Reports')) },
      { path: 'finance-reports', element: P('reports.finance', () => import('./pages/admin/FinanceReports')) },
      { path: 'communications', element: P('communications.view', () => import('./pages/admin/Communications')) },
      { path: 'messages', element: P('cms.manage', () => import('./pages/admin/ContactMessages')) },
      { path: 'cms/home', element: P('cms.manage', () => import('./pages/admin/cms/HomeCms')) },
      { path: 'cms/pages', element: P('cms.manage', () => import('./pages/admin/cms/PagesCms')) },
      { path: 'cms/news', element: P('cms.manage', () => import('./pages/admin/cms/NewsCms')) },
      { path: 'cms/events', element: P('cms.manage', () => import('./pages/admin/cms/EventsCms')) },
      { path: 'cms/media', element: P('cms.manage', () => import('./pages/admin/cms/MediaCms')) },
      { path: 'governance', element: P('governance.manage', () => import('./pages/admin/Governance')) },
      { path: 'users', element: P('users.manage', () => import('./pages/admin/Users')) },
      { path: 'roles', element: P('roles.manage', () => import('./pages/admin/Roles')) },
      { path: 'settings', element: P('settings.manage', () => import('./pages/admin/Settings')) },
      { path: 'audit', element: P('audit.view', () => import('./pages/admin/AuditLogs')) },
    ],
  },
]);

export default function App() {
  const { loading } = useAuth();
  if (loading) return <Spinner />;
  return <RouterProvider router={router} />;
}
