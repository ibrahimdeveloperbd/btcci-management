import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Building2 } from "lucide-react";
import type { Locale } from "@memberhub/contracts";
import { supabase } from "@/lib/supabase";
import { unwrap } from "@/lib/errors";
import { useAuth } from "@/core/auth";
import { useSession } from "@/core/session";
import { useActionError } from "@/core/feedback";
import { setLocale } from "@/i18n";
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select } from "@/ui/primitives";
import { useToast } from "@/ui/Toast";
import { SetPasswordForm } from "@/modules/auth/PasswordPages";

const profileSchema = z.object({
  full_name: z.string().trim().max(200),
  phone: z.string().trim().regex(/^$|^\+?[0-9 ()-]{6,20}$/),
  preferred_locale: z.enum(["en", "bn"]),
});
type ProfileValues = z.infer<typeof profileSchema>;

export function ProfilePage() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const { notify } = useToast();
  const onError = useActionError();
  const queryClient = useQueryClient();
  const [showPassword, setShowPassword] = useState(false);
  const uid = session?.user.id;

  const profile = useQuery({
    queryKey: ["profile", uid],
    enabled: Boolean(uid),
    queryFn: async () => unwrap(await supabase.from("profiles")
      .select("full_name, phone, preferred_locale, email").eq("user_id", uid!).single()) as
      { full_name: string | null; phone: string | null; preferred_locale: string | null; email: string | null },
  });
  const mfa = useQuery({
    queryKey: ["mfa-factors", uid],
    enabled: Boolean(uid),
    queryFn: async () => unwrap(await supabase.auth.mfa.listFactors()),
  });

  const form = useForm<ProfileValues>({ resolver: zodResolver(profileSchema),
    defaultValues: { full_name: "", phone: "", preferred_locale: "en" } });
  useEffect(() => {
    if (profile.data) form.reset({
      full_name: profile.data.full_name ?? "", phone: profile.data.phone ?? "",
      preferred_locale: (profile.data.preferred_locale ?? "en") as Locale,
    });
  }, [profile.data, form]);

  const onSubmit = form.handleSubmit(async (v) => {
    try {
      unwrap(await supabase.from("profiles").update({
        full_name: v.full_name || null, phone: v.phone || null, preferred_locale: v.preferred_locale,
      }).eq("user_id", uid!));
      setLocale(v.preferred_locale);
      await queryClient.invalidateQueries({ queryKey: ["profile", uid] });
      await queryClient.invalidateQueries({ queryKey: ["session-context"] });
      notify(t("common.saved"));
    } catch (e) { onError(e); }
  });

  const hasMfa = Boolean(mfa.data?.totp.some((f) => f.status === "verified"));

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t("profile.title")} subtitle={profile.data?.email ?? undefined} />
      <Card title={t("profile.title")}>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field id="full_name" label={t("profile.fullName")}>
            <Input id="full_name" autoComplete="name" {...form.register("full_name")} />
          </Field>
          <Field id="phone" label={t("profile.phone")} error={form.formState.errors.phone && t("common.required")}>
            <Input id="phone" type="tel" autoComplete="tel" {...form.register("phone")} />
          </Field>
          <Field id="preferred_locale" label={t("profile.preferredLanguage")}>
            <Select id="preferred_locale" {...form.register("preferred_locale")}>
              <option value="en">{t("common.english")}</option>
              <option value="bn">{t("common.bangla")}</option>
            </Select>
          </Field>
          <div className="flex justify-end">
            <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>{t("common.save")}</Button>
          </div>
        </form>
      </Card>
      <Card title={t("common.security")}>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-800">{t("profile.mfaStatus")}</p>
              <Badge tone={hasMfa ? "green" : "amber"}>{hasMfa ? t("profile.mfaOn") : t("profile.mfaOff")}</Badge>
            </div>
            {!hasMfa && <Link to="/mfa?next=/profile"><Button variant="secondary">{t("profile.mfaSetup")}</Button></Link>}
          </div>
          <div className="border-t border-slate-100 pt-4">
            {showPassword ? (
              <SetPasswordForm submitLabel={t("profile.changePassword")} onDone={() => { setShowPassword(false); notify(t("auth.passwordUpdated")); }} />
            ) : (
              <Button variant="secondary" onClick={() => setShowPassword(true)}>{t("profile.changePassword")}</Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

export function NoAccessPage() {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const { ctx } = useSession();
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
        <EmptyState icon={<Building2 className="h-10 w-10" aria-hidden />} title={t("states.noOrganization")}
          body={<>{t("states.noOrganizationBody")}<br /><span className="text-xs">{ctx?.email}</span></>}
          action={<Button variant="secondary" onClick={() => void signOut()}>{t("common.signOut")}</Button>} />
      </div>
    </div>
  );
}
