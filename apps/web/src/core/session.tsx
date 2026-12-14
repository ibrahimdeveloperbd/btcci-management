import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SessionContext } from "@memberhub/contracts";
import { supabase } from "@/lib/supabase";
import { unwrap } from "@/lib/errors";
import { useAuth } from "./auth";

/**
 * Session context from the server (public.my_context). The server decides the
 * active tenant, permissions and modules; the UI only reflects them.
 */
interface SessionValue {
  ctx: SessionContext | undefined;
  loading: boolean;
  error: unknown;
  refetch: () => Promise<unknown>;
  tenantId: string | null;
  can: (permission: string) => boolean;
  canAny: (...permissions: string[]) => boolean;
  canPlatform: (permission: string) => boolean;
  hasModule: (module: string) => boolean;
  writable: boolean;
}

const SessionCtx = createContext<SessionValue | null>(null);

/** Every tenant-scoped query key starts with this, so switching tenants never mixes caches. */
export const tenantKey = (tenantId: string | null, ...rest: unknown[]) => ["tenant", tenantId, ...rest] as const;

export function SessionProvider(props: { children: ReactNode }) {
  const { session, claims } = useAuth();
  const userId = session?.user.id ?? null;
  const query = useQuery({
    queryKey: ["session-context", userId, claims.active_tenant_id ?? null, claims.perm_version ?? 0, claims.aal ?? null],
    enabled: Boolean(userId),
    queryFn: async () => unwrap(await supabase.rpc("my_context")) as SessionContext,
    staleTime: 60_000,
  });

  const value = useMemo<SessionValue>(() => {
    const ctx = query.data;
    const perms = new Set(ctx?.permissions ?? []);
    const platform = new Set(ctx?.platform_permissions ?? []);
    const modules = new Set(ctx?.modules ?? []);
    const supportWrite = ctx?.support?.access === "write";
    return {
      ctx,
      loading: query.isLoading,
      error: query.error,
      refetch: query.refetch,
      tenantId: ctx?.tenant?.id ?? null,
      // Support write sessions may act without holding the permission (server enforces the same rule).
      can: (p) => perms.has(p) || supportWrite,
      canAny: (...ps) => supportWrite || ps.some((p) => perms.has(p)),
      canPlatform: (p) => platform.has(p),
      hasModule: (m) => m === "core" || modules.has(m),
      writable: ctx?.access_mode === "full",
    };
  }, [query.data, query.isLoading, query.error, query.refetch]);

  return <SessionCtx.Provider value={value}>{props.children}</SessionCtx.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionCtx);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}

/** Switches the active organization: server-side change, new token, fresh caches. */
export function useSwitchTenant() {
  const queryClient = useQueryClient();
  return async (tenantId: string) => {
    unwrap(await supabase.rpc("switch_active_tenant", { p_tenant: tenantId }));
    const { error } = await supabase.auth.refreshSession();
    if (error) throw error;
    queryClient.clear();
  };
}
