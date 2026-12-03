import { z } from "zod";
import type { Sql } from "./db";
import { logEvent } from "./events";
import { sendMessage } from "./messages";

const optionalText = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .transform((v) => (v ? v : null));

const optionalNumber = (schema: z.ZodNumber) =>
  z
    .union([z.string(), z.number()])
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "") return null;
      const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
      const parsed = schema.safeParse(n);
      if (!parsed.success) {
        ctx.addIssue({ code: "custom", message: parsed.error.issues[0]?.message ?? "Invalid number" });
        return z.NEVER;
      }
      return parsed.data;
    });

export const businessInputSchema = z.object({
  name: z.string().trim().min(2, "Business name is required").max(200),
  category: optionalText,
  city: optionalText,
  postalCode: optionalText,
  address: optionalText,
  mapsUrl: optionalText.refine((v) => v === null || /^https?:\/\//i.test(v), "Maps link must start with http(s)://"),
  phone: optionalText,
  email: optionalText.refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Email looks invalid"),
  openingHours: optionalText,
  rating: optionalNumber(z.number().min(0, "Rating must be 0–5").max(5, "Rating must be 0–5")),
  reviewCount: optionalNumber(z.number().int("Review count must be a whole number").min(0)),
  listedWebsite: optionalText,
  ownerNotes: z
    .string()
    .trim()
    .max(10000, "Notes can be at most 10,000 characters")
    .optional()
    .transform((v) => (v ? v : null)),
});
export type BusinessInput = z.infer<typeof businessInputSchema>;

/** Normalises name + location so the same business can't be added twice. */
export function dedupeKey(name: string, postalCode: string | null, city: string | null): string {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .replace(/\b(gmbh|ug|e\.?k\.?|inh\.?|inhaber(in)?|ohg|kg|gbr)\b/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const place = postalCode?.trim() || (city ? norm(city) : "");
  return `${norm(name)}|${place}`;
}

export type CreateBusinessResult =
  | { ok: true; businessId: string; projectId: string }
  | { ok: false; duplicateOf: { businessId: string; projectId: string | null; name: string } };

export async function createBusinessWithProject(sql: Sql, input: BusinessInput): Promise<CreateBusinessResult> {
  const key = dedupeKey(input.name, input.postalCode, input.city);
  return sql.begin(async (tx) => {
    const existing = await tx`
      SELECT b.id, b.name, (SELECT p.id FROM projects p WHERE p.business_id = b.id ORDER BY p.created_at LIMIT 1) AS project_id
      FROM businesses b WHERE b.dedupe_key = ${key}`;
    if (existing.length) {
      return {
        ok: false as const,
        duplicateOf: { businessId: existing[0].id, projectId: existing[0].project_id, name: existing[0].name },
      };
    }
    const [b] = await tx`
      INSERT INTO businesses (name, category, city, postal_code, address, maps_url, phone, email,
                              opening_hours, rating, review_count, owner_notes, listed_website, dedupe_key)
      VALUES (${input.name}, ${input.category}, ${input.city}, ${input.postalCode}, ${input.address},
              ${input.mapsUrl}, ${input.phone}, ${input.email}, ${input.openingHours}, ${input.rating},
              ${input.reviewCount}, ${input.ownerNotes}, ${input.listedWebsite}, ${key})
      RETURNING id`;
    const title = [input.name, input.city].filter(Boolean).join(", ");
    const [p] = await tx`INSERT INTO projects (business_id, title) VALUES (${b.id}, ${title}) RETURNING id`;
    await sendMessage(tx, {
      from: "owner",
      to: "ceo",
      kind: "chat",
      projectId: p.id,
      body: `New business posted: ${title}${input.category ? ` (${input.category})` : ""}. Please start a project.`,
    });
    await logEvent(tx, { actor: "owner", type: "business_posted", projectId: p.id, payload: { name: input.name } });
    return { ok: true as const, businessId: b.id, projectId: p.id };
  });
}

export async function updateBusiness(sql: Sql, businessId: string, input: BusinessInput) {
  const key = dedupeKey(input.name, input.postalCode, input.city);
  const clash = await sql`SELECT id FROM businesses WHERE dedupe_key = ${key} AND id <> ${businessId}`;
  if (clash.length) throw new Error("Another business with the same name and location already exists.");
  await sql`
    UPDATE businesses SET
      name = ${input.name}, category = ${input.category}, city = ${input.city}, postal_code = ${input.postalCode},
      address = ${input.address}, maps_url = ${input.mapsUrl}, phone = ${input.phone}, email = ${input.email},
      opening_hours = ${input.openingHours}, rating = ${input.rating}, review_count = ${input.reviewCount},
      owner_notes = ${input.ownerNotes}, listed_website = ${input.listedWebsite}, dedupe_key = ${key}, updated_at = now()
    WHERE id = ${businessId}`;
}
