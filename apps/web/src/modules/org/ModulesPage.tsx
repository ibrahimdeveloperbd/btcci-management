import { useTranslation } from "react-i18next";
import { useSession } from "@/core/session";
import { QueryState, useActionError } from "@/core/feedback";
import { currentLocale } from "@/i18n";
import { formatNumber } from "@/lib/format";
import { Badge, Button, Card, PageHeader } from "@/ui/primitives";
import { useToast } from "@/ui/Toast";
import { useEntitlements, useModuleCatalog, useSetModule } from "./api";
import { localized } from "./shared";

export function ModulesPage() {
  const { t } = useTranslation();
  const locale = currentLocale();
  const { hasModule, can, writable, refetch } = useSession();
  const { notify } = useToast();
  const onError = useActionError();
  const modules = useModuleCatalog();
  const entitlements = useEntitlements();
  const setModule = useSetModule();
  const entitled = (key: string) => entitlements.data?.find((e) => e.feature_key === `module.${key}`)?.enabled ?? false;
  const canManage = can("settings.modules.manage") && writable;

  const toggle = async (key: string, enabled: boolean) => {
    try {
      await setModule.mutateAsync({ module: key, enabled });
      await refetch(); // module list lives in the session context
      notify(t("modules.updated"));
    } catch (e) { onError(e); }
  };

  const limits = (entitlements.data ?? []).filter((e) => e.kind === "limit");

  return (
    <div className="space-y-6">
      <PageHeader title={t("modules.title")} subtitle={t("modules.subtitle")} />
      <QueryState isLoading={modules.isLoading || entitlements.isLoading} error={modules.error ?? entitlements.error}
        onRetry={() => { void modules.refetch(); void entitlements.refetch(); }}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {modules.data?.map((m) => {
            const on = hasModule(m.key);
            const inPlan = m.is_core || entitled(m.key);
            return (
              <Card key={m.key}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-900">{localized(m.name, locale)}</h3>
                    <p className="mt-1 text-sm text-slate-600">{m.description}</p>
                    {m.depends_on.length > 0 && (
                      <p className="mt-2 text-xs text-slate-500">
                        {t("modules.dependsOn", { list: m.depends_on.map((d) => localized(modules.data?.find((x) => x.key === d)?.name, locale)).join(", ") })}
                      </p>
                    )}
                  </div>
                  {m.is_core ? <Badge tone="brand">{t("modules.core")}</Badge>
                    : !inPlan ? <Badge tone="gray">{t("modules.notInPlan")}</Badge>
                    : <Badge tone={on ? "green" : "gray"}>{on ? t("modules.enabled") : t("modules.disabled")}</Badge>}
                </div>
                {!m.is_core && inPlan && canManage && (
                  <div className="mt-4 flex justify-end">
                    <Button size="sm" variant={on ? "secondary" : "primary"}
                      loading={setModule.isPending && setModule.variables?.module === m.key}
                      onClick={() => void toggle(m.key, !on)}>
                      {on ? t("modules.disable") : t("modules.enable")}
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
        {limits.length > 0 && (
          <Card title={t("modules.limits")}>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {limits.map((l) => (
                <div key={l.feature_key} className="rounded-md bg-slate-50 p-3">
                  <dt className="text-xs text-slate-500"><code>{l.feature_key}</code></dt>
                  <dd className="mt-1 text-lg font-semibold text-slate-900">
                    {l.limit_value === null ? t("modules.unlimited") : formatNumber(Number(l.limit_value), locale)}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        )}
      </QueryState>
    </div>
  );
}
