// Built-in system emails (Phase 1). Tenant-editable templates arrive with the
// template engine in Phase 2. All interpolated values are HTML-escaped.

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export type Locale = "en" | "bn";

export interface InvitationEmailInput {
  organizationName: string;
  inviteUrl: string;
  roleLabels: string[];
  expiresAt: string; // ISO timestamp
  locale: Locale;
  primaryColor?: string;
}

const copy = {
  en: {
    subject: (org: string) => `You're invited to ${org}`,
    heading: (org: string) => `Join ${org}`,
    body: "You have been invited to the organization's management workspace.",
    roles: "Your role",
    button: "Accept invitation",
    expires: (d: string) => `This invitation expires on ${d}.`,
    ignore: "If you were not expecting this email, you can ignore it.",
  },
  bn: {
    subject: (org: string) => `${org}-এ যোগ দেওয়ার আমন্ত্রণ`,
    heading: (org: string) => `${org}-এ যোগ দিন`,
    body: "আপনাকে প্রতিষ্ঠানের ব্যবস্থাপনা ওয়ার্কস্পেসে আমন্ত্রণ জানানো হয়েছে।",
    roles: "আপনার ভূমিকা",
    button: "আমন্ত্রণ গ্রহণ করুন",
    expires: (d: string) => `এই আমন্ত্রণের মেয়াদ শেষ হবে ${d}।`,
    ignore: "আপনি যদি এই ইমেইল আশা না করে থাকেন, তবে এটি উপেক্ষা করতে পারেন।",
  },
} as const;

export function invitationEmail(input: InvitationEmailInput): { subject: string; html: string; text: string } {
  if (!/^https:\/\/|^http:\/\/localhost(:\d+)?\//.test(input.inviteUrl)) {
    throw new Error("Invitation URL must be https (or localhost in development)");
  }
  const t = copy[input.locale] ?? copy.en;
  const color = /^#[0-9A-Fa-f]{6}$/.test(input.primaryColor ?? "") ? input.primaryColor! : "#1F2A44";
  const org = escapeHtml(input.organizationName);
  const date = new Date(input.expiresAt).toLocaleDateString(input.locale === "bn" ? "bn-BD" : "en-GB", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka",
  });
  const roles = input.roleLabels.map(escapeHtml).join(", ");
  const url = escapeHtml(input.inviteUrl);

  const html = `<!doctype html><html lang="${input.locale}"><body style="margin:0;background:#f5f6f8;font-family:Arial,'Noto Sans Bengali',sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;overflow:hidden">
<tr><td style="background:${color};padding:20px 28px;color:#ffffff;font-size:18px;font-weight:bold">${org}</td></tr>
<tr><td style="padding:28px">
<h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(t.heading(input.organizationName))}</h1>
<p style="margin:0 0 12px;line-height:1.5">${escapeHtml(t.body)}</p>
<p style="margin:0 0 20px;line-height:1.5"><strong>${escapeHtml(t.roles)}:</strong> ${roles}</p>
<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:${color};color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold">${escapeHtml(t.button)}</a></p>
<p style="margin:0 0 8px;font-size:13px;color:#6b7280">${escapeHtml(t.expires(date))}</p>
<p style="margin:0;font-size:13px;color:#6b7280">${escapeHtml(t.ignore)}</p>
</td></tr></table></td></tr></table></body></html>`;

  const text = [
    t.heading(input.organizationName),
    "",
    t.body,
    `${t.roles}: ${input.roleLabels.join(", ")}`,
    "",
    `${t.button}: ${input.inviteUrl}`,
    "",
    t.expires(date),
    t.ignore,
  ].join("\n");

  return { subject: t.subject(input.organizationName), html, text };
}
