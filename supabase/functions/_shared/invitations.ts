// Delivers an invitation that the database has already authorised and created.
// The raw token only exists in memory here and in the email; the database
// stores its SHA-256 hash.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";
import { type EmailProvider, ProviderError } from "./email/provider.ts";
import { invitationEmail, type Locale } from "./email/templates.ts";

export interface InvitationToDeliver {
  invitationId: string;
  tenantId: string;
  email: string;
  token: string;
  expiresAt: string;
  roleKeys: string[];
}

export interface TenantForEmail {
  name: string;
  defaultLocale: Locale;
  primaryColor?: string;
  roleLabels: Record<string, string>;
}

export interface DeliveryDeps {
  loadTenant(tenantId: string, locale?: Locale): Promise<TenantForEmail>;
  /** Supabase Auth link that signs the invitee in and redirects to the app. */
  createAuthLink(email: string, redirectTo: string): Promise<string>;
  provider: EmailProvider | null;
  appUrl: string;
}

export type DeliveryResult =
  | { email_sent: true; provider_message_id: string }
  | { email_sent: false; reason: "email_not_configured" | "provider_error"; retryable: boolean; message: string };

export function acceptUrl(appUrl: string, token: string): string {
  const url = new URL("/accept-invite", appUrl);
  url.searchParams.set("token", token);
  return url.toString();
}

export async function deliverInvitation(inv: InvitationToDeliver, deps: DeliveryDeps): Promise<DeliveryResult> {
  if (!deps.provider) {
    return {
      email_sent: false,
      reason: "email_not_configured",
      retryable: false,
      message: "Email is not configured (RESEND_API_KEY / EMAIL_FROM). The invitation exists; resend it after configuring email.",
    };
  }
  const tenant = await deps.loadTenant(inv.tenantId);
  const link = await deps.createAuthLink(inv.email, acceptUrl(deps.appUrl, inv.token));
  const mail = invitationEmail({
    organizationName: tenant.name,
    inviteUrl: link,
    roleLabels: inv.roleKeys.map((k) => tenant.roleLabels[k] ?? k),
    expiresAt: inv.expiresAt,
    locale: tenant.defaultLocale,
    primaryColor: tenant.primaryColor,
  });
  try {
    const accepted = await deps.provider.send(
      { to: inv.email, ...mail, tags: { kind: "invitation" } },
      `invitation:${inv.invitationId}`,
    );
    return { email_sent: true, provider_message_id: accepted.providerMessageId };
  } catch (e) {
    if (e instanceof ProviderError) {
      return { email_sent: false, reason: "provider_error", retryable: e.retryable, message: e.message };
    }
    throw e;
  }
}

/** Production dependencies backed by the service-role client. */
export function supabaseDeliveryDeps(admin: SupabaseClient, provider: EmailProvider | null, appUrl: string): DeliveryDeps {
  return {
    provider,
    appUrl,
    async loadTenant(tenantId) {
      const { data: tenant, error } = await admin.schema("platform").from("tenants")
        .select("name, default_locale").eq("id", tenantId).single();
      if (error || !tenant) throw new Error(`tenant ${tenantId} not found`);
      const { data: roles } = await admin.from("roles").select("key, name").eq("tenant_id", tenantId);
      const { data: color } = await admin.from("config_values").select("value")
        .eq("tenant_id", tenantId).eq("definition_key", "branding.primary_color").eq("scope_type", "tenant").maybeSingle();
      const locale = (tenant.default_locale === "bn" ? "bn" : "en") as Locale;
      return {
        name: tenant.name,
        defaultLocale: locale,
        primaryColor: typeof color?.value === "string" ? color.value : undefined,
        roleLabels: Object.fromEntries((roles ?? []).map((r: { key: string; name: Record<string, string> }) =>
          [r.key, r.name?.[locale] ?? r.name?.en ?? r.key])),
      };
    },
    async createAuthLink(email, redirectTo) {
      // New users get an invite link (sets up the account); existing users a magic link.
      // New accounts are flagged so the accept page asks them to set a password.
      const invite = await admin.auth.admin.generateLink({
        type: "invite", email, options: { redirectTo, data: { needs_password: true } },
      });
      if (!invite.error && invite.data?.properties?.action_link) return invite.data.properties.action_link;
      const magic = await admin.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo } });
      if (magic.error || !magic.data?.properties?.action_link) {
        throw new Error(`could not create sign-in link: ${magic.error?.message ?? invite.error?.message}`);
      }
      return magic.data.properties.action_link;
    },
  };
}
