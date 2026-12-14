// Typed contracts shared by the frontend (and, where useful, Edge Functions).
// These mirror the database RPC return shapes in supabase/migrations.
// When a Supabase project is linked, add the generated `Database` type with
// `supabase gen types typescript --linked > src/database.ts` and keep these
// as the hand-curated RPC contracts.

export type Locale = "en" | "bn";

export type TenantStatus =
  | "draft" | "provisioning" | "trial" | "active" | "grace" | "past_due" | "suspended" | "cancelled" | "archived";

export const TENANT_STATUSES: TenantStatus[] = [
  "draft", "provisioning", "trial", "active", "grace", "past_due", "suspended", "cancelled", "archived",
];

/** Allowed lifecycle transitions; must match platform.transition_tenant. */
export const TENANT_TRANSITIONS: Record<TenantStatus, TenantStatus[]> = {
  draft: ["provisioning"],
  provisioning: ["trial", "active"],
  trial: ["active", "grace", "suspended", "cancelled"],
  active: ["grace", "past_due", "suspended", "cancelled"],
  grace: ["active", "past_due", "suspended", "cancelled"],
  past_due: ["active", "suspended", "cancelled"],
  suspended: ["active", "cancelled"],
  cancelled: ["active", "archived"],
  archived: [],
};

export type AccessMode = "full" | "read_only" | "none";
export type MembershipStatus = "invited" | "active" | "suspended" | "left";

export interface TenantSummary {
  id: string;
  slug: string;
  name: string;
  legal_name: string | null;
  status: TenantStatus;
  default_locale: Locale;
  timezone: string;
  currency: string;
  trial_ends_at: string | null;
}

export interface SupportContext {
  access: "read" | "write";
  session_id: string;
  expires_at: string;
}

/** public.my_context() */
export interface SessionContext {
  user_id: string;
  email?: string;
  full_name?: string | null;
  preferred_locale?: Locale | null;
  aal: "aal1" | "aal2";
  is_platform_user: boolean;
  platform_permissions: string[];
  platform_mfa_required: boolean;
  tenant?: TenantSummary;
  access_mode?: AccessMode;
  is_member?: boolean;
  support?: SupportContext | null;
  permissions?: string[];
  modules?: string[];
  perm_version?: number;
}

/** public.my_tenants() */
export interface MyTenant {
  tenant_id: string;
  slug: string;
  name: string;
  status: TenantStatus;
  access_mode: AccessMode;
  via_support: boolean;
  is_active: boolean;
}

/** public.resolve_tenant_branding() */
export interface PublicBranding {
  slug: string;
  name: string;
  default_locale: Locale;
  branding: {
    "branding.primary_color"?: string;
    "branding.accent_color"?: string;
    "branding.logo_path"?: string | null;
    "branding.login_message"?: Partial<Record<Locale, string>>;
  };
}

/** public.tenant_member_directory */
export interface DirectoryEntry {
  membership_id: string;
  tenant_id: string;
  user_id: string;
  status: MembershipStatus;
  joined_at: string;
  email: string | null;
  full_name: string | null;
  role_keys: string[];
}

export interface AuditEntry {
  id: number;
  occurred_at: string;
  actor_user_id: string | null;
  support_session_id?: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip?: string | null;
  target_tenant_id?: string | null;
}

/** platform.list_tenants() */
export interface PlatformTenantRow {
  id: string;
  slug: string;
  name: string;
  status: TenantStatus;
  plan_name: string | null;
  active_users: number;
  primary_hostname: string | null;
  created_at: string;
  total_count: number;
}

/** Edge Function invitation delivery result. */
export type DeliveryResult =
  | { email_sent: true; provider_message_id: string }
  | { email_sent: false; reason: string; retryable?: boolean; message?: string };

export interface ApiError {
  error: { code: string; message: string; details?: { fields?: { path: string; message: string }[] } };
}
