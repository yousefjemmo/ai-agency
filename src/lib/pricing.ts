import type { Pricing } from "./settings";

export function formatEur(n: number) {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(n);
}

/** How the amounts should be read, based on the VAT setting. */
export function vatExplanation(p: Pricing): string {
  switch (p.vatMode) {
    case "kleinunternehmer":
      return "No VAT charged (Kleinunternehmerregelung, §19 UStG).";
    case "net_plus_vat":
      return `Prices are net. ${p.vatRate}% VAT is added on top.`;
    default:
      return `VAT status not decided yet: gross amounts include ${p.vatRate}% VAT in case it applies.`;
  }
}

/** One-time total for base price + selected one-time add-ons, as a min–max range. */
export function oneTimeRange(p: Pricing, selected: { id: string; qty?: number }[]) {
  let min = p.basePrice;
  let max = p.basePrice;
  for (const sel of selected) {
    const a = p.addons.find((x) => x.id === sel.id);
    if (!a || a.unit === "per month") continue;
    const qty = a.unit === "each" ? Math.max(1, sel.qty ?? 1) : 1;
    min += a.price * qty;
    max += (a.priceMax ?? a.price) * qty;
  }
  const gross = (n: number) => Math.round(n * (1 + p.vatRate / 100) * 100) / 100;
  const showGross = p.vatMode !== "kleinunternehmer";
  return { min, max, grossMin: showGross ? gross(min) : null, grossMax: showGross ? gross(max) : null };
}
