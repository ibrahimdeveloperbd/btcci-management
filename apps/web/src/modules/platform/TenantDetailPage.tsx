import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { TENANT_TRANSITIONS, type TenantStatus } from "@memberhub/contracts";
import { useSession, useSwitchTenant } from "@/core/session";
import { QueryState, useActionError } from "@/core/feedback";
import { currentLocale } from "@/i18n";
import { formatDate, formatDateTime } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, Textarea } from "@/ui/primitives";
import { useToast } from "@/ui/Toast";
import { useEndSupportSession, useReissueOwner, useStartSupport, useTenantDetail, useTransitionTenant } from "./api";
import { statusTone } from "./status";

function LifecycleForm(props: { tenantId: string; status: TenantStatus }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const onError = useActionError();
  const transition = useTransitionTenant();
  const options = TENANT_TRANSITIONS[props.status];
  const [to, setTo] = useState<TenantStatus | "">("");
  const [reason, setReason] = useState("");
  if (options.length === 0) return <p className="text-sm text-slate-500">{t("common.none")}</p>;
  const submit = () => transition.mutate({ tenantId: props.tenantId, to: to as TenantStatus, reason }, {
    onSuccess: () => { notify(t("common.saved")); setTo(""); setReason(""); }, onError,
  });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Field id="lc-to" label={t("platform.to")}>
        <Select id="lc-to" value={to} onChange={(e) => setTo(e.target.value as TenantStatus)}>
          <option value="">—</option>
          {options.map((s) => <option key={s} value={s}>{t(`platform.status_${s}`)}</option>)}
        </Select>
      </Field>
      <Field id="lc-reason" label={t("common.reason")} required>
        <Textarea id="lc-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant={to === "suspended" || to === "cancelled" ? "danger" : "primary"}
          disabled={!to || reason.trim().length < 3} loading={transition.isPending}>{t("platform.changeStatus")}</Button>
      </div>
    </form>
  );
}

function SupportForm(props: { tenantId: string }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const onError = useActionError();
  const { canPlatform } = useSession();
  const start = useStartSupport();
  const [level, setLevel] = useState<"read" | "write">("read");
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState(60);
  if (!canPlatform("platform.support.session.read")) return null;
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      start.mutate({ tenantId: props.tenantId, level, reason, minutes }, {
        onSuccess: () => { notify(t("platform.supportStarted")); setReason(""); }, onError,
      });
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="sp-level" label={t("support.level")}>
          <Select id="sp-level" value={level} onChange={(e) => setLevel(e.target.value as "read" | "write")}>
            <option value="read">{t("support.level_read")}</option>
            {canPlatform("platform.support.session.write") && <option value="write">{t("support.level_write")}</option>}
          </Select>
        </Field>
        <Field id="sp-min" label={t("platform.minutes")}>
          <Input id="sp-min" type="number" min={5} max={240} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
        </Field>
      </div>
      <Field id="sp-reason" label={t("common.reason")} required>
        <Textarea id="sp-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={reason.trim().length < 10 || minutes < 5 || minutes > 240} loading={start.isPending}>
          {t("platform.startSupport")}
        </Button>
      </div>
    </form>
  );
}

