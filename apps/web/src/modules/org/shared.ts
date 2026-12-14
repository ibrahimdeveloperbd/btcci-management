import type { Tone } from "@/ui/primitives";

export function statusTone(status: string): Tone {
  switch (status) {
    case "active": return "green";
    case "trial": case "grace": case "invited": return "blue";
    case "past_due": case "suspended": return "amber";
    case "cancelled": case "archived": case "left": return "red";
    default: return "gray";
  }
}

export function localized(name: Record<string, string> | null | undefined, locale: string): string {
  if (!name) return "";
  return name[locale] ?? name.en ?? Object.values(name)[0] ?? "";
}
