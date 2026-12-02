import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, hashRecoveryCode, newRecoveryCodes, totpAt, verifyTotp } from "@/lib/totp";

describe("two-factor codes (RFC 6238)", () => {
  // Official RFC 6238 test vectors (SHA-1, 8 digits) for the ASCII secret "12345678901234567890".
  const secret = Buffer.from("12345678901234567890");
  it.each([
    [59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"],
    [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"],
  ])("matches the RFC vector at t=%i", (t, code) => {
    expect(totpAt(secret, Math.floor(t / 30), 8)).toBe(code);
  });

  it("round-trips base32", () => {
    expect(base32Decode(base32Encode(secret)).toString()).toBe("12345678901234567890");
    expect(base32Encode(secret)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  });

  it("accepts the current code once, with one step of clock drift, and never twice", () => {
    const b32 = base32Encode(secret);
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    const code = totpAt(secret, step);
    expect(verifyTotp(b32, code, 0, now)).toBe(step);
    expect(verifyTotp(b32, code, step, now)).toBeNull(); // replay blocked
    expect(verifyTotp(b32, totpAt(secret, step - 1), 0, now)).toBe(step - 1);
    expect(verifyTotp(b32, totpAt(secret, step - 3), 0, now)).toBeNull();
    expect(verifyTotp(b32, "12345", 0, now)).toBeNull();
  });

  it("makes unique recovery codes and hashes them case-insensitively", () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(8);
    expect(codes[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    expect(hashRecoveryCode(codes[0].toUpperCase())).toBe(hashRecoveryCode(codes[0]));
  });
});
