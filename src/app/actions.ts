"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  createSession, destroySession, hashPassword, ownerExists, requireOwner, validatePasswordStrength, verifyPassword,
} from "@/lib/auth";
import { businessInputSchema, createBusinessWithProject, updateBusiness } from "@/lib/businesses";
import { sendMessage } from "@/lib/messages";
import { ApprovalError, authorizeActionGate, decide, rejectOpportunity } from "@/lib/approvals";
import { brandingSchema, getPricing, pricingSchema, saveSetting } from "@/lib/settings";
import { logEvent } from "@/lib/events";

const str = (fd: FormData, k: string) => (fd.get(k) ?? "").toString();
const withMsg = (path: string, key: "error" | "ok", msg: string) =>
  `${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(msg)}`;
const uuid = z.string().uuid();

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------
let failedLogins = 0;

export async function setupOwnerAction(fd: FormData) {
  const sql = db();
  if (await ownerExists(sql)) redirect("/login");
  const pw = str(fd, "password");
  const problem = validatePasswordStrength(pw);
  if (problem) redirect(withMsg("/login", "error", problem));
  if (pw !== str(fd, "confirm")) redirect(withMsg("/login", "error", "The passwords do not match."));
  await sql`INSERT INTO owner_account (id, password_hash) VALUES (1, ${await hashPassword(pw)}) ON CONFLICT DO NOTHING`;
  await createSession(sql);
  redirect("/");
}

