import { Fragment, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { AuditEntry } from "@memberhub/contracts";
import { useSession } from "@/core/session";
import { QueryState, useActionError } from "@/core/feedback";
import { currentLocale } from "@/i18n";
import { formatDateTime } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Input, PageHeader } from "@/ui/primitives";
import { Pagination } from "@/ui/DataTable";
import { JsonDiff } from "@/ui/JsonDiff";
import { useToast } from "@/ui/Toast";
import { useApproveSupport, useAuditLog, useDirectory, useEndSupport, useSupportSessions, type SupportSessionRow } from "./api";

function sessionState(s: SupportSessionRow): "ended" | "expired" | "awaiting" | "active" {
  if (s.ended_at) return "ended";
  if (new Date(s.expires_at) < new Date()) return "expired";
  if (s.access_level === "write" && !s.approved_at) return "awaiting";
  return "active";
}

export function SupportPage() {
  const { t } = useTranslation();
  const locale = currentLocale();
  const { ctx, can, writable } = useSession();
  const { notify } = useToast();
  const onError = useActionError();
  const sessions = useSupportSessions();
  const approve = useApproveSupport();
  const end = useEndSupport();
  const tz = ctx?.tenant?.timezone;
  const canDecide = can("access.support.approve") && writable;

  return (
    <div className="space-y-6">
      <PageHeader title={t("support.title")} subtitle={t("support.subtitle")} />
      <Card padded={false}>
        <QueryState isLoading={sessions.isLoading} error={sessions.error} onRetry={() => void sessions.refetch()}>
          {sessions.data?.length ? (
            <ul className="divide-y divide-slate-100">
              {sessions.data.map((s) => {
                const state = sessionState(s);
                return (
                  <li key={s.id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4 text-sm">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={s.access_level === "write" ? "amber" : "blue"}>{t(`support.level_${s.access_level}`)}</Badge>
                        <Badge tone={state === "active" ? "green" : state === "awaiting" ? "amber" : "gray"}>{t(`support.${state}`)}</Badge>
                      </div>
                      <p className="text-slate-800">{s.reason}</p>
                      <p className="text-xs text-slate-500">
                        {t("support.window")}: {formatDateTime(s.starts_at, locale, tz)} – {formatDateTime(s.expires_at, locale, tz)}
                      </p>
                    </div>
                    {canDecide && (state === "awaiting" || state === "active") && (
                      <div className="flex gap-2">
                        {state === "awaiting" && (
                          <Button size="sm" loading={approve.isPending && approve.variables === s.id}
                            onClick={() => approve.mutate(s.id, { onSuccess: () => notify(t("support.approvedToast")), onError })}>
                            {t("support.approve")}
                          </Button>
                        )}
                        <Button size="sm" variant="secondary" loading={end.isPending && end.variables === s.id}
                          onClick={() => end.mutate(s.id, { onSuccess: () => notify(t("support.endedToast")), onError })}>
                          {t("support.end")}
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState title={t("support.none")} />}
        </QueryState>
      </Card>
    </div>
  );
}

const PAGE_SIZE = 25;

export function AuditPage() {
  const { t } = useTranslation();
  const locale = currentLocale();
  const { ctx } = useSession();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const audit = useAuditLog({ page, pageSize: PAGE_SIZE, action: action.trim() || undefined });
  const directory = useDirectory();
  const names = useMemo(() => Object.fromEntries((directory.data ?? []).map((d) => [d.user_id, d.full_name || d.email || d.user_id])), [directory.data]);
  const who = (a: AuditEntry) => (a.actor_user_id ? names[a.actor_user_id] ?? `${a.actor_user_id.slice(0, 8)}…` : t("audit.system"));
  const total = audit.data?.total ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title={t("audit.title")} subtitle={t("audit.subtitle")} />
      <Card padded={false}>
        <div className="border-b border-slate-100 p-4">
          <label htmlFor="audit-action" className="sr-only">{t("audit.filterAction")}</label>
          <Input id="audit-action" placeholder={t("audit.filterAction")} value={action} className="max-w-xs"
            onChange={(e) => { setAction(e.target.value); setPage(1); }} />
        </div>
        <QueryState isLoading={audit.isLoading} error={audit.error} onRetry={() => void audit.refetch()}>
          {audit.data?.rows.length ? (
            <table className="w-full text-left text-sm">
              <caption className="sr-only">{t("audit.title")}</caption>
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="w-8 px-2 py-2.5"><span className="sr-only">{t("common.details")}</span></th>
                  <th scope="col" className="px-3 py-2.5 font-medium">{t("audit.when")}</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">{t("audit.who")}</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">{t("audit.action")}</th>
                  <th scope="col" className="hidden px-3 py-2.5 font-medium md:table-cell">{t("audit.entity")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {audit.data.rows.map((a) => {
                  const expandable = Boolean(a.before || a.after);
                  return (
                    <Fragment key={a.id}>
                      <tr className="align-top">
                        <td className="px-2 py-2.5">
                          {expandable && (
                            <button type="button" aria-expanded={open === a.id} aria-label={t("common.details")}
                              onClick={() => setOpen(open === a.id ? null : a.id)} className="rounded p-0.5 text-slate-500 hover:bg-slate-100">
                              {open === a.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            </button>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{formatDateTime(a.occurred_at, locale, ctx?.tenant?.timezone)}</td>
                        <td className="px-3 py-2.5 text-slate-800">
                          {who(a)} {a.support_session_id && <Badge tone="amber">{t("audit.viaSupport")}</Badge>}
                        </td>
                        <td className="px-3 py-2.5"><code className="text-xs text-slate-800">{a.action}</code></td>
                        <td className="hidden px-3 py-2.5 text-xs text-slate-500 md:table-cell">{a.entity_type}</td>
                      </tr>
                      {open === a.id && (
                        <tr><td /><td colSpan={4} className="bg-slate-50 px-3 py-3">
                          <JsonDiff before={a.before} after={a.after} labels={{ before: t("audit.before"), after: t("audit.after") }} />
                        </td></tr>
                      )}
                    </Fragment>
                  );
                })}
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
