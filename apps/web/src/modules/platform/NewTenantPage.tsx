import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useActionError } from "@/core/feedback";
import { toFriendlyError } from "@/lib/errors";
import { ApiRequestError } from "@/lib/supabase";
import { Alert, Button, Card, Field, Input, PageHeader, Select } from "@/ui/primitives";
import { useToast } from "@/ui/Toast";
import { useBaseDomain, usePlans, useProvisionTenant, useTemplates } from "./api";

const schema = z.object({
  name: z.string().trim().min(2).max(200),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/),
  legal_name: z.string().trim().max(300),
  owner_email: z.string().trim().toLowerCase().email(),
  plan_key: z.string().min(1),
  template_key: z.string().min(1),
  initial_status: z.enum(["trial", "active"]),
  default_locale: z.enum(["en", "bn"]),
  timezone: z.string().min(3),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
});
type Values = z.infer<typeof schema>;

export function suggestSlug(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}

export function NewTenantPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { notify } = useToast();
  const onError = useActionError();
  const plans = usePlans();
  const templates = useTemplates();
  const baseDomain = useBaseDomain();
  const provision = useProvisionTenant();
  const [serverError, setServerError] = useState<string | null>(null);
  // One key per form instance: a double click or network retry cannot create two tenants.
  const idempotencyKey = useMemo(() => `ui-${crypto.randomUUID()}`, []);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", slug: "", legal_name: "", owner_email: "", plan_key: "", template_key: "chamber_of_commerce",
      initial_status: "trial", default_locale: "en", timezone: "Asia/Dhaka", currency: "BDT" },
  });
  const slug = form.watch("slug");
  const errors = form.formState.errors;

  const submit = form.handleSubmit(async (v) => {
    setServerError(null);
    try {
      const res = await provision.mutateAsync({ ...v, legal_name: v.legal_name || undefined, idempotency_key: idempotencyKey });
      notify(t("platform.created", { name: v.name }));
      if (res.owner_invitation.email_sent) notify(t("platform.ownerEmailed"));
      else if (!res.replayed) notify(t("platform.ownerNotEmailed", { reason: res.owner_invitation.message ?? res.owner_invitation.reason }), "error");
      navigate(`/platform/tenants/${res.tenant_id}`);
    } catch (e) {
      if (e instanceof ApiRequestError && e.fields) {
        e.fields.forEach((f) => form.setError(f.path as keyof Values, { message: f.message }));
      }
      const fe = toFriendlyError(e);
      if (fe.kind === "mfa_required") onError(e);
      else setServerError(fe.message);
    }
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t("platform.newTitle")} subtitle={t("platform.newSubtitle")} />
      <Card>
        <form onSubmit={submit} className="space-y-5" noValidate>
          {serverError && <Alert tone="error">{serverError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="t-name" label={t("platform.orgName")} required error={errors.name && t("common.required")}>
              <Input id="t-name" {...form.register("name", {
                onChange: (e) => { if (!form.formState.dirtyFields.slug) form.setValue("slug", suggestSlug(e.target.value)); },
              })} />
            </Field>
            <Field id="t-slug" label={t("platform.slug")} required error={errors.slug?.message ?? (errors.slug && t("common.required"))}
              hint={t("platform.slugHelp", { slug: slug || "…", domain: baseDomain.data || "…" })}>
              <Input id="t-slug" autoCapitalize="off" spellCheck={false} {...form.register("slug")} />
            </Field>
            <Field id="t-legal" label={t("platform.legalName")}><Input id="t-legal" {...form.register("legal_name")} /></Field>
            <Field id="t-owner" label={t("platform.ownerEmail")} required error={errors.owner_email && t("common.required")}>
              <Input id="t-owner" type="email" autoComplete="off" {...form.register("owner_email")} />
            </Field>
            <Field id="t-plan" label={t("platform.planKey")} required error={errors.plan_key && t("common.required")}>
              <Select id="t-plan" {...form.register("plan_key")} disabled={plans.isLoading}>
                <option value="">—</option>
                {plans.data?.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
              </Select>
            </Field>
            <Field id="t-template" label={t("platform.template")} required>
              <Select id="t-template" {...form.register("template_key")}>
                {templates.data?.map((tp) => <option key={tp.key} value={tp.key}>{tp.name}</option>)}
              </Select>
            </Field>
            <Field id="t-status" label={t("platform.initialStatus")}>
              <Select id="t-status" {...form.register("initial_status")}>
                <option value="trial">{t("platform.status_trial")}</option>
                <option value="active">{t("platform.status_active")}</option>
              </Select>
            </Field>
            <Field id="t-locale" label={t("org.defaultLanguage")}>
              <Select id="t-locale" {...form.register("default_locale")}>
                <option value="en">{t("common.english")}</option>
                <option value="bn">{t("common.bangla")}</option>
              </Select>
            </Field>
            <Field id="t-tz" label={t("org.timezone")}><Input id="t-tz" {...form.register("timezone")} /></Field>
            <Field id="t-currency" label={t("org.currency")} error={errors.currency && t("common.required")}>
              <Input id="t-currency" maxLength={3} {...form.register("currency")} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <Link to="/platform/tenants"><Button variant="secondary">{t("common.cancel")}</Button></Link>
            <Button type="submit" loading={provision.isPending}>{provision.isPending ? t("platform.creating") : t("platform.create")}</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
