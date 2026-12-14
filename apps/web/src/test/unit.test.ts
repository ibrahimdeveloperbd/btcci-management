import { describe, expect, it } from "vitest";
import { TENANT_TRANSITIONS } from "@memberhub/contracts";
import { en } from "@/i18n/en";
import { bn } from "@/i18n/bn";
import { accessibleShade, contrastRatio, contrastText, hexToRgbTriplet } from "@/lib/format";
import { toFriendlyError } from "@/lib/errors";
import { decodeClaims } from "@/core/auth";
import { safeNext } from "@/modules/auth/LoginPage";
import { suggestSlug } from "@/modules/platform/NewTenantPage";
import { tenantNavigation, visibleTenantNav } from "@/app/navigation";
import { tenantKey } from "@/core/session";

function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]);
}

describe("i18n", () => {
  it("Bangla has exactly the English keys", () => {
    expect(keys(bn).sort()).toEqual(keys(en).sort());
  });
  it("no translation is empty", () => {
    for (const k of keys(bn)) {
      const value = k.split(".").reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], bn);
      expect(String(value).trim(), k).not.toBe("");
    }
  });
  it("placeholders match between languages", () => {
    const vars = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
    for (const k of keys(en)) {
      const get = (o: object) => k.split(".").reduce<unknown>((x, p) => (x as Record<string, unknown>)[p], o) as string;
      expect(vars(get(bn)), k).toEqual(vars(get(en)));
    }
  });
});

describe("safeNext (open-redirect protection)", () => {
  it.each([
    ["/app/users", "/app/users"],
    [null, "/"],
    ["https://evil.example", "/"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["javascript:alert(1)", "/"],
  ])("%s -> %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});

describe("branding colours", () => {
  it("converts hex to an RGB triplet and falls back on bad input", () => {
    expect(hexToRgbTriplet("#18263D", "0 0 0")).toBe("24 38 61");
    expect(hexToRgbTriplet("red", "1 2 3")).toBe("1 2 3");
  });
  it("computes WCAG contrast", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 0);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
  });
  it("picks readable text for BTCCI navy and gold", () => {
    expect(contrastText("#18263D")).toBe("#FFFFFF");
    expect(contrastRatio("#18263D", contrastText("#18263D"))).toBeGreaterThan(4.5);
  });
  it("BTCCI gold cannot carry small text at WCAG AA, so buttons use a darker shade", () => {
    expect(contrastRatio("#9B742C", contrastText("#9B742C"))).toBeLessThan(4.5);
    const shade = accessibleShade("#9B742C");
    expect(shade).not.toBe("#9B742C");
    expect(contrastRatio(shade, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
  it("leaves colours that already pass unchanged", () => {
    expect(accessibleShade("#18263D")).toBe("#18263D");
  });
});

describe("toFriendlyError", () => {
  it("maps database permission errors", () => {
    expect(toFriendlyError({ code: "42501", message: "permission denied: audit.read" }).kind).toBe("forbidden");
  });
  it("detects MFA step-up", () => {
    expect(toFriendlyError({ code: "42501", message: "multi-factor authentication required for access.roles.assign" }).kind).toBe("mfa_required");
  });
  it("hides very long internal messages", () => {
    expect(toFriendlyError({ code: "XX000", message: "x".repeat(400) }).message).toBe("Something went wrong.");
  });
  it("recognises network failures", () => {
    expect(toFriendlyError(new TypeError("Failed to fetch")).kind).toBe("network");
  });
});

describe("decodeClaims", () => {
  it("reads claims from a JWT payload, including non-ASCII", () => {
    const payload = btoa(unescape(encodeURIComponent(JSON.stringify({ active_tenant_id: "t1", aal: "aal2", name: "বাংলা" }))))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(decodeClaims(`h.${payload}.s`)).toMatchObject({ active_tenant_id: "t1", aal: "aal2" });
  });
  it("returns an empty object for garbage", () => {
    expect(decodeClaims("not-a-jwt")).toEqual({});
    expect(decodeClaims(undefined)).toEqual({});
  });
});

describe("navigation", () => {
  it("shows only what the permissions allow", () => {
    const groups = visibleTenantNav(tenantNavigation, (p) => p === "audit.read", () => true);
    const items = groups.flatMap((g) => g.items.map((i) => i.to));
    expect(items).toContain("/app");
    expect(items).toContain("/app/audit");
    expect(items).not.toContain("/app/users");
    expect(items).not.toContain("/app/settings");
  });
  it("drops empty groups", () => {
    const groups = visibleTenantNav(tenantNavigation, () => false, () => true);
    expect(groups.every((g) => g.items.length > 0)).toBe(true);
  });
});

describe("tenant cache keys", () => {
  it("are partitioned by tenant", () => {
    expect(tenantKey("a", "roles")).not.toEqual(tenantKey("b", "roles"));
    expect(tenantKey("a", "roles")[0]).toBe("tenant");
  });
});

describe("tenant slugs and lifecycle contract", () => {
  it("suggests a valid slug from a name", () => {
    expect(suggestSlug("Bangladesh Thai Chamber of Commerce & Industry")).toBe("bangladesh-thai-chamber-of-commerce-indu");
    expect(suggestSlug("  BTCCI  ")).toBe("btcci");
    expect(suggestSlug("Bangladesh Thai Chamber of Commerce & Industry")).toMatch(/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/);
  });
  it("never allows leaving the archived state", () => {
    expect(TENANT_TRANSITIONS.archived).toEqual([]);
    expect(TENANT_TRANSITIONS.trial).not.toContain("archived");
  });
});
