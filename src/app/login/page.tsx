import { redirect } from "next/navigation";
import { hasPendingMfa, isLoggedIn, ownerExists } from "@/lib/auth";
import { loginAction, setupOwnerAction, verifyMfaAction } from "../actions";
import { Flash, type FlashParams } from "@/components/Flash";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: FlashParams }) {
  if (await isLoggedIn()) redirect("/");
  const { error } = await searchParams;
  const firstRun = !(await ownerExists());
  const needsCode = !firstRun && (await hasPendingMfa());

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm p-7">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand font-semibold text-white">AI</div>
          <div>
            <h1 className="text-lg font-semibold">AI Agency</h1>
            <p className="text-sm text-muted">{firstRun ? "Create your owner password" : needsCode ? "Two-factor login" : "Owner login"}</p>
          </div>
        </div>
        <Flash error={error} />
        {needsCode ? (
          <form action={verifyMfaAction} className="space-y-4">
            <p className="text-sm text-muted">Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
            <div>
              <label className="label" htmlFor="code">Code</label>
              <input className="input text-center text-lg tracking-[0.3em]" id="code" name="code" required autoFocus
                autoComplete="one-time-code" inputMode="text" maxLength={16} />
            </div>
            <button className="btn-primary w-full">Verify</button>
          </form>
        ) : firstRun ? (
          <form action={setupOwnerAction} className="space-y-4">
            <p className="text-sm text-muted">
              This is the first start. Choose the password you&apos;ll use to log in. Only you, the owner, can approve work.
            </p>
            <div>
              <label className="label" htmlFor="password">Password (at least 10 characters)</label>
              <input className="input" id="password" name="password" type="password" minLength={10} required autoFocus />
            </div>
            <div>
              <label className="label" htmlFor="confirm">Repeat password</label>
              <input className="input" id="confirm" name="confirm" type="password" minLength={10} required />
            </div>
            <button className="btn-primary w-full">Create owner account</button>
          </form>
        ) : (
          <form action={loginAction} className="space-y-4">
            <div>
              <label className="label" htmlFor="password">Password</label>
              <input className="input" id="password" name="password" type="password" required autoFocus />
            </div>
            <button className="btn-primary w-full">Log in</button>
          </form>
        )}
      </div>
    </main>
  );
}
