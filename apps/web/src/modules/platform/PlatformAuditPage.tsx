import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight } from "lucide-react";
import { QueryState } from "@/core/feedback";
import { currentLocale } from "@/i18n";
import { formatDateTime } from "@/lib/format";
import { Card, EmptyState, Input, PageHeader } from "@/ui/primitives";
import { Pagination } from "@/ui/DataTable";
import { JsonDiff } from "@/ui/JsonDiff";
import { usePlatformAudit } from "./api";

const PAGE_SIZE = 25;

export function PlatformAuditPage() {
  const { t } = useTranslation();
  const locale = currentLocale();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const audit = usePlatformAudit(page, PAGE_SIZE, action);
  const total = audit.data?.total ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title={t("platform.auditTitle")} subtitle={t("audit.subtitle")} />
      <Card padded={false}>
        <div className="border-b border-slate-100 p-4">
          <label htmlFor="paudit-action" className="sr-only">{t("audit.filterAction")}</label>
          <Input id="paudit-action" className="max-w-xs" placeholder={t("audit.filterAction")} value={action}
            onChange={(e) => { setAction(e.target.value); setPage(1); }} />
        </div>
        <QueryState isLoading={audit.isLoading} error={audit.error} onRetry={() => void audit.refetch()}>
          {audit.data?.rows.length ? (
            <table className="w-full text-left text-sm">
              <caption className="sr-only">{t("platform.auditTitle")}</caption>
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="w-8 px-2 py-2.5"><span className="sr-only">{t("common.details")}</span></th>
                  <th scope="col" className="px-3 py-2.5 font-medium">{t("audit.when")}</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">{t("audit.action")}</th>
                  <th scope="col" className="hidden px-3 py-2.5 font-medium md:table-cell">{t("audit.entity")}</th>
                  <th scope="col" className="hidden px-3 py-2.5 font-medium md:table-cell">{t("audit.who")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {audit.data.rows.map((a) => (
                  <Fragment key={a.id}>
                    <tr>
                      <td className="px-2 py-2.5">
                        {(a.before || a.after) && (
                          <button type="button" aria-expanded={open === a.id} aria-label={t("common.details")}
                            onClick={() => setOpen(open === a.id ? null : a.id)} className="rounded p-0.5 text-slate-500 hover:bg-slate-100">
                            {open === a.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{formatDateTime(a.occurred_at, locale)}</td>
                      <td className="px-3 py-2.5"><code className="text-xs">{a.action}</code></td>
                      <td className="hidden px-3 py-2.5 text-xs text-slate-500 md:table-cell">{a.entity_type} {a.entity_id?.slice(0, 8)}</td>
                      <td className="hidden px-3 py-2.5 text-xs text-slate-500 md:table-cell">{a.actor_user_id ? `${a.actor_user_id.slice(0, 8)}…` : t("audit.system")}</td>
                    </tr>
                    {open === a.id && (
                      <tr><td /><td colSpan={4} className="bg-slate-50 px-3 py-3">
                        <JsonDiff before={a.before} after={a.after} labels={{ before: t("audit.before"), after: t("audit.after") }} />
                      </td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          ) : <EmptyState title={t("states.emptyTitle")} />}
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} labels={{
            previous: t("common.previous"), next: t("common.next"),
            showing: t("common.showing", { from: (page - 1) * PAGE_SIZE + 1, to: Math.min(page * PAGE_SIZE, total), total }),
          }} />
        </QueryState>
      </Card>
    </div>
  );
}
