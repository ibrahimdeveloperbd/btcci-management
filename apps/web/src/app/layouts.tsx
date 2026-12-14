import { useEffect, useState, type ReactNode } from "react";
import { NavLink, Outlet, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { unwrap } from "@/lib/errors";
import { formatDate, formatDateTime } from "@/lib/format";
import { useSession, tenantKey } from "@/core/session";
import { applyBranding, PLATFORM_COLORS } from "@/core/branding";
import { useIdleSignOut } from "@/core/useIdleSignOut";
import { currentLocale } from "@/i18n";
import { Alert, cx } from "@/ui/primitives";
import { platformNavigation, tenantNavigation, visibleTenantNav, type NavItem } from "./navigation";
import { MobileMenuButton, TenantSwitcher, UserMenu } from "./TopBar";

function SideLink(props: { item: Pick<NavItem, "to" | "labelKey" | "icon" | "end">; onNavigate: () => void }) {
  const { t } = useTranslation();
  const Icon = props.item.icon;
  return (
    <NavLink to={props.item.to} end={props.item.end} onClick={props.onNavigate}
      className={({ isActive }) => cx(
        "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition",
        isActive ? "bg-white/15 text-white" : "text-white/75 hover:bg-white/10 hover:text-white",
      )}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      {t(props.item.labelKey)}
    </NavLink>
  );
}

function Shell(props: { brandTitle: ReactNode; sidebar: (close: () => void) => ReactNode; topLeft: ReactNode; banners?: ReactNode; children: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const sidebar = (
    <div className="flex h-full flex-col bg-brand text-brand-contrast">
      <div className="flex h-16 items-center gap-3 border-b border-white/10 px-5">{props.brandTitle}</div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Main">{props.sidebar(close)}</nav>
    </div>
  );
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        {t("common.skipToContent")}
      </a>
      <aside className="fixed inset-y-0 left-0 hidden w-64 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/40" onClick={close} aria-hidden />
          <div className="absolute inset-y-0 left-0 w-72">
            {sidebar}
            <button type="button" onClick={close} aria-label={t("common.close")}
              className="absolute right-3 top-4 rounded p-1 text-white/80 hover:bg-white/10"><X className="h-5 w-5" aria-hidden /></button>
          </div>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-2">
            <MobileMenuButton onClick={() => setOpen(true)} label={t("nav.administration")} />
            {props.topLeft}
          </div>
          <UserMenu />
        </header>
        {props.banners && <div className="space-y-2 px-4 pt-4 sm:px-6">{props.banners}</div>}
        <main id="main" className="px-4 py-6 sm:px-6 lg:px-8">{props.children}</main>
      </div>
    </div>
  );
}

export function TenantLayout() {
  const { t } = useTranslation();
  const { ctx, can, hasModule, tenantId } = useSession();
  const locale = currentLocale();
  const config = useQuery({
    queryKey: tenantKey(tenantId, "config"),
    queryFn: async () => unwrap(await supabase.rpc("my_config")) as Record<string, unknown>,
    enabled: Boolean(tenantId),
  });

  useEffect(() => {
    applyBranding(config.data?.["branding.primary_color"] as string, config.data?.["branding.accent_color"] as string);
  }, [config.data]);
  useIdleSignOut(config.data?.["security.session_idle_minutes"] as number | undefined);

  const groups = visibleTenantNav(tenantNavigation, can, hasModule);
  const tz = ctx?.tenant?.timezone;

  const banners = (
    <>
      {ctx?.support && (
        <Alert tone="warning">
          {t("states.supportBanner", {
            access: t(`support.level_${ctx.support.access}`),
            time: formatDateTime(ctx.support.expires_at, locale, tz),
          })}
        </Alert>
      )}
      {ctx?.access_mode === "read_only" && <Alert tone="warning">{t("states.readOnlyBanner")}</Alert>}
      {ctx?.tenant?.status === "past_due" && <Alert tone="warning">{t("states.pastDueBanner")}</Alert>}
      {ctx?.tenant?.status === "trial" && ctx.tenant.trial_ends_at && (
        <Alert tone="info">{t("states.trialBanner", { date: formatDate(ctx.tenant.trial_ends_at, locale, tz) })}</Alert>
      )}
    </>
  );

  return (
    <Shell
      brandTitle={
        <>
          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-brand-accent text-sm font-bold text-brand-accent-contrast">
            {(ctx?.tenant?.name ?? "?").slice(0, 2).toUpperCase()}
          </span>
          <span className="line-clamp-2 text-sm font-semibold leading-tight">{ctx?.tenant?.name}</span>
        </>
      }
      sidebar={(close) => groups.map((g, i) => (
        <div key={g.labelKey ?? i} className="space-y-1">
          {g.labelKey && <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-white/50">{t(g.labelKey)}</p>}
          {g.items.map((item) => <SideLink key={item.to} item={item} onNavigate={close} />)}
        </div>
      ))}
      topLeft={<TenantSwitcher />}
      banners={banners}
    >
      <Outlet />
    </Shell>
  );
}

export function PlatformLayout() {
  const { t } = useTranslation();
  const { canPlatform, ctx } = useSession();
  useEffect(() => applyBranding(PLATFORM_COLORS.primary, PLATFORM_COLORS.accent), []);
  const items = platformNavigation.filter((i) => !i.platformPermission || canPlatform(i.platformPermission));
  return (
    <Shell
      brandTitle={<span className="text-sm font-semibold">{t("common.appName")} · {t("nav.platform")}</span>}
      sidebar={(close) => (
        <div className="space-y-1">
          {items.map((item) => <SideLink key={item.to} item={item} onNavigate={close} />)}
        </div>
      )}
      topLeft={
        <div className="flex items-center gap-3">
          <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white">{t("nav.platformConsole")}</span>
          {ctx?.tenant && <Link to="/app" className="text-sm text-slate-600 underline-offset-2 hover:underline">{t("nav.openOrganization")}: {ctx.tenant.name}</Link>}
        </div>
      }
    >
      <Outlet />
    </Shell>
  );
}

export function AuthLayout(props: { children: ReactNode; title: ReactNode; subtitle?: ReactNode; message?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100 px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-4 h-1.5 w-16 rounded-full bg-brand-accent-raw" aria-hidden />
          <h1 className="text-2xl font-semibold text-slate-900">{props.title}</h1>
          {props.subtitle && <p className="mt-2 text-sm text-slate-600">{props.subtitle}</p>}
        </div>
        {props.message && <div className="mb-4">{props.message}</div>}
        <div className="rounded-lg bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">{props.children}</div>
      </div>
    </div>
  );
}
