import { z } from "zod";
import type { Sql } from "./db";

export const brandingSchema = z.object({
  agencyName: z.string().trim().min(1).max(100),
  logoText: z.string().trim().max(4),
  email: z.string().trim().max(200),
  phone: z.string().trim().max(50),
  website: z.string().trim().max(200),
});
export type Branding = z.infer<typeof brandingSchema>;

export const addonSchema = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(100),
  price: z.number().min(0),
  priceMax: z.number().min(0).nullable(),
  unit: z.enum(["one-time", "each", "per month"]),
});
export type Addon = z.infer<typeof addonSchema>;

export const pricingSchema = z.object({
  basePrice: z.number().min(0),
  vatMode: z.enum(["undecided", "net_plus_vat", "kleinunternehmer"]),
  vatRate: z.number().min(0).max(100),
  addons: z.array(addonSchema).max(50),
});
export type Pricing = z.infer<typeof pricingSchema>;

export async function getBranding(sql: Sql): Promise<Branding> {
  const [r] = await sql`SELECT value FROM settings WHERE key = 'branding'`;
  return brandingSchema.parse(r.value);
}

export async function getPricing(sql: Sql): Promise<Pricing> {
  const [r] = await sql`SELECT value FROM settings WHERE key = 'pricing'`;
  return pricingSchema.parse(r.value);
}

export async function saveSetting(sql: Sql, key: "branding" | "pricing", value: Branding | Pricing) {
  await sql`
    INSERT INTO settings (key, value) VALUES (${key}, ${sql.json(value as never)})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}
