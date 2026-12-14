import { useQuery } from "@tanstack/react-query";
import type { PublicBranding } from "@memberhub/contracts";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { accessibleShade, contrastText, hexToRgbTriplet } from "@/lib/format";

export const PLATFORM_COLORS = { primary: "#1F2A44", accent: "#2563EB" };

/** Applies brand colours as CSS variables (consumed by Tailwind's `brand` colours). */
export function applyBranding(primary?: string | null, accent?: string | null) {
  const p = primary && /^#[0-9a-f]{6}$/i.test(primary) ? primary : PLATFORM_COLORS.primary;
  const rawAccent = accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : PLATFORM_COLORS.accent;
  // Text sits on the accent (buttons), so it must meet WCAG AA contrast.
  const a = accessibleShade(rawAccent);
  const root = document.documentElement.style;
  root.setProperty("--brand-primary", hexToRgbTriplet(p, "31 42 68"));
  root.setProperty("--brand-accent", hexToRgbTriplet(a, "37 99 235"));
  root.setProperty("--brand-accent-raw", hexToRgbTriplet(rawAccent, "37 99 235"));
  root.setProperty("--brand-primary-contrast", hexToRgbTriplet(contrastText(p), "255 255 255"));
  root.setProperty("--brand-accent-contrast", hexToRgbTriplet(contrastText(a), "255 255 255"));
}

/**
 * Which organization's public branding to show before sign-in: the hostname
 * in production, or ?org=slug / VITE_DEV_TENANT on localhost. This only
 * affects presentation; it grants nothing.
 */
export function brandingLookupKey(): string | null {
  const host = window.location.hostname;
  const fromQuery = new URLSearchParams(window.location.search).get("org");
  if (host === "localhost" || host === "127.0.0.1") {
    return fromQuery || (import.meta.env.VITE_DEV_TENANT as string | undefined) || null;
  }
  return host;
}

export function usePublicBranding() {
  const key = brandingLookupKey();
  return useQuery({
    queryKey: ["public-branding", key],
    enabled: Boolean(key) && supabaseConfigured,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("resolve_tenant_branding", { p_host_or_slug: key });
      if (error) throw error;
      return (data ?? null) as PublicBranding | null;
    },
  });
}
