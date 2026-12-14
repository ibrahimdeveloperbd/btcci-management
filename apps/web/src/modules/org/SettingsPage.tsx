import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Lock } from "lucide-react";
import { useSession } from "@/core/session";
import { QueryState, useActionError } from "@/core/feedback";
import { applyBranding } from "@/core/branding";
import { accessibleShade, contrastRatio, contrastText } from "@/lib/format";
import { Alert, Button, Card, Field, Input, PageHeader, Select } from "@/ui/primitives";
import { useToast } from "@/ui/Toast";
import { useConfig, useSetConfig, useUpdateTenantProfile } from "./api";

const TIMEZONES = ["Asia/Dhaka", "Asia/Kolkata", "Asia/Bangkok", "Asia/Singapore", "Asia/Dubai", "Europe/London", "UTC"];

const profileSchema = z.object({
  name: z.string().trim().min(2).max(200),
  legal_name: z.string().trim().max(300),
  default_locale: z.enum(["en", "bn"]),
  timezone: z.string().min(3),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
});

function OrganizationForm() {
  const { t } = useTranslation();
  const { ctx, refetch } = useSession();
  const { notify } = useToast();
  const onError = useActionError();
  const update = useUpdateTenantProfile();
  const tn = ctx!.tenant!;
  const form = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: tn.name, legal_name: tn.legal_name ?? "", default_locale: tn.default_locale, timezone: tn.timezone, currency: tn.currency },
  });
  const submit = form.handleSubmit(async (v) => {
    try {
      await update.mutateAsync(v);
      await refetch();
      form.reset(v);
      notify(t("common.saved"));
    } catch (e) { onError(e); }
  });
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
      <Field id="org-name" label={t("platform.orgName")} required error={form.formState.errors.name && t("common.required")}>
        <Input id="org-name" {...form.register("name")} />
      </Field>
      <Field id="org-legal" label={t("org.legalName")}><Input id="org-legal" {...form.register("legal_name")} /></Field>
      <Field id="org-locale" label={t("org.defaultLanguage")}>
        <Select id="org-locale" {...form.register("default_locale")}>
          <option value="en">{t("common.english")}</option><option value="bn">{t("common.bangla")}</option>
        </Select>
      </Field>
      <Field id="org-tz" label={t("org.timezone")}>
        <Select id="org-tz" {...form.register("timezone")}>
          {[...new Set([tn.timezone, ...TIMEZONES])].map((z) => <option key={z} value={z}>{z}</option>)}
        </Select>
      </Field>
      <Field id="org-currency" label={t("org.currency")} error={form.formState.errors.currency && t("common.required")}>
        <Input id="org-currency" maxLength={3} {...form.register("currency")} />
      </Field>
      <div className="flex items-end justify-end sm:col-span-2">
        <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>{t("common.save")}</Button>
      </div>
    </form>
  );
}

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const brandingSchema = z.object({ primary: hex, accent: hex, msgEn: z.string().max(200), msgBn: z.string().max(200) });

function BrandingForm(props: { config: Record<string, unknown> }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const onError = useActionError();
  const setConfig = useSetConfig();
  const msg = (props.config["branding.login_message"] ?? {}) as { en?: string; bn?: string };
  const form = useForm<z.infer<typeof brandingSchema>>({
    resolver: zodResolver(brandingSchema),
    defaultValues: {
      primary: String(props.config["branding.primary_color"] ?? "#1F2A44"),
      accent: String(props.config["branding.accent_color"] ?? "#2563EB"),
      msgEn: msg.en ?? "", msgBn: msg.bn ?? "",
    },
  });
  const primary = form.watch("primary");
  const accent = form.watch("accent");
  const valid = (c: string) => /^#[0-9A-Fa-f]{6}$/.test(c);
  // Live preview; restored from saved values when leaving without saving.
  useEffect(() => { if (valid(primary) && valid(accent)) applyBranding(primary, accent); }, [primary, accent]);
  useEffect(() => () => applyBranding(String(props.config["branding.primary_color"]), String(props.config["branding.accent_color"])), [props.config]);

  const submit = form.handleSubmit(async (v) => {
    try {
      const dirty = form.formState.dirtyFields;
      if (dirty.primary) await setConfig.mutateAsync({ key: "branding.primary_color", value: v.primary.toUpperCase() });
      if (dirty.accent) await setConfig.mutateAsync({ key: "branding.accent_color", value: v.accent.toUpperCase() });
      if (dirty.msgEn || dirty.msgBn) {
        const value: Record<string, string> = {};
        if (v.msgEn.trim()) value.en = v.msgEn.trim();
        if (v.msgBn.trim()) value.bn = v.msgBn.trim();
        await setConfig.mutateAsync({ key: "branding.login_message", value });
      }
      form.reset(v);
      notify(t("common.saved"));
    } catch (e) { onError(e); }
  });

  const ratio = valid(accent) ? contrastRatio(accent, contrastText(accent)) : 21;
  const shade = valid(accent) ? accessibleShade(accent) : accent;
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["primary", "accent"] as const).map((k) => (
          <Field key={k} id={`brand-${k}`} label={t(k === "primary" ? "settings.primaryColor" : "settings.accentColor")}
            error={form.formState.errors[k] && "#RRGGBB"}>
            <div className="flex gap-2">
              <input type="color" aria-label={t(k === "primary" ? "settings.primaryColor" : "settings.accentColor")}
                value={valid(form.watch(k)) ? form.watch(k) : "#000000"}
                onChange={(e) => form.setValue(k, e.target.value.toUpperCase(), { shouldDirty: true, shouldValidate: true })}
                className="h-9 w-12 cursor-pointer rounded border border-slate-300" />
              <Input id={`brand-${k}`} {...form.register(k)} />
            </div>
          </Field>
        ))}
      </div>
      {ratio < 4.5 && <Alert tone="info">{t("settings.contrastWarning", { ratio: ratio.toFixed(1), shade })}</Alert>}
      <div className="flex flex-wrap items-center gap-3 rounded-md p-3 ring-1 ring-slate-200">
        <span className="text-xs text-slate-500">{t("settings.preview")}</span>
        <span className="rounded bg-brand px-3 py-1.5 text-sm text-brand-contrast">{t("nav.overview")}</span>
        <span className="rounded bg-brand-accent px-3 py-1.5 text-sm text-brand-accent-contrast">{t("common.save")}</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="msg-en" label={t("settings.loginMessageEn")}><Input id="msg-en" maxLength={200} {...form.register("msgEn")} /></Field>
        <Field id="msg-bn" label={t("settings.loginMessageBn")}><Input id="msg-bn" maxLength={200} lang="bn" {...form.register("msgBn")} /></Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>{t("common.save")}</Button>
      </div>
    </form>
  );
}

