import { describe, expect, it } from "vitest";
import { cleanToken } from "@/agents/claude-runner";

describe("Claude token from .env", () => {
  it("removes spaces, line breaks (also Windows ones) and quotes picked up while pasting", () => {
    expect(cleanToken('  "sk-ant-oat01-abc\r\ndef"  ')).toBe("sk-ant-oat01-abcdef");
    expect(cleanToken("'sk-ant-oat01-xyz'\r")).toBe("sk-ant-oat01-xyz");
    expect(cleanToken("sk-ant-oat01-ok")).toBe("sk-ant-oat01-ok");
    expect(cleanToken(undefined)).toBeUndefined();
  });
});
