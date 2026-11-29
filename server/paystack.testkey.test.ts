import { describe, expect, it } from "vitest";
import { getPaystackBalanceKobo, getPaystackMode, getPaystackSecret } from "./paystack";

describe("configured Paystack LIVE credentials", () => {
  it("uses LIVE mode and authenticates to the read-only balance endpoint", async () => {
    expect(getPaystackMode()).toBe("live");
    expect(getPaystackSecret()).toMatch(/^sk_live_/);
    const balanceKobo = await getPaystackBalanceKobo();
    expect(Number.isFinite(balanceKobo)).toBe(true);
    expect(balanceKobo).toBeGreaterThanOrEqual(0);
  }, 20_000);
});
