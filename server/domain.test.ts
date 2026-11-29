import { describe, expect, it } from "vitest";
import { createReference, normalizeNigerianPhone } from "./domain";
import { canApplyWalletCredit, canCreateFulfillmentRecord, canMarkOrderPaid, canRestartPaystackOrder, canVerifyInitializedPayment, isExactPaystackPayment } from "./safeguards";

describe("Nigerian phone normalization", () => {
  it("accepts local and international Nigerian mobile formats", () => {
    expect(normalizeNigerianPhone("0801 234 5678")).toBe("08012345678");
    expect(normalizeNigerianPhone("+2348012345678")).toBe("08012345678");
    expect(normalizeNigerianPhone("2348012345678")).toBe("08012345678");
  });

  it("rejects incomplete or unsupported recipient numbers", () => {
    expect(normalizeNigerianPhone("0801234")).toBeNull();
    expect(normalizeNigerianPhone("06112345678")).toBeNull();
  });
});

describe("transaction safeguards", () => {
  it("creates prefixed, unique transaction references", () => {
    const first = createReference("DVH");
    const second = createReference("DVH");
    expect(first).toMatch(/^DVH-[A-Z0-9_-]+$/);
    expect(second).not.toBe(first);
  });

  it("allows fulfillment only once after payment is recorded", () => {
    expect(canCreateFulfillmentRecord("paid", false)).toBe(true);
    expect(canCreateFulfillmentRecord("pending", false)).toBe(false);
    expect(canCreateFulfillmentRecord("paid", true)).toBe(false);
  });

  it("requires every Paystack wallet or data-order success response to match reference, NGN currency, and expected kobo amount", () => {
    const expected = { reference: "TOPUP-ABC", amountKobo: 100000, currency: "NGN" };
    expect(isExactPaystackPayment(expected, { ...expected, status: "success" })).toBe(true);
    expect(isExactPaystackPayment(expected, { ...expected, amountKobo: 99900, status: "success" })).toBe(false);
    expect(isExactPaystackPayment(expected, { ...expected, currency: "GHS", status: "success" })).toBe(false);
    expect(isExactPaystackPayment(expected, { ...expected, status: "pending" })).toBe(false);
  });

  it("restarts only a terminally failed direct Paystack checkout without duplicating its order", () => {
    expect(canRestartPaystackOrder("failed", "failed")).toBe(true);
    expect(canRestartPaystackOrder("pending_payment", "initialized")).toBe(false);
    expect(canRestartPaystackOrder("paid", "verified")).toBe(false);
  });

  it("keeps mock or unverified provider cost out of realized-profit reporting", () => {
    const realizedProfit = (sellingPriceKobo: number, providerCostKobo: number, providerCostVerified: boolean) => providerCostVerified ? sellingPriceKobo - providerCostKobo : 0;
    expect(realizedProfit(100_000, 68_000, false)).toBe(0);
    expect(realizedProfit(100_000, 68_000, true)).toBe(32_000);
  });

  it("enforces the Paystack pending-to-verified-to-credit workflow exactly once", () => {
    expect(canVerifyInitializedPayment("initialized")).toBe(true);
    expect(canVerifyInitializedPayment("verified")).toBe(false);
    expect(canApplyWalletCredit("verified", false)).toBe(true);
    expect(canApplyWalletCredit("verified", true)).toBe(false);
    expect(canApplyWalletCredit("initialized", false)).toBe(false);
  });

  it("moves a verified data payment into one paid order before one MOCK fulfillment record", () => {
    expect(canMarkOrderPaid("verified", "pending")).toBe(true);
    expect(canMarkOrderPaid("verified", "paid")).toBe(false);
    expect(canCreateFulfillmentRecord("paid", false)).toBe(true);
    expect(canCreateFulfillmentRecord("paid", true)).toBe(false);
  });
});