function RegionalForm(props: { config: Record<string, unknown> }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const onError = useActionError();
  const setConfig = useSetConfig();
  const [values, setValues] = useState({
    date: String(props.config["locale.date_format"]),
    number: String(props.config["locale.number_format"]),
    idle: Number(props.config["security.session_idle_minutes"]),
  });
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      if (values.date !== props.config["locale.date_format"]) await setConfig.mutateAsync({ key: "locale.date_format", value: values.date });
      if (values.number !== props.config["locale.number_format"]) await setConfig.mutateAsync({ key: "locale.number_format", value: values.number });
      if (values.idle !== props.config["security.session_idle_minutes"]) await setConfig.mutateAsync({ key: "security.session_idle_minutes", value: values.idle });
      notify(t("common.saved"));
    } catch (e) { onError(e); } finally { setSaving(false); }
  };
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="date-format" label={t("settings.dateFormat")}>
          <Select id="date-format" value={values.date} onChange={(e) => setValues({ ...values, date: e.target.value })}>
            {["DD/MM/YYYY", "YYYY-MM-DD", "DD MMM YYYY"].map((f) => <option key={f}>{f}</option>)}
          </Select>
        </Field>
        <Field id="number-format" label={t("settings.numberFormat")}>
          <Select id="number-format" value={values.number} onChange={(e) => setValues({ ...values, number: e.target.value })}>
            {["en-IN", "en-US", "bn-BD"].map((f) => <option key={f}>{f}</option>)}
          </Select>
        </Field>
        <Field id="idle" label={t("settings.idleMinutes")}>
          <Input id="idle" type="number" min={5} max={480} value={values.idle}
            onChange={(e) => setValues({ ...values, idle: Number(e.target.value) })} />
        </Field>
      </div>
      <div className="flex justify-end"><Button onClick={() => void save()} loading={saving}>{t("common.save")}</Button></div>
    </div>
  );
}

export function SettingsPage() {
  const { t } = useTranslation();
  const { can, writable } = useSession();
  const config = useConfig();
  return (
    <div className="space-y-6">
      <PageHeader title={t("settings.title")} />
      {!writable && <Alert tone="warning">{t("states.readOnlyBanner")}</Alert>}
      <fieldset disabled={!writable} className="space-y-6">
        {can("settings.organization.edit") && <Card title={t("settings.organization")}><OrganizationForm /></Card>}
        <QueryState isLoading={config.isLoading} error={config.error} onRetry={() => void config.refetch()}>
          {config.data && can("settings.branding.edit") && (
            <Card title={t("settings.branding")}><BrandingForm config={config.data} /></Card>
          )}
          {config.data && can("settings.config.edit") && (
            <Card title={t("settings.regional")}><RegionalForm config={config.data} /></Card>
          )}
        </QueryState>
      </fieldset>
      <Card title={t("settings.protectedPolicies")}>
        <ul className="space-y-2 text-sm text-slate-700">
          <li className="flex items-center gap-2"><Lock className="h-4 w-4 text-slate-400" aria-hidden />{t("settings.policyMfa")}</li>
          <li className="flex items-center gap-2"><Lock className="h-4 w-4 text-slate-400" aria-hidden />{t("settings.policySod")}</li>
        </ul>
      </Card>
    </div>
  );
}