export function TenantDetailPage() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const locale = currentLocale();
  const navigate = useNavigate();
  const { notify } = useToast();
  const onError = useActionError();
  const { ctx, canPlatform } = useSession();
  const detail = useTenantDetail(id);
  const switchTenant = useSwitchTenant();
  const endSupport = useEndSupportSession();
  const reissue = useReissueOwner();
  const [ownerEmail, setOwnerEmail] = useState("");
  const d = detail.data;

  const enter = async () => {
    try { await switchTenant(id); navigate("/app"); } catch (e) { onError(e); }
  };

  return (
    <QueryState isLoading={detail.isLoading} error={detail.error} onRetry={() => void detail.refetch()}>
      {d && (
        <div className="space-y-6">
          <PageHeader title={d.tenant.name} subtitle={d.tenant.legal_name ?? d.tenant.slug}
            actions={<Badge tone={statusTone(d.tenant.status)}>{t(`platform.status_${d.tenant.status}`)}</Badge>} />
          <div className="grid gap-6 lg:grid-cols-3">
            <Card title={t("org.profile")}>
              <dl className="space-y-2 text-sm">
                {[
                  [t("platform.slug"), d.tenant.slug], [t("org.defaultLanguage"), d.tenant.default_locale], [t("org.timezone"), d.tenant.timezone],
                  [t("org.currency"), d.tenant.currency], [t("platform.region"), d.tenant.region], [t("platform.deployment"), d.tenant.deployment],
                  [t("platform.template"), d.tenant.template_key ?? "—"], [t("common.created"), formatDate(d.tenant.created_at, locale)],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="text-right text-slate-800">{v}</dd></div>
                ))}
              </dl>
            </Card>
            <Card title={t("platform.subscription")}>
              {d.subscription ? (
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between"><dt className="text-slate-500">{t("platform.plan")}</dt>
                    <dd>{d.subscription.plan_versions?.subscription_plans?.name} v{d.subscription.plan_versions?.version}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">{t("common.status")}</dt>
                    <dd><Badge tone={statusTone(d.subscription.status)}>{t(`platform.status_${d.subscription.status}`)}</Badge></dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">{t("platform.period")}</dt>
                    <dd>{formatDate(d.subscription.current_period_start, locale)} – {formatDate(d.subscription.current_period_end, locale)}</dd></div>
                  {d.subscription.trial_end && <div className="flex justify-between"><dt className="text-slate-500">{t("org.trialEnds")}</dt>
                    <dd>{formatDate(d.subscription.trial_end, locale)}</dd></div>}
                </dl>
              ) : <EmptyState title={t("common.none")} />}
            </Card>
            <Card title={t("platform.domains")}>
              <ul className="space-y-2 text-sm">
                {d.domains.map((dm) => (
                  <li key={dm.id} className="flex items-center justify-between gap-2">
                    <code className="text-xs">{dm.hostname}</code>
                    <span className="flex gap-1">
                      {dm.is_primary && <Badge tone="brand">{t("platform.primary")}</Badge>}
                      <Badge tone={dm.verified_at ? "green" : "amber"}>{dm.verified_at ? t("platform.verified") : t("platform.pending")}</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {canPlatform("platform.tenant.lifecycle") && (
              <Card title={t("platform.lifecycle")}><LifecycleForm tenantId={id} status={d.tenant.status} /></Card>
            )}
            <Card title={t("platform.history")} padded={false}>
              <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                {d.lifecycle.map((e) => (
                  <li key={e.id} className="px-5 py-2.5 text-sm">
                    <p className="text-slate-800">{e.from_status ? t(`platform.status_${e.from_status}`) : "—"} → {t(`platform.status_${e.to_status}`)}</p>
                    <p className="text-xs text-slate-500">{e.reason} · {formatDateTime(e.occurred_at, locale)}</p>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <Card title={t("platform.supportSessions")}>
            <div className="grid gap-6 lg:grid-cols-2">
              <SupportForm tenantId={id} />
              <ul className="divide-y divide-slate-100 text-sm">
                {d.support.length === 0 && <li className="py-2 text-slate-500">{t("support.none")}</li>}
                {d.support.map((s) => {
                  const live = !s.ended_at && new Date(s.expires_at) > new Date();
                  const mine = s.platform_user_id === ctx?.user_id;
                  const usable = live && (s.access_level === "read" || s.approved_at);
                  return (
                    <li key={s.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                      <div>
                        <p className="text-slate-800">{s.reason}</p>
                        <p className="text-xs text-slate-500">
                          {t(`support.level_${s.access_level}`)} · {formatDateTime(s.starts_at, locale)} – {formatDateTime(s.expires_at, locale)}
                          {s.access_level === "write" && !s.approved_at && live && ` · ${t("support.awaiting")}`}
                        </p>
                      </div>
                      {mine && live && (
                        <div className="flex gap-1">
                          {usable && <Button size="sm" onClick={() => void enter()}>{t("platform.enterTenant")}</Button>}
                          <Button size="sm" variant="secondary" loading={endSupport.isPending && endSupport.variables === s.id}
                            onClick={() => endSupport.mutate(s.id, { onSuccess: () => notify(t("support.endedToast")), onError })}>
                            {t("platform.endSupport")}
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </Card>

          {canPlatform("platform.tenant.create") && (
            <Card title={t("platform.reissueOwner")}>
              <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => {
                e.preventDefault();
                reissue.mutate({ tenant_id: id, owner_email: ownerEmail.trim().toLowerCase() }, {
                  onSuccess: (r) => {
                    notify(t("platform.reissued"));
                    if (!r.delivery.email_sent) notify(t("platform.ownerNotEmailed", { reason: r.delivery.message ?? r.delivery.reason }), "error");
                    setOwnerEmail("");
                  },
                  onError,
                });
              }}>
                <div className="min-w-[16rem] flex-1">
                  <Field id="reissue-email" label={t("platform.ownerEmail")}>
                    <Input id="reissue-email" type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
                  </Field>
                </div>
                <Button type="submit" variant="secondary" disabled={!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail.trim())}
                  loading={reissue.isPending}>{t("platform.reissueOwner")}</Button>
              </form>
            </Card>
          )}
        </div>
      )}
    </QueryState>
  );
}
