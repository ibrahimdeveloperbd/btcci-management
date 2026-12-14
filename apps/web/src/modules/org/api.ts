// Data hooks for the organization admin pages. Every query key is scoped by
// the active tenant id; every write goes through an RPC or Edge Function that
// re-checks permission on the server.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuditEntry, DeliveryResult, DirectoryEntry, MembershipStatus } from "@memberhub/contracts";
import { callFunction, supabase } from "@/lib/supabase";
import { unwrap } from "@/lib/errors";
import { tenantKey, useSession } from "@/core/session";

export interface RoleRow { id: string; key: string; name: Record<string, string>; description: string | null; is_protected: boolean }
export interface RolePermissionRow { role_id: string; permission_key: string }
export interface PermissionRow { key: string; module_key: string; description: string; risk_level: string; requires_mfa: boolean }
export interface InvitationRow { id: string; email: string; role_keys: string[]; expires_at: string; created_at: string }
export interface ModuleRow { key: string; name: Record<string, string>; description: string | null; is_core: boolean; depends_on: string[]; sort_order: number }
export interface EntitlementRow { feature_key: string; kind: string; enabled: boolean; limit_value: number | null }
export interface SupportSessionRow {
  id: string; platform_user_id: string; access_level: "read" | "write"; reason: string;
  starts_at: string; expires_at: string; approved_at: string | null; ended_at: string | null;
}
export interface SubscriptionSummary {
  plan_name: string; status: string; billing_interval: string;
  current_period_start: string; current_period_end: string; trial_end: string | null;
}

export function useDirectory() {
  const { tenantId, can } = useSession();
  return useQuery({
    queryKey: tenantKey(tenantId, "directory"),
    enabled: Boolean(tenantId) && can("access.users.read"),
    queryFn: async () => unwrap(await supabase.from("tenant_member_directory")
      .select("*").eq("tenant_id", tenantId!).order("full_name", { nullsFirst: false })) as DirectoryEntry[],
  });
}

export function useRoles() {
  const { tenantId, canAny } = useSession();
  return useQuery({
    queryKey: tenantKey(tenantId, "roles"),
    enabled: Boolean(tenantId) && canAny("access.roles.read", "access.users.read"),
    queryFn: async () => unwrap(await supabase.from("roles")
      .select("id, key, name, description, is_protected").eq("tenant_id", tenantId!).order("key")) as RoleRow[],
  });
}

export function useRolePermissions() {
  const { tenantId, can } = useSession();
  return useQuery({
    queryKey: tenantKey(tenantId, "role-permissions"),
    enabled: Boolean(tenantId) && can("access.roles.read"),
    queryFn: async () => unwrap(await supabase.from("role_permissions")
      .select("role_id, permission_key").eq("tenant_id", tenantId!)) as RolePermissionRow[],
  });
}

export function usePermissionCatalog() {
  return useQuery({
    queryKey: ["catalog", "permissions"],
    staleTime: Infinity,
    queryFn: async () => unwrap(await supabase.from("permissions")
      .select("key, module_key, description, risk_level, requires_mfa").eq("is_platform", false).order("key")) as PermissionRow[],
  });
}

export function useModuleCatalog() {
  return useQuery({
    queryKey: ["catalog", "modules"],
    staleTime: Infinity,
    queryFn: async () => unwrap(await supabase.from("modules")
      .select("key, name, description, is_core, depends_on, sort_order").eq("scope", "tenant").order("sort_order")) as ModuleRow[],
  });
}

export function useEntitlements() {
  const { tenantId } = useSession();
  return useQuery({
    queryKey: tenantKey(tenantId, "entitlements"),
    enabled: Boolean(tenantId),
    queryFn: async () => unwrap(await supabase.rpc("my_entitlements")) as EntitlementRow[],
  });
}

export function useSubscription() {
  const { tenantId, can } = useSession();
  return useQuery({
    queryKey: tenantKey(tenantId, "subscription"),
    enabled: Boolean(tenantId) && can("settings.billing.read"),
    queryFn: async () => unwrap(await supabase.rpc("my_subscription")) as SubscriptionSummary | null,
  });
}

export function useInvitations() {
  const { tenantId, can } = useSession();
  return useQuery({
    queryKey: tenantKey(tenantId, "invitations"),
    enabled: Boolean(tenantId) && can("access.users.invite"),
    queryFn: async () => unwrap(await supabase.from("invitations")
      .select("id, email, role_keys, expires_at, created_at")
      .eq("tenant_id", tenantId!).is("accepted_at", null).is("revoked_at", null)
      .gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false })) as InvitationRow[],
  });
}

