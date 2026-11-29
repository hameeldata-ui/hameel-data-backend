import { describe, expect, it } from "vitest";
import { getCheapDataHubMode } from "./providerMode";
import { canApplyWalletCredit, canCreateFulfillmentRecord, canMarkOrderPaid, canRefundFailedWalletOrder, canRestartPaystackOrder, canStartWalletPurchaseWithPendingPaystack, canVerifyInitializedPayment, isExactPaystackPayment, walletRefundIdempotencyKey, walletRefundReference } from "./safeguards";
import { paymentStatusLabel } from "../shared/paymentMethodLabel";

describe("server-side payment and MOCK fulfillment workflow", () => {
  it("moves an exact Paystack wallet top-up from initialized to one verified credit", () => {
    const expected = { reference: "TOPUP-TEST", amountKobo: 50_000, currency: "NGN" };
    const response = { ...expected, status: "success" };
    expect(isExactPaystackPayment(expected, response)).toBe(true);
    expect(canVerifyInitializedPayment("initialized")).toBe(true);
    expect(canApplyWalletCredit("verified", false)).toBe(true);
    expect(canApplyWalletCredit("verified", true)).toBe(false);
  });

  it("moves an exact data payment from pending order to one paid MOCK fulfillment", () => {
    const expected = { reference: "ORDER-TEST", amountKobo: 18_000, currency: "NGN" };
    const response = { ...expected, status: "success" };
    expect(isExactPaystackPayment(expected, response)).toBe(true);
    expect(canVerifyInitializedPayment("initialized")).toBe(true);
    expect(canMarkOrderPaid("verified", "pending")).toBe(true);
    expect(canCreateFulfillmentRecord("paid", false)).toBe(true);
    expect(canCreateFulfillmentRecord("paid", true)).toBe(false);
    expect(getCheapDataHubMode(undefined, "mock")).toBe("mock");
    expect(getCheapDataHubMode("configured-format-only", "mock")).toBe("mock");
    expect(getCheapDataHubMode("configured-format-only", "live")).toBe("live");
  });

  it("blocks Wallet routing when an equivalent Paystack order is pending", () => {
    expect(canStartWalletPurchaseWithPendingPaystack(true)).toBe(false);
    expect(canStartWalletPurchaseWithPendingPaystack(false)).toBe(true);
  });

  it("keeps pending or interrupted Wallet orders from fulfillment or credit side effects", () => {
    expect(canCreateFulfillmentRecord("pending", false)).toBe(false);
    expect(canCreateFulfillmentRecord("failed", false)).toBe(false);
    expect(canApplyWalletCredit("pending", false)).toBe(false);
  });

  it("prevents Wallet retries after the protected payment or fulfillment state exists", () => {
    expect(canStartWalletPurchaseWithPendingPaystack(true)).toBe(false);
    expect(canCreateFulfillmentRecord("paid", true)).toBe(false);
    expect(canApplyWalletCredit("verified", true)).toBe(false);
    expect(canMarkOrderPaid("verified", "paid")).toBe(false);
  });

  it("allows the successful Wallet path to claim exactly one MOCK fulfillment", () => {
    expect(canCreateFulfillmentRecord("paid", false)).toBe(true);
    expect(canCreateFulfillmentRecord("paid", true)).toBe(false);
  });

  it("refunds a failed Wallet order exactly once using the original debit amount", () => {
    const failedWalletOrder = {
      paymentMethod: "wallet",
      paymentStatus: "paid",
      fulfillmentSucceeded: false,
      walletTransactionId: 42,
      refundAlreadyExists: false,
    };
    expect(canRefundFailedWalletOrder(failedWalletOrder)).toBe(true);
    expect(walletRefundIdempotencyKey("DVH-ORDER-1")).toBe("wallet-refund:DVH-ORDER-1");
    expect(walletRefundReference("DVH-ORDER-1")).toBe("REFUND-DVH-ORDER-1");
    expect(canRefundFailedWalletOrder({ ...failedWalletOrder, refundAlreadyExists: true })).toBe(false);
    expect(canRefundFailedWalletOrder({ ...failedWalletOrder, walletTransactionId: null })).toBe(false);
  });

  it("never refunds successful fulfillment or direct Paystack data purchases", () => {
    expect(canRefundFailedWalletOrder({ paymentMethod: "wallet", paymentStatus: "paid", fulfillmentSucceeded: true, walletTransactionId: 42, refundAlreadyExists: false })).toBe(false);
    expect(canRefundFailedWalletOrder({ paymentMethod: "paystack", paymentStatus: "paid", fulfillmentSucceeded: false, walletTransactionId: null, refundAlreadyExists: false })).toBe(false);
  });

  it("derives order-status payment labels from the persisted payment method", () => {
    expect(paymentStatusLabel("wallet", "paid")).toBe("Wallet payment paid");
    expect(paymentStatusLabel("paystack", "paid")).toBe("Paystack payment paid");
  });

  it("rejects amount, currency, status, and duplicate-state deviations before side effects", () => {
    const expected = { reference: "ORDER-TEST", amountKobo: 18_000, currency: "NGN" };
    expect(isExactPaystackPayment(expected, { ...expected, amountKobo: 17_999, status: "success" })).toBe(false);
    expect(isExactPaystackPayment(expected, { ...expected, currency: "USD", status: "success" })).toBe(false);
    expect(isExactPaystackPayment(expected, { ...expected, status: "pending" })).toBe(false);
    expect(canVerifyInitializedPayment("verified")).toBe(false);
    expect(canMarkOrderPaid("verified", "paid")).toBe(false);
  });
});
