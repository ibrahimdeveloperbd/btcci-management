import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Blocks, CalendarClock, CreditCard, Users } from "lucide-react";
import { useSession } from "@/core/session";
import { QueryState } from "@/core/feedback";
import { currentLocale } from "@/i18n";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { Badge, Card, EmptyState, Kpi, PageHeader } from "@/ui/primitives";
import { useAuditLog, useDirectory, useModuleCatalog, useSubscription } from "./api";
import { statusTone } from "./shared";

export function OverviewPage() {
  const { t } = useTranslation();
  const locale = currentLocale();
  const { ctx, can } = useSession();
  const tenant = ctx!.tenant!;
  const tz = tenant.timezone;
  const directory = useDirectory();
  const subscription = useSubscription();
  const modules = useModuleCatalog();
  const audit = useAuditLog({ page: 1, pageSize: 6 });

  const activeStaff = directory.data?.filter((d) => d.status === "active").length;
  const enabled = (modules.data ?? []).filter((m) => !m.is_core && ctx?.modules?.includes(m.key));

  return (
    <div className="space-y-6">
      <PageHeader title={tenant.name} subtitle={tenant.legal_name ?? t("org.overviewTitle")}
        actions={<Badge tone={statusTone(tenant.status)}>{t(`platform.status_${tenant.status}`)}</Badge>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {can("access.users.read") && (
          <Kpi label={t("org.activeStaff")} icon={<Users className="h-5 w-5" />}
            value={activeStaff === undefined ? "…" : formatNumber(activeStaff, locale)} />
        )}
        <Kpi label={t("org.enabledModules")} icon={<Blocks className="h-5 w-5" />}
          value={modules.isLoading ? "…" : formatNumber(enabled.length, locale)} />
        {can("settings.billing.read") && (
          <Kpi label={t("org.plan")} icon={<CreditCard className="h-5 w-5" />}
            value={subscription.data?.plan_name ?? (subscription.isLoading ? "…" : "—")}
            hint={subscription.data ? t(`platform.status_${subscription.data.status}`) : undefined} />
        )}
        {tenant.trial_ends_at && (
          <Kpi label={t("org.trialEnds")} icon={<CalendarClock className="h-5 w-5" />}
            value={formatDate(tenant.trial_ends_at, locale, tz)} />
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title={t("org.profile")} className="lg:col-span-1">
          <dl className="space-y-3 text-sm">
            {[
              [t("org.legalName"), tenant.legal_name ?? "—"],
              [t("org.defaultLanguage"), tenant.default_locale === "bn" ? t("common.bangla") : t("common.english")],
              [t("org.timezone"), tenant.timezone],
              [t("org.currency"), tenant.currency],
              [t("org.accessMode"), ctx?.access_mode ? t(`org.mode_${ctx.access_mode}`) : "—"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-slate-500">{k}</dt><dd className="text-right font-medium text-slate-800">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-4">
            {enabled.map((m) => <Badge key={m.key} tone="brand">{m.name[locale] ?? m.name.en}</Badge>)}
          </div>
        </Card>

        {can("audit.read") && (
          <Card title={t("org.recentActivity")} className="lg:col-span-2"
            actions={<Link to="/app/audit" className="text-sm text-slate-600 hover:underline">{t("org.viewAll")}</Link>}>
            <QueryState isLoading={audit.isLoading} error={audit.error} onRetry={() => void audit.refetch()} rows={3}>
              {audit.data?.rows.length ? (
                <ul className="divide-y divide-slate-100">
                  {audit.data.rows.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                      <span className="font-mono text-xs text-slate-700">{a.action}</span>
                      <span className="text-xs text-slate-500">{formatDateTime(a.occurred_at, locale, tz)}</span>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState title={t("states.emptyTitle")} />}
            </QueryState>
          </Card>
        )}
      </div>
    </div>
  );
}
