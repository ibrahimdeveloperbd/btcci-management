import type { Tone } from "@/ui/primitives";

export function statusTone(status: string): Tone {
  switch (status) {
    case "active": return "green";
    case "trial": case "grace": case "provisioning": return "blue";
    case "past_due": case "suspended": return "amber";
    case "cancelled": case "archived": return "red";
    default: return "gray";
  }
}
