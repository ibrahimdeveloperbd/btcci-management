// Request schemas. The database re-validates everything; these give fast,
// clear errors and keep unexpected fields out.
import { z } from "npm:zod@4.6.7";
import { AppError } from "./http.ts";

export const slugSchema = z.string().trim().toLowerCase()
  .regex(/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/, "Use 1-40 lowercase letters, digits or hyphens.");

export const emailSchema = z.string().trim().toLowerCase().email().max(254);

export const provisionTenantSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(2).max(200),
  legal_name: z.string().trim().max(300).optional().nullable(),
  owner_email: emailSchema,
  plan_key: z.string().trim().min(1).max(40),
  template_key: z.string().trim().min(1).max(60).default("chamber_of_commerce"),
  initial_status: z.enum(["trial", "active"]).default("trial"),
  default_locale: z.enum(["en", "bn"]).default("en"),
  timezone: z.string().trim().min(3).max(64).default("Asia/Dhaka"),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default("BDT"),
  idempotency_key: z.string().trim().min(8).max(100),
}).strict();

export const inviteUserSchema = z.object({
  email: emailSchema,
  role_keys: z.array(z.string().regex(/^[a-z][a-z0-9_]{1,40}$/)).min(1).max(20),
}).strict();

export const reissueOwnerSchema = z.object({
  tenant_id: z.string().uuid(),
  owner_email: emailSchema,
}).strict();

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(400, "invalid_input", "Some fields are invalid.", {
      fields: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return result.data;
}
