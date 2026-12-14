import type { Locale } from "@memberhub/contracts";

const intlLocale = (l: Locale) => (l === "bn" ? "bn-BD" : "en-GB");

export function formatDateTime(iso: string | null | undefined, locale: Locale, timeZone = "Asia/Dhaka"): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat(intlLocale(locale), {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone,
  }).format(new Date(iso));
}

export function formatDate(iso: string | null | undefined, locale: Locale, timeZone = "Asia/Dhaka"): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "short", year: "numeric", timeZone })
    .format(new Date(iso));
}

export function formatNumber(n: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-IN").format(n);
}

/** "#18263D" -> "24 38 61" for CSS variables used with Tailwind alpha. */
export function hexToRgbTriplet(hex: string | undefined | null, fallback: string): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? "");
  if (!m) return fallback;
  return [m[1], m[2], m[3]].map((h) => parseInt(h!, 16)).join(" ");
}

/** WCAG relative luminance contrast ratio between two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const rgb = hexToRgbTriplet(hex, "0 0 0").split(" ").map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Readable text colour (white or near-black) for a background. */
export function contrastText(bg: string): string {
  return contrastRatio(bg, "#FFFFFF") >= contrastRatio(bg, "#111827") ? "#FFFFFF" : "#111827";
}

/**
 * Darkens a colour just enough for white text on it to reach the WCAG AA
 * ratio (4.5:1). Used for buttons; the exact brand colour stays available
 * for decoration. Example: BTCCI gold #9B742C (max 4.26:1) -> a deeper gold.
 */
export function accessibleShade(hex: string, minRatio = 4.5): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  let [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h!, 16)) as [number, number, number];
  const toHex = () => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
  if (Math.max(contrastRatio(hex, "#FFFFFF"), contrastRatio(hex, "#111827")) >= minRatio) return hex.toUpperCase();
  for (let i = 0; i < 60 && contrastRatio(toHex(), "#FFFFFF") < minRatio; i++) {
    r *= 0.97; g *= 0.97; b *= 0.97;
  }
  return toHex();
}
