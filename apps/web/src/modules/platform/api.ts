// Platform (control plane) data hooks. Each RPC checks the platform
// permission and MFA on the server; RLS limits table reads to platform admins.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuditEntry, DeliveryResult, PlatformTenantRow, TenantStatus } from "@memberhub/contracts";
import { callFunction, supabase } from "@/lib/supabase";
import { unwrap } from "@/lib/errors";

const platform = () => supabase.schema("platform");

export interface PlatformOverview {
  tenants_by_status: Partial<Record<TenantStatus, number>>;
  trials_ending_14d: number;
  active_support_sessions: number;
  recent_lifecycle: { occurred_at: string; tenant_id: string; tenant_name: string; from_status: TenantStatus | null; to_status: TenantStatus; reason: string }[];
}

export function usePlatformOverview() {
  return useQuery({
    queryKey: ["platform", "overview"],
    queryFn: async () => unwrap(await platform().rpc("overview")) as PlatformOverview,
  });
}

export function useTenantList(p: { search: string; status: string; page: number; pageSize: number }) {
  return useQuery({
    queryKey: ["platform", "tenants", p],
    placeholderData: (prev) => prev,
    queryFn: async () => unwrap(await platform().rpc("list_tenants", {
      p_search: p.search.trim() || null, p_status: p.status || null,
      p_limit: p.pageSize, p_offset: (p.page - 1) * p.pageSize,
    })) as PlatformTenantRow[],
  });
}

export interface TenantDetail {
  tenant: { id: string; slug: string; name: string; legal_name: string | null; status: TenantStatus; region: string;
    deployment: string; default_locale: string; timezone: string; currency: string; trial_ends_at: string | null; created_at: string; template_key: string | null };
  domains: { id: string; hostname: string; kind: string; is_primary: boolean; verified_at: string | null; ssl_status: string }[];
  subscription: { status: string; current_period_start: string; current_period_end: string; trial_end: string | null;
    plan_versions: { version: number; price: number; currency: string; billing_interval: string;
      subscription_plans: { name: string; key: string } | null } | null } | null;
  lifecycle: { id: number; occurred_at: string; from_status: TenantStatus | null; to_status: TenantStatus; reason: string }[];
  support: { id: string; platform_user_id: string; access_level: "read" | "write"; reason: string; starts_at: string;
    expires_at: string; approved_at: string | null; ended_at: string | null }[];
}

export function useTenantDetail(id: string) {
  return useQuery({
    queryKey: ["platform", "tenant", id],
    queryFn: async (): Promise<TenantDetail> => {
      const [tenant, domains, subscription, lifecycle, support] = await Promise.all([
        platform().from("tenants").select("id, slug, name, legal_name, status, region, deployment, default_locale, timezone, currency, trial_ends_at, created_at, template_key").eq("id", id).single(),
        platform().from("tenant_domains").select("id, hostname, kind, is_primary, verified_at, ssl_status").eq("tenant_id", id).order("is_primary", { ascending: false }),
        platform().from("subscriptions").select("status, current_period_start, current_period_end, trial_end, plan_versions(version, price, currency, billing_interval, subscription_plans(name, key))")
          .eq("tenant_id", id).neq("status", "cancelled").maybeSingle(),
        platform().from("tenant_lifecycle_events").select("id, occurred_at, from_status, to_status, reason").eq("tenant_id", id).order("occurred_at", { ascending: false }).limit(50),
        platform().from("support_sessions").select("id, platform_user_id, access_level, reason, starts_at, expires_at, approved_at, ended_at").eq("tenant_id", id).order("requested_at", { ascending: false }).limit(20),
      ]);
      return {
        tenant: unwrap(tenant) as TenantDetail["tenant"],
        domains: unwrap(domains) as TenantDetail["domains"],
        subscription: unwrap(subscription) as unknown as TenantDetail["subscription"],
        lifecycle: unwrap(lifecycle) as TenantDetail["lifecycle"],
        support: unwrap(support) as TenantDetail["support"],
      };
    },
  });
}

export function usePlans() {
  return useQuery({
    queryKey: ["platform", "plans"],
    queryFn: async () => unwrap(await platform().from("subscription_plans").select("key, name, status").eq("status", "active").order("name")) as
      { key: string; name: string; status: string }[],
  });
}

export function useTemplates() {
  return useQuery({
    queryKey: ["platform", "templates"],
    queryFn: async () => unwrap(await platform().from("tenant_templates").select("key, version, name, description").eq("is_active", true).order("name")) as
      { key: string; version: number; name: string; description: string | null }[],
  });
}

export function useBaseDomain() {
  return useQuery({
    queryKey: ["platform", "base-domain"],
    staleTime: Infinity,
    queryFn: async () => {
      const row = unwrap(await platform().from("settings").select("value").eq("key", "base_domain").maybeSingle()) as { value: string } | null;
      return row?.value ?? "";
    },
  });
}

export function usePlatformAudit(page: number, pageSize: number, action: string) {
  return useQuery({
    queryKey: ["platform", "audit", page, pageSize, action],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      let q = platform().from("audit_log_entries").select("*", { count: "exact" }).order("id", { ascending: false })
        .range((page - 1) * pageSize, page * pageSize - 1);
      if (action.trim()) q = q.ilike("action", `${action.trim().replace(/[%_]/g, "")}%`);
      const res = await q;
      if (res.error) throw res.error;
      return { rows: (res.data ?? []) as AuditEntry[], total: res.count ?? 0 };
    },
  });
}

function usePlatformMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ["platform"] }) });
}

export interface ProvisionInput {
  slug: string; name: string; legal_name?: string; owner_email: string; plan_key: string; template_key: string;
  initial_status: "trial" | "active"; default_locale: "en" | "bn"; timezone: string; currency: string; idempotency_key: string;
}

export const useProvisionTenant = () => usePlatformMutation((v: ProvisionInput) =>
  callFunction<{ tenant_id: string; slug: string; hostname: string | null; replayed: boolean; owner_invitation: DeliveryResult }>("provision-tenant", v));

export const useTransitionTenant = () => usePlatformMutation(async (v: { tenantId: string; to: TenantStatus; reason: string }) =>
  unwrap(await platform().rpc("transition_tenant", { p_tenant: v.tenantId, p_to: v.to, p_reason: v.reason })));

export const useStartSupport = () => usePlatformMutation(async (v: { tenantId: string; level: "read" | "write"; reason: string; minutes: number }) =>
  unwrap(await platform().rpc("start_support_session", { p_tenant: v.tenantId, p_access_level: v.level, p_reason: v.reason, p_minutes: v.minutes })) as string);

export const useEndSupportSession = () => usePlatformMutation(async (id: string) =>
  unwrap(await platform().rpc("end_support_session", { p_session: id })));

export const useReissueOwner = () => usePlatformMutation((v: { tenant_id: string; owner_email: string }) =>
  callFunction<{ invitation_id: string; delivery: DeliveryResult }>("reissue-owner-invitation", v));
