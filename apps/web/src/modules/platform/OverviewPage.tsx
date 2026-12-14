import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Building2, Hourglass, LifeBuoy } from "lucide-react";
import { TENANT_STATUSES } from "@memberhub/contracts";
import { QueryState } from "@/core/feedback";
import { currentLocale } from "@/i18n";
import { formatDateTime, formatNumber } from "@/lib/format";
import { Card, EmptyState, Kpi, PageHeader } from "@/ui/primitives";
import { usePlatformOverview } from "./api";

export function PlatformOverviewPage() {
  const { t } = useTranslation();
  const locale = currentLocale();
  const overview = usePlatformOverview();
  const byStatus = overview.data?.tenants_by_status ?? {};
  const total = Object.values(byStatus).reduce((a, b) => a + (b ?? 0), 0);
  const chart = TENANT_STATUSES.filter((s) => (byStatus[s] ?? 0) > 0)
    .map((s) => ({ status: t(`platform.status_${s}`), count: byStatus[s] ?? 0 }));

  return (
    <div className="space-y-6">
      <PageHeader title={t("platform.overviewTitle")} />
      <QueryState isLoading={overview.isLoading} error={overview.error} onRetry={() => void overview.refetch()}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Kpi label={t("platform.totalTenants")} value={formatNumber(total, locale)} icon={<Building2 className="h-5 w-5" />} />
          <Kpi label={t("platform.trialsEnding")} value={formatNumber(overview.data?.trials_ending_14d ?? 0, locale)} icon={<Hourglass className="h-5 w-5" />} />
          <Kpi label={t("platform.activeSupport")} value={formatNumber(overview.data?.active_support_sessions ?? 0, locale)} icon={<LifeBuoy className="h-5 w-5" />} />
        </div>
        <div className="grid gap-6 lg:grid-cols-5">
          <Card title={t("platform.byStatus")} className="lg:col-span-2">
            {chart.length ? (
              <div className="h-64" role="img" aria-label={chart.map((c) => `${c.status}: ${c.count}`).join(", ")}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} layout="vertical" margin={{ left: 8, right: 16 }}>
                    <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                    <YAxis type="category" dataKey="status" width={90} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="rgb(var(--brand-accent))" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <EmptyState title={t("states.emptyTitle")} />}
          </Card>
          <Card title={t("platform.recentLifecycle")} className="lg:col-span-3" padded={false}>
            {overview.data?.recent_lifecycle.length ? (
              <ul className="divide-y divide-slate-100">
                {overview.data.recent_lifecycle.map((e) => (
                  <li key={`${e.tenant_id}-${e.occurred_at}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                    <div>
                      <Link to={`/platform/tenants/${e.tenant_id}`} className="font-medium text-slate-900 hover:underline">{e.tenant_name}</Link>
                      <p className="text-xs text-slate-500">
                        {e.from_status ? t(`platform.status_${e.from_status}`) : "—"} → {t(`platform.status_${e.to_status}`)} · {e.reason}
                      </p>
                    </div>
                    <span className="text-xs text-slate-500">{formatDateTime(e.occurred_at, locale)}</span>
                  </li>
                ))}
              </ul>
            ) : <EmptyState title={t("states.emptyTitle")} />}
          </Card>
        </div>
      </QueryState>
    </div>
  );
}
