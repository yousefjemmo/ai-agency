import { db } from "@/lib/db";
import { getBranding, getPricing } from "@/lib/settings";
import { formatEur, vatExplanation } from "@/lib/pricing";
import { saveBrandingAction, savePricingAction } from "../../actions";
import { Flash, type FlashParams } from "@/components/Flash";
import { PageHeader } from "@/components/ui";

export default async function SettingsPage({ searchParams }: { searchParams: FlashParams }) {
  const { error, ok } = await searchParams;
  const sql = db();
  const [branding, pricing] = await Promise.all([getBranding(sql), getPricing(sql)]);
  const rows = [...pricing.addons, { id: "", name: "", price: 0, priceMax: null, unit: "one-time" as const }];

  return (
    <>
      <PageHeader title="Settings" subtitle="Changes apply to new work. Existing PDFs and notes stay as they were." />
      <Flash error={error} ok={ok} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="card p-5">
          <h2 className="font-semibold">PDF branding</h2>
          <p className="mb-4 mt-1 text-sm text-muted">Shown on the cover and footer of every PDF proposal. Placeholder for now.</p>
          <form action={saveBrandingAction} className="space-y-3">
            <div>
              <label className="label" htmlFor="agencyName">Agency name</label>
              <input className="input" id="agencyName" name="agencyName" defaultValue={branding.agencyName} required />
            </div>
            <div>
              <label className="label" htmlFor="logoText">Logo initials (max 4)</label>
              <input className="input" id="logoText" name="logoText" maxLength={4} defaultValue={branding.logoText} />
            </div>
            <div>
              <label className="label" htmlFor="b-email">Contact email</label>
              <input className="input" id="b-email" name="email" defaultValue={branding.email} />
            </div>
            <div>
              <label className="label" htmlFor="b-phone">Contact phone</label>
              <input className="input" id="b-phone" name="phone" defaultValue={branding.phone} />
            </div>
            <div>
              <label className="label" htmlFor="b-web">Website</label>
              <input className="input" id="b-web" name="website" defaultValue={branding.website} />
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
              <div className="grid h-10 w-10 place-items-center rounded-lg bg-ink text-sm font-semibold text-white">
                {branding.logoText || "?"}
              </div>
              <div className="text-sm">
                <div className="font-medium">{branding.agencyName}</div>
                <div className="text-xs text-muted">{[branding.email, branding.phone].filter(Boolean).join(" · ")}</div>
              </div>
            </div>
            <button className="btn-primary w-full">Save branding</button>
          </form>
        </section>

        <section className="card min-w-0 p-5 xl:col-span-2">
          <h2 className="font-semibold">Pricing (internal, only for you)</h2>
          <p className="mb-4 mt-1 text-sm text-muted">
            The team uses only these prices for the pricing note. The final price is agreed with the customer later.
          </p>
          <form action={savePricingAction} className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="label" htmlFor="basePrice">Basic website (€)</label>
                <input className="input" id="basePrice" name="basePrice" inputMode="decimal" defaultValue={pricing.basePrice} required />
              </div>
              <div>
                <label className="label" htmlFor="vatMode">VAT</label>
                <select className="input" id="vatMode" name="vatMode" defaultValue={pricing.vatMode}>
                  <option value="undecided">Not decided yet</option>
                  <option value="net_plus_vat">Prices are net, VAT is added</option>
                  <option value="kleinunternehmer">Kleinunternehmer (no VAT)</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="vatRate">VAT rate (%)</label>
                <input className="input" id="vatRate" name="vatRate" inputMode="decimal" defaultValue={pricing.vatRate} />
              </div>
            </div>
            <p className="text-xs text-muted">{vatExplanation(pricing)} Base price: {formatEur(pricing.basePrice)}.</p>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr>
                    <th className="pb-2 font-medium">Add-on</th>
                    <th className="pb-2 font-medium">Price €</th>
                    <th className="pb-2 font-medium">Up to € (optional)</th>
                    <th className="pb-2 font-medium">Unit</th>
                    <th className="pb-2 font-medium">Remove</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a, i) => (
                    <tr key={a.id || `new-${i}`} className={a.id ? "" : "bg-brand-soft/50"}>
                      <td className="py-1 pr-2">
                        <input type="hidden" name="addonId" value={a.id} />
                        <input className="input" name="addonName" defaultValue={a.name} placeholder={a.id ? "" : "New add-on…"} aria-label="Add-on name" />
                      </td>
                      <td className="py-1 pr-2">
                        <input className="input w-24" name="addonPrice" inputMode="decimal" defaultValue={a.id ? a.price : ""} aria-label="Price" />
                      </td>
                      <td className="py-1 pr-2">
                        <input className="input w-24" name="addonPriceMax" inputMode="decimal" defaultValue={a.priceMax ?? ""} aria-label="Maximum price" />
                      </td>
                      <td className="py-1 pr-2">
                        <select className="input" name="addonUnit" defaultValue={a.unit} aria-label="Unit">
                          <option value="one-time">one-time</option>
                          <option value="each">each</option>
                          <option value="per month">per month</option>
                        </select>
                      </td>
                      <td className="py-1 text-center">
                        {a.id ? <input type="checkbox" name="addonRemove" value={a.id} aria-label={`Remove ${a.name}`} /> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="btn-primary">Save pricing</button>
          </form>
        </section>
      </div>
    </>
  );
}
