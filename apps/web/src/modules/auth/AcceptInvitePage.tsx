import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { toFriendlyError } from "@/lib/errors";
import { useAuth } from "@/core/auth";
import { AuthLayout } from "@/app/layouts";
import { Alert, Button, LoadingBlock } from "@/ui/primitives";
import { SetPasswordForm } from "./PasswordPages";

interface Preview { organization: string; email: string; expires_at: string; status: "open" | "revoked" | "accepted" | "expired" }

/**
 * Invitation flow: the email link signs the person in (Supabase invite or
 * magic link), lands here with ?token=, lets a new user set a password, then
 * calls accept_invitation. The database checks the token hash, expiry and
 * that the signed-in account's email matches the invitation.
 */
export function AcceptInvitePage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { session, ready, signOut } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [passwordSet, setPasswordSet] = useState(false);

  const preview = useQuery({
    queryKey: ["invitation-preview", token],
    enabled: /^[0-9a-f]{64}$/.test(token),
    queryFn: async () => {
      const { data, error: err } = await supabase.rpc("invitation_preview", { p_token: token });
      if (err) throw err;
      return data as Preview | null;
    },
  });

  // Accounts created by an invitation are flagged needs_password by the
  // invite-user / provision-tenant functions and must set one first.
  const needsPassword = Boolean(session?.user.user_metadata?.needs_password === true && !passwordSet);

  const accept = async () => {
    setError(null);
    setAccepting(true);
    try {
      const { error: err } = await supabase.rpc("accept_invitation", { p_token: token });
      if (err) throw err;
      await supabase.auth.refreshSession();
      queryClient.clear();
      navigate("/app", { replace: true });
    } catch (e) {
      setError(toFriendlyError(e).message);
    } finally {
      setAccepting(false);
    }
  };

  const p = preview.data;
  let body: React.ReactNode;
  if (!/^[0-9a-f]{64}$/.test(token)) body = <Alert tone="warning">{t("auth.acceptOpenLink")}</Alert>;
  else if (preview.isLoading || !ready) body = <LoadingBlock label={t("common.loading")} rows={2} />;
  else if (preview.error) body = <Alert tone="error">{toFriendlyError(preview.error).message}</Alert>;
  else if (!p) body = <Alert tone="error">{t("auth.inviteInvalid")}</Alert>;
  else if (p.status !== "open") body = <Alert tone="warning">{t(`auth.inviteStatus_${p.status}`)}</Alert>;
  else if (!session) body = <Alert tone="warning">{t("auth.acceptOpenLink")}</Alert>;
  else if (session.user.email?.toLowerCase() !== p.email) {
    body = (
      <div className="space-y-4">
        <Alert tone="warning">{t("auth.acceptWrongAccount", { email: p.email })}</Alert>
        <Button variant="secondary" className="w-full" onClick={() => void signOut()}>{t("common.signOut")}</Button>
      </div>
    );
  } else if (needsPassword) {
    body = (
      <SetPasswordForm submitLabel={t("auth.setPassword")} onDone={() => {
        setPasswordSet(true);
        void supabase.auth.updateUser({ data: { needs_password: false } });
      }} />
    );
  } else {
    body = (
      <div className="space-y-4">
        <p className="text-sm text-slate-700">{t("auth.acceptBody", { org: p.organization, email: p.email })}</p>
        <p className="text-xs text-slate-500">{t("auth.acceptSignedInAs", { email: session.user.email })}</p>
        {error && <Alert tone="error">{error}</Alert>}
        <Button className="w-full" onClick={() => void accept()} loading={accepting}>{t("auth.acceptButton")}</Button>
      </div>
    );
  }

  return <AuthLayout title={p?.organization ?? t("auth.acceptTitle")} subtitle={p ? t("auth.acceptTitle") : undefined}>{body}</AuthLayout>;
}
