import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { AuthLayout } from "@/app/layouts";
import { Alert, Button, Field, Input, LoadingBlock } from "@/ui/primitives";
import { safeNext } from "./LoginPage";

type Stage =
  | { kind: "loading" }
  | { kind: "enroll"; factorId: string; qr: string; secret: string }
  | { kind: "verify"; factorId: string }
  | { kind: "done" };

/** TOTP enrolment and step-up to aal2 (needed for high-risk actions and the platform console). */
export function MfaPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const next = safeNext(params.get("next"));
  const [stage, setStage] = useState<Stage>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      const factors = await supabase.auth.mfa.listFactors();
      if (cancelled) return;
      if (factors.error) { setError(factors.error.message); return; }
      const verified = factors.data.totp.find((f) => f.status === "verified");
      if (verified) {
        setStage(aal.data?.currentLevel === "aal2" ? { kind: "done" } : { kind: "verify", factorId: verified.id });
        return;
      }
      // Clean up abandoned, unverified factors before enrolling a new one.
      for (const f of factors.data.all.filter((x) => x.status === "unverified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const enrolled = await supabase.auth.mfa.enroll({ factorType: "totp" });
      if (cancelled) return;
      if (enrolled.error) { setError(enrolled.error.message); return; }
      setStage({ kind: "enroll", factorId: enrolled.data.id, qr: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret });
    })();
    return () => { cancelled = true; };
  }, []);

  const verify = async (factorId: string) => {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (err) { setError(err.message); return; }
    queryClient.clear();
    setStage({ kind: "done" });
    navigate(next, { replace: true });
  };

  return (
    <AuthLayout title={t("auth.mfaTitle")}
      message={params.get("reason") === "platform" ? <Alert tone="info">{t("auth.mfaRequiredPlatform")}</Alert> : undefined}>
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {stage.kind === "loading" && !error && <LoadingBlock label={t("common.loading")} rows={2} />}
      {stage.kind === "done" && (
        <div className="space-y-4">
          <Alert tone="success">{t("auth.mfaVerified")}</Alert>
          <Button className="w-full" onClick={() => navigate(next)}>{t("common.next")}</Button>
        </div>
      )}
      {(stage.kind === "enroll" || stage.kind === "verify") && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void verify(stage.factorId); }}>
          <p className="text-sm text-slate-700">{stage.kind === "enroll" ? t("auth.mfaEnrollBody") : t("auth.mfaVerifyBody")}</p>
          {stage.kind === "enroll" && (
            <div className="space-y-2 text-center">
              <img src={stage.qr} alt="" className="mx-auto h-44 w-44" />
              <p className="break-all text-xs text-slate-500">{t("auth.mfaSecret", { secret: stage.secret })}</p>
            </div>
          )}
          <Field id="code" label={t("auth.mfaCode")}>
            <Input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus />
          </Field>
          <Button type="submit" className="w-full" loading={busy} disabled={code.length !== 6}>{t("auth.mfaVerify")}</Button>
        </form>
      )}
    </AuthLayout>
  );
}