export async function loginAction(fd: FormData) {
  const sql = db();
  const [owner] = await sql`SELECT password_hash FROM owner_account WHERE id = 1`;
  if (!owner) redirect("/login");
  // Slow down repeated wrong guesses.
  if (failedLogins > 3) await new Promise((r) => setTimeout(r, Math.min(failedLogins * 500, 5000)));
  if (!(await verifyPassword(str(fd, "password"), owner.password_hash))) {
    failedLogins++;
    redirect(withMsg("/login", "error", "Wrong password."));
  }
  failedLogins = 0;
  await createSession(sql);
  redirect("/");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

// ---------------------------------------------------------------------------
// CEO chat and business intake
// ---------------------------------------------------------------------------
export async function sendToCeoAction(fd: FormData) {
  await requireOwner();
  const body = str(fd, "body").trim();
  if (!body) redirect("/ceo");
  if (body.length > 5000) redirect(withMsg("/ceo", "error", "Message is too long (max 5000 characters)."));
  await sendMessage(db(), { from: "owner", to: "ceo", body });
  revalidatePath("/ceo");
  redirect("/ceo");
}

function businessFromForm(fd: FormData) {
  return businessInputSchema.safeParse({
    name: str(fd, "name"),
    category: str(fd, "category"),
    city: str(fd, "city"),
    postalCode: str(fd, "postalCode"),
    address: str(fd, "address"),
    mapsUrl: str(fd, "mapsUrl"),
    phone: str(fd, "phone"),
    email: str(fd, "email"),
    openingHours: str(fd, "openingHours"),
    rating: str(fd, "rating"),
    reviewCount: str(fd, "reviewCount"),
    ownerNotes: str(fd, "ownerNotes"),
  });
}

export async function postBusinessAction(fd: FormData) {
  await requireOwner();
  const parsed = businessFromForm(fd);
  if (!parsed.success) redirect(withMsg("/ceo", "error", parsed.error.issues[0]?.message ?? "Invalid input"));
  const result = await createBusinessWithProject(db(), parsed.data);
  if (!result.ok) {
    const msg = `"${result.duplicateOf.name}" is already in the database. This is the existing project.`;
    redirect(withMsg(result.duplicateOf.projectId ? `/projects/${result.duplicateOf.projectId}` : "/ceo", "error", msg));
  }
  revalidatePath("/", "layout");
  redirect(withMsg("/ceo", "ok", `${parsed.data.name} was handed to the CEO.`));
}

export async function updateBusinessAction(fd: FormData) {
  await requireOwner();
  const businessId = uuid.parse(str(fd, "businessId"));
  const projectId = uuid.parse(str(fd, "projectId"));
  const back = `/projects/${projectId}`;
  const parsed = businessFromForm(fd);
  if (!parsed.success) redirect(withMsg(back, "error", parsed.error.issues[0]?.message ?? "Invalid input"));
  try {
    await updateBusiness(db(), businessId, parsed.data);
    await logEvent(db(), { actor: "owner", type: "business_updated", projectId });
  } catch (e) {
    redirect(withMsg(back, "error", (e as Error).message));
  }
  revalidatePath(back);
  redirect(withMsg(back, "ok", "Business details saved."));
}

// ---------------------------------------------------------------------------
// Approvals
// ---------------------------------------------------------------------------
export async function decideAction(fd: FormData) {
  await requireOwner();
  const back = str(fd, "back") || "/approvals";
  const decision = z.enum(["approved", "rejected", "changes_requested"]).parse(str(fd, "decision"));
  try {
    await decide(db(), { requestId: uuid.parse(str(fd, "requestId")), decision, comment: str(fd, "comment") });
  } catch (e) {
    if (e instanceof ApprovalError) redirect(withMsg(back, "error", e.message));
    throw e;
  }
  revalidatePath("/", "layout");
  redirect(withMsg(back, "ok", "Decision recorded."));
}

export async function rejectBusinessAction(fd: FormData) {
  await requireOwner();
  const projectId = uuid.parse(str(fd, "projectId"));
  await rejectOpportunity(db(), projectId, str(fd, "comment"));
  revalidatePath("/", "layout");
  redirect(withMsg(`/projects/${projectId}`, "ok", "Business rejected. All work on it has stopped."));
}

export async function authorizeGateAction(fd: FormData) {
  await requireOwner();
  const projectId = uuid.parse(str(fd, "projectId"));
  const gate = z.enum(["build_website", "publish_website"]).parse(str(fd, "gate"));
  const back = `/projects/${projectId}`;
  if (str(fd, "confirm") !== "yes") redirect(withMsg(back, "error", "Tick the confirmation box first."));
  try {
    await authorizeActionGate(db(), projectId, gate, str(fd, "comment"));
  } catch (e) {
    if (e instanceof ApprovalError) redirect(withMsg(back, "error", e.message));
    throw e;
  }
  revalidatePath("/", "layout");
  redirect(withMsg(back, "ok", "Authorization recorded."));
}

export async function updateDealAction(fd: FormData) {
  await requireOwner();
  const projectId = uuid.parse(str(fd, "projectId"));
  const back = `/projects/${projectId}`;
  const dealStatus = z.enum(["open", "won", "lost"]).parse(str(fd, "dealStatus"));
  const raw = str(fd, "agreedPrice").replace(",", ".").trim();
  const price = raw === "" ? null : Number(raw);
  if (price !== null && (!Number.isFinite(price) || price < 0)) redirect(withMsg(back, "error", "Enter a valid price."));
  await db()`UPDATE projects SET deal_status = ${dealStatus}, agreed_price = ${price}, updated_at = now() WHERE id = ${projectId}`;
  await logEvent(db(), { actor: "owner", type: "deal_updated", projectId, payload: { dealStatus, price } });
  revalidatePath("/", "layout");
  redirect(withMsg(back, "ok", "Deal status saved."));
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export async function saveBrandingAction(fd: FormData) {
  await requireOwner();
  const parsed = brandingSchema.safeParse({
    agencyName: str(fd, "agencyName"),
    logoText: str(fd, "logoText"),
    email: str(fd, "email"),
    phone: str(fd, "phone"),
    website: str(fd, "website"),
  });
  if (!parsed.success) redirect(withMsg("/settings", "error", parsed.error.issues[0]?.message ?? "Invalid input"));
  await saveSetting(db(), "branding", parsed.data);
  await logEvent(db(), { actor: "owner", type: "settings_updated", payload: { key: "branding" } });
  revalidatePath("/settings");
  redirect(withMsg("/settings", "ok", "Branding saved."));
}

export async function savePricingAction(fd: FormData) {
  await requireOwner();
  const current = await getPricing(db());
  const num = (k: string) => Number(str(fd, k).replace(",", "."));
  const ids = fd.getAll("addonId").map(String);
  const addons = ids
    .map((id, i) => ({
      id: id || `addon_${Date.now()}_${i}`,
      name: String(fd.getAll("addonName")[i] ?? "").trim(),
      price: Number(String(fd.getAll("addonPrice")[i] ?? "").replace(",", ".")),
      priceMax: (() => {
        const v = String(fd.getAll("addonPriceMax")[i] ?? "").replace(",", ".").trim();
        return v === "" ? null : Number(v);
      })(),
      unit: String(fd.getAll("addonUnit")[i] ?? "one-time"),
      remove: fd.getAll("addonRemove").map(String).includes(id),
    }))
    .filter((a) => !a.remove && a.name !== "")
    .map(({ remove: _r, ...a }) => a);
  const parsed = pricingSchema.safeParse({
    basePrice: num("basePrice"),
    vatMode: str(fd, "vatMode") || current.vatMode,
    vatRate: num("vatRate"),
    addons,
  });
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    redirect(withMsg("/settings", "error", `${i?.path.join(".")}: ${i?.message}`));
  }
  await saveSetting(db(), "pricing", parsed.data);
  await logEvent(db(), { actor: "owner", type: "settings_updated", payload: { key: "pricing" } });
  revalidatePath("/settings");
  redirect(withMsg("/settings", "ok", "Pricing saved."));
}
