import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/core/auth";
import { useSession } from "@/core/session";
import { AccessDenied, QueryState } from "@/core/feedback";
import { LoadingBlock } from "@/ui/primitives";

export function RequireAuth(props: { children: ReactNode }) {
  const { session, ready } = useAuth();
  const location = useLocation();
  const { t } = useTranslation();
  if (!ready) return <div className="p-8"><LoadingBlock label={t("common.loading")} /></div>;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <>{props.children}</>;
}

/** Waits for the server session context, then renders. */
export function WithSession(props: { children: ReactNode }) {
  const { loading, error, refetch } = useSession();
  return (
    <QueryState isLoading={loading} error={error} onRetry={() => void refetch()}>
      {props.children}
    </QueryState>
  );
}

export function RequireTenant(props: { children: ReactNode }) {
  const { ctx } = useSession();
  if (!ctx?.tenant) return <Navigate to="/" replace />;
  return <>{props.children}</>;
}

export function RequirePlatform(props: { children: ReactNode }) {
  const { ctx } = useSession();
  const location = useLocation();
  if (!ctx?.is_platform_user) return <Navigate to="/" replace />;
  if (ctx.platform_mfa_required) {
    return <Navigate to={`/mfa?next=${encodeURIComponent(location.pathname)}&reason=platform`} replace />;
  }
  return <>{props.children}</>;
}

/** Page-level permission gate (the server enforces the same rule). */
export function RequirePermission(props: { any: string[]; children: ReactNode; platform?: boolean }) {
  const { can, canPlatform } = useSession();
  const allowed = props.platform ? props.any.some(canPlatform) : props.any.some(can);
  return allowed ? <>{props.children}</> : <AccessDenied />;
}

/** Decides where "/" goes based on server context. */
export function HomeRedirect() {
  const { ctx } = useSession();
  if (ctx?.tenant) return <Navigate to="/app" replace />;
  if (ctx?.is_platform_user) return <Navigate to="/platform" replace />;
  return <Navigate to="/no-access" replace />;
}
