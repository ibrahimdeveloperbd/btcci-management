import { Fragment, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Check, Lock } from "lucide-react";
import { QueryState } from "@/core/feedback";
import { currentLocale } from "@/i18n";
import { Badge, Card, PageHeader } from "@/ui/primitives";
import { useModuleCatalog, usePermissionCatalog, useRolePermissions, useRoles, type PermissionRow } from "./api";
import { localized } from "./shared";

/** Read-only role × permission matrix. Editing roles ships with Phase 2. */
export function RolesPage() {
  const { t } = useTranslation();
  const locale = currentLocale();
  const roles = useRoles();
  const grants = useRolePermissions();
  const permissions = usePermissionCatalog();
  const modules = useModuleCatalog();

  const granted = useMemo(() => new Set((grants.data ?? []).map((g) => `${g.role_id}:${g.permission_key}`)), [grants.data]);
  const byModule = useMemo(() => {
    const groups = new Map<string, PermissionRow[]>();
    for (const p of permissions.data ?? []) groups.set(p.module_key, [...(groups.get(p.module_key) ?? []), p]);
    return [...groups.entries()];
  }, [permissions.data]);
  const moduleName = (k: string) => localized(modules.data?.find((m) => m.key === k)?.name, locale) || k;

  const loading = roles.isLoading || grants.isLoading || permissions.isLoading;
  const error = roles.error ?? grants.error ?? permissions.error;

  return (
    <div className="space-y-6">
      <PageHeader title={t("roles.title")} subtitle={t("roles.subtitle")} />
      <Card padded={false}>
        <QueryState isLoading={loading} error={error} onRetry={() => { void roles.refetch(); void grants.refetch(); }}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-left text-sm">
              <caption className="sr-only">{t("roles.title")}</caption>
              <thead className="sticky top-0 bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th scope="col" className="w-80 px-4 py-3 font-medium">{t("roles.permission")}</th>
                  {roles.data?.map((r) => (
                    <th key={r.id} scope="col" className="px-2 py-3 text-center font-medium">
                      <span className="inline-flex items-center gap-1">
                        {r.is_protected && <Lock className="h-3 w-3" aria-label={t("roles.protected")} />}
                        {localized(r.name, locale)}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {byModule.map(([moduleKey, perms]) => (
                  <Fragment key={moduleKey}>
                    <tr className="bg-slate-100/70">
                      <th scope="rowgroup" colSpan={(roles.data?.length ?? 0) + 1}
                        className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600">{moduleName(moduleKey)}</th>
                    </tr>
                    {perms?.map((p) => (
                      <tr key={p.key} className="border-t border-slate-100">
                        <th scope="row" className="px-4 py-2 font-normal">
                          <span className="block text-slate-800">{p.description}</span>
                          <span className="flex items-center gap-1.5">
                            <code className="text-xs text-slate-500">{p.key}</code>
                            {p.risk_level === "high" && <Badge tone="amber">{t("roles.risk_high")}</Badge>}
                            {p.requires_mfa && <Badge tone="blue">{t("roles.mfa")}</Badge>}
                          </span>
                        </th>
                        {roles.data?.map((r) => (
                          <td key={r.id} className="px-2 py-2 text-center">
                            {granted.has(`${r.id}:${p.key}`)
                              ? <Check className="mx-auto h-4 w-4 text-emerald-600" aria-label={t("common.yes")} />
                              : <span className="text-slate-300" aria-label={t("common.no")}>–</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </QueryState>
      </Card>
    </div>
  );
}
