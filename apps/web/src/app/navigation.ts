import type { LucideIcon } from "lucide-react";
import { Activity, Blocks, Building2, LayoutDashboard, LifeBuoy, PlusCircle, ScrollText, Settings, ShieldCheck, Users } from "lucide-react";

/**
 * Navigation catalog. Items are shown only when the session holds one of the
 * listed permissions and the module is enabled. Visibility is a convenience:
 * the server enforces the same rules on every request. Business modules
 * (membership, finance, …) are added here as their phases ship.
 */
export interface NavItem {
  to: string;
  labelKey: string;
  icon: LucideIcon;
  anyPermission?: string[];
  module?: string;
  end?: boolean;
}

export interface NavGroup {
  labelKey?: string;
  items: NavItem[];
}

export const tenantNavigation: NavGroup[] = [
  { items: [{ to: "/app", labelKey: "nav.overview", icon: LayoutDashboard, end: true }] },
  {
    labelKey: "nav.administration",
    items: [
      { to: "/app/users", labelKey: "nav.users", icon: Users, anyPermission: ["access.users.read"] },
      { to: "/app/roles", labelKey: "nav.roles", icon: ShieldCheck, anyPermission: ["access.roles.read"] },
      { to: "/app/modules", labelKey: "nav.modules", icon: Blocks, anyPermission: ["settings.modules.manage", "settings.billing.read"] },
      { to: "/app/settings", labelKey: "nav.settings", icon: Settings,
        anyPermission: ["settings.organization.edit", "settings.branding.edit", "settings.config.edit"] },
      { to: "/app/support", labelKey: "nav.support", icon: LifeBuoy, anyPermission: ["access.support.approve", "audit.read"] },
      { to: "/app/audit", labelKey: "nav.audit", icon: ScrollText, anyPermission: ["audit.read"] },
    ],
  },
];

export interface PlatformNavItem extends Omit<NavItem, "anyPermission" | "module"> {
  platformPermission?: string;
}

export const platformNavigation: PlatformNavItem[] = [
  { to: "/platform", labelKey: "nav.overview", icon: Activity, end: true, platformPermission: "platform.tenant.read" },
  { to: "/platform/tenants", labelKey: "nav.tenants", icon: Building2, platformPermission: "platform.tenant.read" },
  { to: "/platform/tenants/new", labelKey: "nav.newTenant", icon: PlusCircle, platformPermission: "platform.tenant.create" },
  { to: "/platform/audit", labelKey: "nav.platformAudit", icon: ScrollText, platformPermission: "platform.audit.read" },
];

export function visibleTenantNav(
  groups: NavGroup[], can: (p: string) => boolean, hasModule: (m: string) => boolean,
): NavGroup[] {
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => (!i.module || hasModule(i.module)) && (!i.anyPermission || i.anyPermission.some(can))),
    }))
    .filter((g) => g.items.length > 0);
}
