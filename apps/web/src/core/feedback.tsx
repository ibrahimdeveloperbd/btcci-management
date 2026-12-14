import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { ShieldOff } from "lucide-react";
import { Alert, Button, EmptyState, LoadingBlock } from "@/ui/primitives";
import { useToast } from "@/ui/Toast";
import { toFriendlyError } from "@/lib/errors";

/** Loading / error / content switch with real retry. */
export function QueryState(props: {
  isLoading: boolean; error: unknown; onRetry?: () => void; children: ReactNode; rows?: number;
}) {
  const { t } = useTranslation();
  if (props.isLoading) return <LoadingBlock label={t("common.loading")} rows={props.rows} />;
  if (props.error) {
    const e = toFriendlyError(props.error);
    return (
      <Alert tone="error" title={t("states.errorTitle")}
        action={props.onRetry && <Button variant="secondary" size="sm" onClick={props.onRetry}>{t("common.retry")}</Button>}>
        {e.message}
      </Alert>
    );
  }
  return <>{props.children}</>;
}

export function AccessDenied() {
  const { t } = useTranslation();
  return (
    <EmptyState icon={<ShieldOff className="h-8 w-8" aria-hidden />}
      title={t("states.accessDeniedTitle")} body={t("states.accessDeniedBody")} />
  );
}

/**
 * Reports a failed action. When the server says MFA is needed, offers a
 * step-up that comes back to the same page.
 */
export function useActionError() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  return (err: unknown) => {
    const e = toFriendlyError(err);
    if (e.kind === "mfa_required") {
      notify(t("states.mfaNeeded"), "error");
      navigate(`/mfa?next=${encodeURIComponent(location.pathname + location.search)}`);
      return;
    }
    notify(e.message, "error");
  };
}
