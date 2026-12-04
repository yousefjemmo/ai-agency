import { describe, expect, it } from "vitest";
import { classifyWebsite, parseGermanAddress, rowToCandidate } from "@/lib/scraper";

describe("turning Google Maps results into leads", () => {
  it("tells real websites from social or directory pages", () => {
    expect(classifyWebsite("")).toBe("none");
    expect(classifyWebsite(undefined)).toBe("none");
    expect(classifyWebsite("https://www.facebook.com/SushiAsia")).toBe("social_only");
    expect(classifyWebsite("instagram.com/salon")).toBe("social_only");
    expect(classifyWebsite("https://www.tripadvisor.de/Restaurant_Review")).toBe("social_only");
    expect(classifyWebsite("sushibendorf.com")).toBe("own");
    expect(classifyWebsite("https://friseur-mueller.de/")).toBe("own");
  });

  it("splits German addresses", () => {
    expect(parseGermanAddress("Koblenz-Olper-Straße 83, 56170 Bendorf-Sayn")).toEqual({
      street: "Koblenz-Olper-Straße 83", postalCode: "56170", city: "Bendorf-Sayn",
    });
    expect(parseGermanAddress("Hauptstr. 1, 45127 Essen, Deutschland").postalCode).toBe("45127");
    expect(parseGermanAddress("Somewhere without postcode")).toEqual({ street: "Somewhere without postcode", postalCode: null, city: null });
  });

  it("keeps businesses without a website and drops the rest", () => {
    const base = { title: "Friseur Aylin", category: "Friseursalon", address: "Hauptstr. 1, 45127 Essen",
      phone: "0201 123", review_rating: "4.7", review_count: "96", link: "https://maps.google.com/?cid=1", status: "Geöffnet" };
    expect(rowToCandidate({ ...base, website: "" })).toMatchObject({ name: "Friseur Aylin", websiteKind: "none", rating: 4.7, reviewCount: 96, city: "Essen" });
    expect(rowToCandidate({ ...base, website: "https://facebook.com/aylin" })?.websiteKind).toBe("social_only");
    expect(rowToCandidate({ ...base, website: "https://aylin-friseur.de" })).toBeNull();
    expect(rowToCandidate({ ...base, website: "", status: "Dauerhaft geschlossen" })).toBeNull();
    expect(rowToCandidate({ ...base, title: "" })).toBeNull();
    expect(rowToCandidate({ ...base, website: "", link: "javascript:alert(1)" })?.mapsUrl).toBeNull();
  });
});
