// Talks to the Google Maps Scraper Kit engine (v2.3.2, MIT licence), which runs as its own
// container ("scraper" in docker-compose.yml). The engine only answers requests whose Host is
// localhost, so we send that header. Nothing from the kit's code is copied into this project.
import http from "node:http";
import { dedupeKey } from "./businesses";

export class ScraperError extends Error {}

function baseUrl() {
  return new URL(process.env.SCRAPER_URL || "http://scraper:8080");
}

/** One HTTP request to the engine. */
export function engineRequest(method: string, path: string, body?: unknown, timeoutMs = 30_000): Promise<{ status: number; text: string }> {
  const url = baseUrl();
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: url.hostname,
      port: url.port || 80,
      path,
      method,
      timeout: timeoutMs,
      headers: {
        Host: `localhost:${url.port || 80}`,
        Accept: "application/json",
        ...(payload ? { "Content-Type": "application/json", "Content-Length": payload.length } : {}),
        ...(process.env.SCRAPER_API_KEY ? { "X-API-Key": process.env.SCRAPER_API_KEY } : {}),
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("timeout", () => req.destroy(new ScraperError("The scraper did not answer in time.")));
    req.on("error", (e) => reject(new ScraperError(
      `The scraper is not reachable (${(e as NodeJS.ErrnoException).code ?? e.message}). Is the "scraper" container running?`)));
    if (payload) req.write(payload);
    req.end();
  });
}

export async function findCity(name: string): Promise<{ label: string; lat: string; lon: string } | null> {
  const r = await engineRequest("GET", `/api/v1/cities?q=${encodeURIComponent(name.slice(0, 100))}`);
  if (r.status !== 200) return null;
  const list = JSON.parse(r.text) as { label: string; lat: number | string; lon: number | string; country?: string }[] | null;
  if (!list?.length) return null;
  const pick = list.find((c) => (c.country ?? "").toLowerCase() === "de") ?? list[0];
  return { label: pick.label, lat: String(pick.lat), lon: String(pick.lon) };
}

/** With lat/lon the map is centred there; without, Google places the search by the keyword ("Friseur in Bendorf"). */
export async function createSearchJob(o: { keyword: string; lat?: string; lon?: string; depth: number; name: string }) {
  const r = await engineRequest("POST", "/api/v1/jobs", {
    name: o.name.slice(0, 190),
    keywords: [o.keyword],
    lang: "de",
    country: "de",
    ...(o.lat && o.lon ? { lat: o.lat, lon: o.lon } : {}),
    depth: o.depth,
    max_time: 600,
    // Data minimisation: no emails, no social profiles, no reviews.
    email: false,
    socials: false,
    reviews_max: 0,
  });
  if (r.status !== 201) throw new ScraperError(`The scraper refused the search (${r.status}): ${r.text.slice(0, 200)}`);
  return (JSON.parse(r.text) as { id: string }).id;
}

export async function jobStatus(id: string) {
  const r = await engineRequest("GET", `/api/v1/jobs/${id}`);
  if (r.status === 404) throw new ScraperError("The scraper no longer knows this search.");
  if (r.status !== 200) throw new ScraperError(`Scraper error ${r.status}`);
  const j = JSON.parse(r.text) as { Status: string; Error?: string; Progress?: { places?: number; percent?: number; stage?: string } };
  return { status: j.Status, error: j.Error || null, places: j.Progress?.places ?? 0, percent: j.Progress?.percent ?? 0 };
}

export async function jobRows(id: string): Promise<Record<string, string>[]> {
  const r = await engineRequest("GET", `/api/v1/jobs/${id}/download?format=json`, undefined, 60_000);
  if (r.status !== 200) throw new ScraperError(`Could not download the results (${r.status}).`);
  return (JSON.parse(r.text) as Record<string, string>[] | null) ?? [];
}

// ---------------------------------------------------------------------------
// Turning scraper rows into leads
// ---------------------------------------------------------------------------
const SOCIAL_OR_DIRECTORY = [
  "facebook.com", "instagram.com", "tiktok.com", "linkedin.com", "x.com", "twitter.com", "youtube.com",
  "wa.me", "whatsapp.com", "linktr.ee", "gelbeseiten.de", "dasoertliche.de", "yelp.", "tripadvisor.",
  "lieferando.de", "ubereats.com", "wolt.com", "treatwell.", "booksy.com", "google.com", "business.site",
  "pages.dev", "speisekarte.de", "11880.com", "meinestadt.de",
];

/** "none" = no website, "social_only" = only a social/directory page, "own" = a real website (not a lead). */
export function classifyWebsite(raw: string | undefined | null): "none" | "social_only" | "own" {
  const w = (raw ?? "").trim().toLowerCase();
  if (!w) return "none";
  let host = w;
  try { host = new URL(w.startsWith("http") ? w : `https://${w}`).hostname; } catch { /* keep raw */ }
  host = host.replace(/^www\./, "");
  return SOCIAL_OR_DIRECTORY.some((d) => host === d || host.endsWith(`.${d}`) || (d.endsWith(".") && host.includes(d)))
    ? "social_only" : "own";
}

/** Splits "Koblenz-Olper-Straße 83, 56170 Bendorf-Sayn" into street, postal code and city. */
export function parseGermanAddress(address: string | null | undefined) {
  const a = (address ?? "").replace(/,?\s*(Deutschland|Germany)\s*$/i, "").trim();
  const m = a.match(/^(.*?),?\s*(\d{5})\s+([^,]+)$/);
  if (!m) return { street: a || null, postalCode: null, city: null };
  return { street: m[1].replace(/,\s*$/, "").trim() || null, postalCode: m[2], city: m[3].trim() };
}

const CLOSED = /permanently closed|dauerhaft geschlossen|vorübergehend geschlossen|temporarily closed/i;

export type LeadCandidate = {
  name: string; category: string | null; address: string | null; postalCode: string | null; city: string | null;
  phone: string | null; mapsUrl: string | null; rating: number | null; reviewCount: number | null;
  website: string | null; websiteKind: "none" | "social_only"; openingHours: string | null; placeId: string | null;
  dedupeKey: string;
};

export function rowToCandidate(row: Record<string, string>): LeadCandidate | null {
  const name = (row.title ?? "").trim();
  if (!name) return null;
  if (CLOSED.test(row.status ?? "")) return null;
  const kind = classifyWebsite(row.website);
  if (kind === "own") return null;
  const { street, postalCode, city } = parseGermanAddress(row.address);
  const num = (v?: string) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && v !== "" ? n : null; };
  const rating = num(row.review_rating);
  return {
    name: name.slice(0, 200),
    category: row.category?.trim() || null,
    address: street,
    postalCode,
    city,
    phone: row.phone?.trim() || null,
    mapsUrl: /^https?:\/\//.test(row.link ?? "") ? row.link : null,
    rating: rating !== null && rating >= 0 && rating <= 5 ? rating : null,
    reviewCount: num(row.review_count) !== null ? Math.max(0, Math.round(num(row.review_count)!)) : null,
    website: kind === "social_only" ? row.website.trim() : null,
    websiteKind: kind,
    openingHours: row.open_hours?.trim()?.slice(0, 1000) || null,
    placeId: row.place_id?.trim() || null,
    dedupeKey: dedupeKey(name, postalCode, city),
  };
}
