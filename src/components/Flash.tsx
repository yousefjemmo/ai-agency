export function Flash({ error, ok }: { error?: string; ok?: string }) {
  if (!error && !ok) return null;
  return (
    <div
      data-flash={error ? "error" : "ok"}
      role={error ? "alert" : "status"}
      className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
        error ? "border-danger/30 bg-[#f6e3de] text-danger" : "border-brand/20 bg-brand-soft text-brand-deep"
      }`}
    >
      {error ?? ok}
    </div>
  );
}

export type FlashParams = Promise<{ error?: string; ok?: string }>;
