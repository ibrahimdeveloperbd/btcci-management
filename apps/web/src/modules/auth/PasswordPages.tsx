import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/core/auth";
import { AuthLayout } from "@/app/layouts";
import { Alert, Button, Field, Input } from "@/ui/primitives";
import { useToast } from "@/ui/Toast";

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<{ email: string }>({
    resolver: zodResolver(z.object({ email: z.string().trim().email() })), defaultValues: { email: "" },
  });
  const onSubmit = form.handleSubmit(async ({ email }) => {
    setError(null);
    const { error: err } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    // Same message whether or not the account exists (no account enumeration).
    if (err && err.status !== 400) setError(err.message);
    else setSent(true);
  });
  return (
    <AuthLayout title={t("auth.forgotTitle")} subtitle={t("auth.forgotBody")}>
      {sent ? (
        <div className="space-y-4">
          <Alert tone="success">{t("auth.linkSent")}</Alert>
          <Link to="/login" className="block text-center text-sm text-slate-600 hover:underline">{t("auth.backToSignIn")}</Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <Field id="email" label={t("common.email")} error={form.formState.errors.email && t("common.required")}>
            <Input id="email" type="email" autoComplete="email" autoFocus {...form.register("email")} />
          </Field>
          <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>{t("auth.sendLink")}</Button>
          <Link to="/login" className="block text-center text-sm text-slate-600 hover:underline">{t("auth.backToSignIn")}</Link>
        </form>
      )}
    </AuthLayout>
  );
}

// Mirrors the Supabase Auth password policy in supabase/config.toml.
export const passwordSchema = z.string().min(10).regex(/[a-z]/).regex(/[A-Z]/).regex(/\d/);

const setPasswordSchema = z.object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "mismatch" });

export function SetPasswordForm(props: { onDone: () => void; submitLabel: string }) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<{ password: string; confirm: string }>({
    resolver: zodResolver(setPasswordSchema), defaultValues: { password: "", confirm: "" },
  });
  const onSubmit = form.handleSubmit(async ({ password }) => {
    setError(null);
    const { error: err } = await supabase.auth.updateUser({ password });
    if (err) setError(err.message);
    else props.onDone();
  });
  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      <Field id="password" label={t("auth.newPassword")} hint={t("auth.passwordRules")}
        error={form.formState.errors.password && t("auth.passwordRules")}>
        <Input id="password" type="password" autoComplete="new-password" {...form.register("password")} />
      </Field>
      <Field id="confirm" label={t("auth.confirmPassword")} error={form.formState.errors.confirm && t("auth.passwordsDiffer")}>
        <Input id="confirm" type="password" autoComplete="new-password" {...form.register("confirm")} />
      </Field>
      <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>{props.submitLabel}</Button>
    </form>
  );
}

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const { session, ready } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  return (
    <AuthLayout title={t("auth.setPassword")}>
      {!ready ? null : session ? (
        <SetPasswordForm submitLabel={t("auth.setPassword")}
          onDone={() => { notify(t("auth.passwordUpdated")); navigate("/"); }} />
      ) : (
        <div className="space-y-4">
          <Alert tone="warning">{t("auth.inviteInvalid")}</Alert>
          <Link to="/forgot-password" className="block text-center text-sm text-slate-600 hover:underline">{t("auth.forgotTitle")}</Link>
        </div>
      )}
    </AuthLayout>
  );
}
