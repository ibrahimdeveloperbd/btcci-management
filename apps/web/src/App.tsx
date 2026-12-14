import { createBrowserRouter, Navigate, Outlet, RouterProvider } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/core/auth";
import { SessionProvider } from "@/core/session";
import { ToastProvider } from "@/ui/Toast";
import { HomeRedirect, RequireAuth, RequirePermission, RequirePlatform, RequireTenant, WithSession } from "@/app/guards";
import { PlatformLayout, TenantLayout } from "@/app/layouts";
import { LoginPage } from "@/modules/auth/LoginPage";
import { ForgotPasswordPage, ResetPasswordPage } from "@/modules/auth/PasswordPages";
import { AcceptInvitePage } from "@/modules/auth/AcceptInvitePage";
import { MfaPage } from "@/modules/auth/MfaPage";
import { NoAccessPage, ProfilePage } from "@/modules/account/AccountPages";
import { OverviewPage } from "@/modules/org/OverviewPage";
import { UsersPage } from "@/modules/org/UsersPage";
import { RolesPage } from "@/modules/org/RolesPage";
import { ModulesPage } from "@/modules/org/ModulesPage";
import { SettingsPage } from "@/modules/org/SettingsPage";
import { AuditPage, SupportPage } from "@/modules/org/SupportAndAuditPages";
import { lazy, Suspense } from "react";
import { LoadingBlock } from "@/ui/primitives";

// The platform console is loaded only for platform users (keeps charts out of the tenant bundle).
const PlatformOverviewPage = lazy(() => import("@/modules/platform/OverviewPage").then((m) => ({ default: m.PlatformOverviewPage })));
const TenantsPage = lazy(() => import("@/modules/platform/TenantsPage").then((m) => ({ default: m.TenantsPage })));
const NewTenantPage = lazy(() => import("@/modules/platform/NewTenantPage").then((m) => ({ default: m.NewTenantPage })));
const TenantDetailPage = lazy(() => import("@/modules/platform/TenantDetailPage").then((m) => ({ default: m.TenantDetailPage })));
const PlatformAuditPage = lazy(() => import("@/modules/platform/PlatformAuditPage").then((m) => ({ default: m.PlatformAuditPage })));

function Lazy(props: { children: React.ReactNode }) {
  return <Suspense fallback={<LoadingBlock label="…" />}>{props.children}</Suspense>;
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => count < 2 && !["42501", "PGRST301", "P0002"].includes((err as { code?: string })?.code ?? ""),
      refetchOnWindowFocus: false,
    },
  },
});

function Authed() {
  return (
    <RequireAuth>
      <WithSession>
        <Outlet />
      </WithSession>
    </RequireAuth>
  );
}

function SimpleShell(props: { children: React.ReactNode }) {
  return <div className="px-4 py-8 sm:px-6">{props.children}</div>;
}

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/forgot-password", element: <ForgotPasswordPage /> },
  { path: "/reset-password", element: <ResetPasswordPage /> },
  { path: "/accept-invite", element: <AcceptInvitePage /> },
  {
    element: <Authed />,
    children: [
      { path: "/", element: <HomeRedirect /> },
      { path: "/mfa", element: <MfaPage /> },
      { path: "/no-access", element: <NoAccessPage /> },
      { path: "/profile", element: <SimpleShell><ProfilePage /></SimpleShell> },
      {
        path: "/app",
        element: <RequireTenant><TenantLayout /></RequireTenant>,
        children: [
          { index: true, element: <OverviewPage /> },
          { path: "users", element: <RequirePermission any={["access.users.read"]}><UsersPage /></RequirePermission> },
          { path: "roles", element: <RequirePermission any={["access.roles.read"]}><RolesPage /></RequirePermission> },
          { path: "modules", element: <RequirePermission any={["settings.modules.manage", "settings.billing.read"]}><ModulesPage /></RequirePermission> },
          { path: "settings", element: <RequirePermission any={["settings.organization.edit", "settings.branding.edit", "settings.config.edit"]}><SettingsPage /></RequirePermission> },
          { path: "support", element: <RequirePermission any={["access.support.approve", "audit.read"]}><SupportPage /></RequirePermission> },
          { path: "audit", element: <RequirePermission any={["audit.read"]}><AuditPage /></RequirePermission> },
        ],
      },
      {
        path: "/platform",
        element: <RequirePlatform><PlatformLayout /></RequirePlatform>,
        children: [
          { index: true, element: <RequirePermission platform any={["platform.tenant.read"]}><Lazy><PlatformOverviewPage /></Lazy></RequirePermission> },
          { path: "tenants", element: <RequirePermission platform any={["platform.tenant.read"]}><Lazy><TenantsPage /></Lazy></RequirePermission> },
          { path: "tenants/new", element: <RequirePermission platform any={["platform.tenant.create"]}><Lazy><NewTenantPage /></Lazy></RequirePermission> },
          { path: "tenants/:id", element: <RequirePermission platform any={["platform.tenant.read"]}><Lazy><TenantDetailPage /></Lazy></RequirePermission> },
          { path: "audit", element: <RequirePermission platform any={["platform.audit.read"]}><Lazy><PlatformAuditPage /></Lazy></RequirePermission> },
        ],
      },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);

function Providers() {
  const { t } = useTranslation();
  return (
    <ToastProvider dismissLabel={t("common.close")}>
      <AuthProvider>
        <SessionProvider>
          <RouterProvider router={router} />
        </SessionProvider>
      </AuthProvider>
    </ToastProvider>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Providers />
    </QueryClientProvider>
  );
}
