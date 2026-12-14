import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Plus, Search } from "lucide-react";
import { TENANT_STATUSES, type PlatformTenantRow } from "@memberhub/contracts";
import { useSession } from "@/core/session";
import { QueryState } from "@/core/feedback";
import { currentLocale } from "@/i18n";
import { formatDate, formatNumber } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select } from "@/ui/primitives";
import { DataTable, Pagination, type Column } from "@/ui/DataTable";
import { useTenantList } from "./api";
import { statusTone } from "./status";

const PAGE_SIZE = 20;

export function TenantsPage() {
  const { t } = useTranslation();
  const locale = currentLocale();
  const { canPlatform } = useSession();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const list = useTenantList({ search, status, page, pageSize: PAGE_SIZE });
  const total = Number(list.data?.[0]?.total_count ?? 0);

  const columns: Column<PlatformTenantRow>[] = [
    { key: "name", header: t("common.name"), cell: (r) => (
      <Link to={`/platform/tenants/${r.id}`} className="font-medium text-slate-900 hover:underline">{r.name}</Link>
    ) },
    { key: "address", header: t("platform.address"), hideOnMobile: true, cell: (r) => <code className="text-xs">{r.primary_hostname ?? r.slug}</code> },
    { key: "status", header: t("common.status"), cell: (r) => <Badge tone={statusTone(r.status)}>{t(`platform.status_${r.status}`)}</Badge> },
    { key: "plan", header: t("platform.plan"), hideOnMobile: true, cell: (r) => r.plan_name ?? "—" },
    { key: "users", header: t("platform.users"), cell: (r) => formatNumber(Number(r.active_users), locale) },
    { key: "created", header: t("common.created"), hideOnMobile: true, cell: (r) => formatDate(r.created_at, locale) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t("platform.tenantsTitle")}
        actions={canPlatform("platform.tenant.create") && (
          <Link to="/platform/tenants/new"><Button icon={<Plus className="h-4 w-4" aria-hidden />}>{t("nav.newTenant")}</Button></Link>
        )} />
      <Card padded={false}>
        <div className="flex flex-wrap gap-3 border-b border-slate-100 p-4">
          <div className="relative min-w-[14rem] flex-1">
            <label htmlFor="tenant-search" className="sr-only">{t("common.search")}</label>
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
            <Input id="tenant-search" className="pl-9" placeholder={t("common.search")} value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          </div>
          <div>
            <label htmlFor="tenant-status" className="sr-only">{t("common.status")}</label>
            <Select id="tenant-status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">{t("common.all")}</option>
              {TENANT_STATUSES.map((s) => <option key={s} value={s}>{t(`platform.status_${s}`)}</option>)}
            </Select>
          </div>
        </div>
        <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
          <DataTable caption={t("platform.tenantsTitle")} columns={columns} rows={list.data ?? []} rowKey={(r) => r.id}
            empty={<EmptyState title={t("states.emptyTitle")} />} />
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} labels={{
            previous: t("common.previous"), next: t("common.next"),
            showing: t("common.showing", { from: (page - 1) * PAGE_SIZE + 1, to: Math.min(page * PAGE_SIZE, total), total }),
          }} />
        </QueryState>
      </Card>
    </div>
  );
}
