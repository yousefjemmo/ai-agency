import { redirect } from "next/navigation";
import { hasPendingMfa, isLoggedIn, ownerExists } from "@/lib/auth";
import { db } from "@/lib/db";
import { getBranding } from "@/lib/settings";
import { loginAction, setupOwnerAction, verifyMfaAction } from "../actions";
import { Flash, type FlashParams } from "@/components/Flash";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: FlashParams }) {
  if (await isLoggedIn()) redirect("/");
  const { error } = await searchParams;
  const firstRun = !(await ownerExists());
  const needsCode = !firstRun && (await hasPendingMfa());
  const branding = await getBranding(db());
  const name = branding.agencyName === "Ihre Agentur" ? "Your agency" : branding.agencyName;

  return (
    <main className="grid min-h-screen md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="flex flex-col justify-between bg-brand-deep px-8 py-10 text-white md:px-14 md:py-14">
        <div className="grid h-14 w-14 place-items-center rounded-md bg-saffron font-display text-xl font-bold text-brand-deep">
          {branding.logoText || "A"}
        </div>
        <div className="my-12 md:my-0">
          <h1 className="font-display text-5xl font-semibold leading-[0.95] md:text-7xl">{name}</h1>
          <p className="mt-5 max-w-sm text-lg leading-relaxed text-white/70">
            Websites for local businesses, prepared by your team and decided by you.
          </p>
        </div>
        <p className="hidden text-sm text-white/40 md:block">Owner&apos;s office</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <h2 className="text-3xl font-semibold">
            {firstRun ? "Set your password" : needsCode ? "One more step" : "Welcome back"}
          </h2>
          <p className="mb-6 mt-2 text-muted">
            {firstRun
              ? "This is the first start. Only you, the owner, can log in and make decisions."
              : needsCode ? "Enter the 6-digit code from your authenticator app, or one of your recovery codes."
              : "Log in to see what your team did."}
          </p>
          <Flash error={error} />
          {needsCode ? (
            <form action={verifyMfaAction} className="space-y-4">
              <div>
                <label className="label" htmlFor="code">Code</label>
                <input className="input py-3 text-center font-display text-2xl tracking-[0.3em]" id="code" name="code" required autoFocus
                  autoComplete="one-time-code" inputMode="text" maxLength={16} />
              </div>
              <button className="btn-primary w-full py-3 text-base">Log in</button>
            </form>
          ) : firstRun ? (
            <form action={setupOwnerAction} className="space-y-4">
              <div>
                <label className="label" htmlFor="password">Password (at least 10 characters)</label>
                <input className="input py-2.5" id="password" name="password" type="password" minLength={10} required autoFocus />
              </div>
              <div>
                <label className="label" htmlFor="confirm">Repeat password</label>
                <input className="input py-2.5" id="confirm" name="confirm" type="password" minLength={10} required />
              </div>
              <button className="btn-primary w-full py-3 text-base">Create my account</button>
            </form>
          ) : (
            <form action={loginAction} className="space-y-4">
              <div>
                <label className="label" htmlFor="password">Password</label>
                <input className="input py-2.5" id="password" name="password" type="password" required autoFocus />
              </div>
              <button className="btn-primary w-full py-3 text-base">Log in</button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