export function useConfig() {
  const { tenantId } = useSession();
  return useQuery({
    queryKey: tenantKey(tenantId, "config"),
    enabled: Boolean(tenantId),
    queryFn: async () => unwrap(await supabase.rpc("my_config")) as Record<string, unknown>,
  });
}

export function useAuditLog(opts: { page: number; pageSize: number; action?: string; enabled?: boolean }) {
  const { tenantId, can } = useSession();
  return useQuery({
    queryKey: tenantKey(tenantId, "audit", opts.page, opts.pageSize, opts.action ?? ""),
    enabled: Boolean(tenantId) && can("audit.read") && opts.enabled !== false,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      let q = supabase.from("audit_log_entries").select("*", { count: "exact" })
        .eq("tenant_id", tenantId!).order("id", { ascending: false })
        .range((opts.page - 1) * opts.pageSize, opts.page * opts.pageSize - 1);
      if (opts.action) q = q.ilike("action", `${opts.action.replace(/[%_]/g, "")}%`);
      const res = await q;
      if (res.error) throw res.error;
      return { rows: (res.data ?? []) as AuditEntry[], total: res.count ?? 0 };
    },
  });
}

export function useSupportSessions() {
  const { tenantId, canAny } = useSession();
  return useQuery({
    queryKey: tenantKey(tenantId, "support-sessions"),
    enabled: Boolean(tenantId) && canAny("access.support.approve", "audit.read"),
    queryFn: async () => unwrap(await supabase.schema("platform").from("support_sessions")
      .select("id, platform_user_id, access_level, reason, starts_at, expires_at, approved_at, ended_at")
      .eq("tenant_id", tenantId!).order("requested_at", { ascending: false }).limit(50)) as SupportSessionRow[],
  });
}

/** Wraps a mutation so the tenant's cached data refreshes afterwards. */
function useTenantMutation<TVars, TResult>(fn: (v: TVars) => Promise<TResult>, invalidate: string[]) {
  const queryClient = useQueryClient();
  const { tenantId } = useSession();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all(invalidate.map((k) => queryClient.invalidateQueries({ queryKey: tenantKey(tenantId, k) })));
    },
  });
}

export const useInviteUser = () => useTenantMutation(
  (v: { email: string; role_keys: string[] }) =>
    callFunction<{ invitation_id: string; delivery: DeliveryResult }>("invite-user", v),
  ["invitations", "directory"],
);

export const useRevokeInvitation = () => useTenantMutation(
  async (id: string) => unwrap(await supabase.rpc("revoke_invitation", { p_invitation_id: id })), ["invitations"],
);

export const useAssignRoles = () => useTenantMutation(
  async (v: { membershipId: string; roleKeys: string[] }) =>
    unwrap(await supabase.rpc("assign_roles", { p_membership_id: v.membershipId, p_role_keys: v.roleKeys })),
  ["directory"],
);

export const useSetMembershipStatus = () => useTenantMutation(
  async (v: { membershipId: string; status: MembershipStatus; reason: string }) =>
    unwrap(await supabase.rpc("set_membership_status", { p_membership_id: v.membershipId, p_status: v.status, p_reason: v.reason })),
  ["directory"],
);

export const useSetModule = () => useTenantMutation(
  async (v: { module: string; enabled: boolean }) =>
    unwrap(await supabase.rpc("set_tenant_module", { p_module: v.module, p_enabled: v.enabled })),
  ["entitlements"],
);

export const useSetConfig = () => useTenantMutation(
  async (v: { key: string; value: unknown }) =>
    unwrap(await supabase.rpc("set_config_value", { p_key: v.key, p_value: v.value, p_scope_type: "tenant", p_scope_key: "" })),
  ["config"],
);

export const useResetConfig = () => useTenantMutation(
  async (key: string) => unwrap(await supabase.rpc("reset_config_value", { p_key: key, p_scope_type: "tenant", p_scope_key: "" })),
  ["config"],
);

export const useUpdateTenantProfile = () => useTenantMutation(
  async (v: { name: string; legal_name: string; default_locale: string; timezone: string; currency: string }) =>
    unwrap(await supabase.rpc("update_tenant_profile", {
      p_name: v.name, p_legal_name: v.legal_name, p_default_locale: v.default_locale, p_timezone: v.timezone, p_currency: v.currency,
    })),
  [],
);

export const useApproveSupport = () => useTenantMutation(
  async (id: string) => unwrap(await supabase.rpc("approve_support_session", { p_session_id: id })), ["support-sessions"],
);

export const useEndSupport = () => useTenantMutation(
  async (id: string) => unwrap(await supabase.rpc("deny_support_session", { p_session_id: id })), ["support-sessions"],
);
