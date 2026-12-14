import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/core/auth";
import { applyBranding, usePublicBranding } from "@/core/branding";
import { currentLocale } from "@/i18n";
import { AuthLayout } from "@/app/layouts";
import { Alert, Button, Field, Input } from "@/ui/primitives";

const schema = z.object({ email: z.string().trim().email(), password: z.string().min(1) });
type Values = z.infer<typeof schema>;

/** Only same-origin paths are accepted as a post-login destination (no open redirects). */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  return next;
}

export function LoginPage() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const branding = usePublicBranding();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });
  const next = safeNext(params.get("next"));

  useEffect(() => {
    const b = branding.data?.branding;
    applyBranding(b?.["branding.primary_color"], b?.["branding.accent_color"]);
  }, [branding.data]);

  if (session) return <Navigate to={next} replace />;

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword(values);
    if (err) {
      setError(err.status === 400 ? t("auth.invalidCredentials") : err.message);
      return;
    }
    navigate(next, { replace: true });
  });

  const org = branding.data?.name;
  const message = branding.data?.branding["branding.login_message"]?.[currentLocale()];

  return (
    <AuthLayout
      title={org ? t("auth.signInTo", { org }) : t("auth.signInTitle")}
      subtitle={message}
      message={!supabaseConfigured ? <Alert tone="error">{t("states.notConfigured")}</Alert> : undefined}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field id="email" label={t("common.email")} error={form.formState.errors.email && t("common.required")}>
          <Input id="email" type="email" autoComplete="username" autoFocus
            aria-invalid={Boolean(form.formState.errors.email)} {...form.register("email")} />
        </Field>
        <Field id="password" label={t("auth.password")} error={form.formState.errors.password && t("common.required")}>
          <Input id="password" type="password" autoComplete="current-password"
            aria-invalid={Boolean(form.formState.errors.password)} {...form.register("password")} />
        </Field>
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? t("auth.signingIn") : t("auth.signIn")}
        </Button>
        <p className="text-center text-sm">
          <Link to="/forgot-password" className="text-slate-600 underline-offset-2 hover:underline">{t("auth.forgot")}</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
