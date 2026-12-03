import { db } from "@/lib/db";
import { getBranding, getPricing } from "@/lib/settings";
import { formatEur, vatExplanation } from "@/lib/pricing";
import {
  changePasswordAction, confirmTotpAction, disableTotpAction, saveBrandingAction, savePricingAction, startTotpSetupAction,
} from "../../actions";
import { Flash } from "@/components/Flash";
import { cookies } from "next/headers";
import QRCode from "qrcode";
import { otpauthUri } from "@/lib/totp";
import { SystemStatus } from "@/components/SystemStatus";
import { PageHeader } from "@/components/ui";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; totp?: string }> }) {
  const { error, ok, totp } = await searchParams;
  const sql = db();
  const [branding, pricing, [owner]] = await Promise.all([
    getBranding(sql), getPricing(sql),
    sql`SELECT totp_enabled, totp_secret, cardinality(recovery_codes)::int AS codes_left FROM owner_account WHERE id = 1`,
  ]);
  const setupQr = totp === "setup" && owner.totp_secret && !owner.totp_enabled
    ? await QRCode.toDataURL(otpauthUri(owner.totp_secret), { margin: 1, width: 220 }) : null;
  const recoveryCodes = totp === "codes" ? (await cookies()).get("recovery_once")?.value.split(",") ?? null : null;
  const rows = [...pricing.addons, { id: "", name: "", price: 0, priceMax: null, unit: "one-time" as const }];

  return (
    <>
      <PageHeader title="Settings" subtitle="Changes apply to new work. PDFs and notes that already exist stay as they are." />
      <Flash error={error} ok={ok} />

      <section id="security" className="card mb-6 p-5">
        <h2 className="font-semibold">Security</h2>
        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div>
            <h3 className="text-sm font-medium">Two-factor login {owner.totp_enabled
              ? <span className="ml-2 rounded-md bg-brand-soft px-2 py-0.5 text-xs text-brand">On</span>
              : <span className="ml-2 rounded-md bg-saffron-soft px-2 py-0.5 text-xs text-saffron-ink">Off</span>}</h3>
            <p className="mt-1 text-sm text-muted">
              After your password, the login also asks for a 6-digit code from an authenticator app on your phone
              (Google Authenticator, Microsoft Authenticator, 2FAS, Aegis…).
            </p>
            {recoveryCodes ? (
              <div className="mt-3 rounded-[10px] border border-saffron/50 bg-saffron-soft p-4 text-sm">
                <p className="font-medium text-saffron-ink">Save these recovery codes now. They are shown only this once.</p>
                <p className="mt-1 text-xs text-saffron-ink">Each code works one time if you lose your phone. Print them or store them in a password manager.</p>
                <ul className="mt-3 grid grid-cols-2 gap-1 font-mono text-sm">{recoveryCodes.map((c) => <li key={c}>{c}</li>)}</ul>
              </div>
            ) : null}
            {setupQr ? (
              <div className="mt-3 rounded-xl border border-line p-4 text-sm">
                <p>1. Scan this QR code with your authenticator app.</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={setupQr} alt="QR code for your authenticator app" width={220} height={220} className="my-3" />
                <p className="text-xs text-muted">Can&apos;t scan? Enter this key manually: <code className="break-all">{owner.totp_secret}</code></p>
                <form action={confirmTotpAction} className="mt-3 flex gap-2">
                  <label htmlFor="totp-code" className="sr-only">Code from the app</label>
                  <input id="totp-code" name="code" className="input w-40" placeholder="123456" inputMode="numeric" autoComplete="one-time-code" required />
                  <button className="btn-primary">2. Confirm code</button>
                </form>
              </div>
            ) : owner.totp_enabled ? (
              <form action={disableTotpAction} className="mt-3 space-y-2">
                <p className="text-xs text-muted">{owner.codes_left} recovery code(s) left.</p>
                <label htmlFor="pw-off" className="label">Current password (to turn it off)</label>
                <div className="flex gap-2">
                  <input id="pw-off" name="currentPassword" type="password" className="input" required />
                  <button className="btn-danger shrink-0">Turn off</button>
                </div>
              </form>
            ) : (
              <form action={startTotpSetupAction} className="mt-3 space-y-2">
                <label htmlFor="pw-on" className="label">Current password (to turn it on)</label>
                <div className="flex gap-2">
                  <input id="pw-on" name="currentPassword" type="password" className="input" required />
                  <button className="btn-primary shrink-0">Set up</button>
                </div>
              </form>
            )}
          </div>
          <form action={changePasswordAction} className="space-y-3">
            <h3 className="text-sm font-medium">Change password</h3>
            <div>
              <label className="label" htmlFor="currentPassword">Current password</label>
              <input className="input" id="currentPassword" name="currentPassword" type="password" required />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="newPassword">New password (10+ characters)</label>
                <input className="input" id="newPassword" name="newPassword" type="password" minLength={10} required />
              </div>
              <div>
                <label className="label" htmlFor="confirm-pw">Repeat new password</label>
                <input className="input" id="confirm-pw" name="confirm" type="password" minLength={10} required />
              </div>
            </div>
            <button className="btn-secondary">Change password</button>
          </form>
        </div>
      </section>

      <SystemStatus />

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
