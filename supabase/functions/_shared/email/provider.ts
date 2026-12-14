// Email provider adapter. Business code depends on EmailProvider only, so the
// provider can be replaced without touching callers.
//
// "accepted" means the provider took the message. It is never reported as
// "delivered": delivery is only known from provider webhooks.

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  tags?: Record<string, string>;
}

export interface ProviderAccepted {
  provider: string;
  providerMessageId: string;
  status: "accepted";
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage, idempotencyKey: string): Promise<ProviderAccepted>;
}

export class ProviderError extends Error {
  constructor(message: string, public readonly retryable: boolean, public readonly httpStatus?: number) {
    super(message);
  }
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export class ResendEmailProvider implements EmailProvider {
  readonly name = "resend";
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly endpoint = "https://api.resend.com/emails",
  ) {
    if (!apiKey) throw new Error("Resend API key is required");
    if (!from) throw new Error("Sender address is required");
  }

  async send(message: EmailMessage, idempotencyKey: string): Promise<ProviderAccepted> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
          reply_to: message.replyTo,
          tags: message.tags
            ? Object.entries(message.tags).map(([name, value]) => ({ name, value }))
            : undefined,
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      throw new ProviderError(`Could not reach Resend: ${e instanceof Error ? e.message : e}`, true);
    }
    const body = await res.json().catch(() => ({})) as { id?: string; message?: string };
    if (!res.ok || !body.id) {
      const retryable = res.status === 429 || res.status >= 500;
      throw new ProviderError(`Resend rejected the message (${res.status}): ${body.message ?? "no details"}`, retryable, res.status);
    }
    return { provider: this.name, providerMessageId: body.id, status: "accepted" };
  }
}

/** Returns the configured provider, or null when email is not configured. */
export function emailProviderFromEnv(fetchImpl: FetchLike = fetch): EmailProvider | null {
  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");
  if (!key || !from) return null;
  return new ResendEmailProvider(key, from, fetchImpl);
}
