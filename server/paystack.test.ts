import { describe, expect, it } from "vitest";
import { isPaystackTestSecret } from "./paystack";

describe("Paystack TEST activation gate", () => {
  it("accepts only the TEST-key format and keeps missing or LIVE keys inactive", () => {
    expect(isPaystackTestSecret(undefined)).toBe(false);
    expect(isPaystackTestSecret("sk_live_format_only")).toBe(false);
    expect(isPaystackTestSecret("sk_test_format_only")).toBe(true);
  });
});
