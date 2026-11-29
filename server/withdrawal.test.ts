import { describe, expect, it } from "vitest";
import {
  MIN_WITHDRAWAL_KOBO,
  WITHDRAWAL_FEE_KOBO,
  calculateWithdrawalAmounts,
  canRestoreWithdrawal,
  canTransitionWithdrawal,
  isConclusiveProviderStatus,
  isValidTransferReference,
  normalizeAccountName,
  normalizeBankAccount,
  shouldReuseTransferReference,
  withdrawalDebitIdempotencyKey,
  withdrawalIdempotencyKey,
  withdrawalRestoreIdempotencyKey,
} from "../shared/withdrawal";

describe("Wallet Withdrawal TEST/SANDBOX rules", () => {
  it("accepts the minimum ₦1,000 withdrawal and adds the fixed ₦50 customer fee", () => {
    expect(calculateWithdrawalAmounts(MIN_WITHDRAWAL_KOBO)).toEqual({ amountKobo: 100_000, feeKobo: WITHDRAWAL_FEE_KOBO, totalDebitKobo: 105_000 });
  });

  it("rejects a below-minimum withdrawal before any side effect", () => {
    expect(() => calculateWithdrawalAmounts(99_999)).toThrow("Minimum withdrawal amount is ₦1,000.");
  });

  it("rejects non-integer and negative withdrawal amounts", () => {
    expect(() => calculateWithdrawalAmounts(-1)).toThrow();
    expect(() => calculateWithdrawalAmounts(100_000.5)).toThrow();
  });

  it("models pending to processing to paid and blocks invalid transitions", () => {
    expect(canTransitionWithdrawal("pending", "processing")).toBe(true);
    expect(canTransitionWithdrawal("processing", "paid")).toBe(true);
    expect(canTransitionWithdrawal("pending", "paid")).toBe(false);
    expect(canTransitionWithdrawal("paid", "processing")).toBe(false);
  });

  it("allows failed and reversed provider outcomes to finalize from processing or paid", () => {
    expect(canTransitionWithdrawal("processing", "failed")).toBe(true);
    expect(canTransitionWithdrawal("processing", "reversed")).toBe(true);
    expect(canTransitionWithdrawal("paid", "reversed")).toBe(true);
    expect(canTransitionWithdrawal("failed", "paid")).toBe(false);
  });

  it("restores the wallet only once for failed or reversed outcomes", () => {
    expect(canRestoreWithdrawal("processing", false)).toBe(true);
    expect(canRestoreWithdrawal("paid", false)).toBe(true);
    expect(canRestoreWithdrawal("processing", true)).toBe(false);
    expect(canRestoreWithdrawal("failed", false)).toBe(false);
    expect(canRestoreWithdrawal("reversed", false)).toBe(false);
  });

  it("keeps pending/OTP/received transfers on the same reference for timeout recovery", () => {
    for (const status of ["pending", "otp", "received"]) {
      expect(isConclusiveProviderStatus(status)).toBe(false);
      expect(shouldReuseTransferReference(status)).toBe(true);
    }
    for (const status of ["success", "failed", "reversed", "abandoned", "blocked", "rejected"]) {
      expect(isConclusiveProviderStatus(status)).toBe(true);
      expect(shouldReuseTransferReference(status)).toBe(false);
    }
  });

  it("accepts only Paystack-safe lowercase transfer references", () => {
    expect(isValidTransferReference("dvh_1234567890abcdef")).toBe(true);
    expect(isValidTransferReference("DVH_1234567890abcdef")).toBe(false);
    expect(isValidTransferReference("short")).toBe(false);
    expect(isValidTransferReference("dvh_bad reference 123")).toBe(false);
  });

  it("normalizes Nigerian account input and account-name confirmation consistently", () => {
    expect(normalizeBankAccount("0123 456 789")).toBe("0123456789");
    expect(normalizeAccountName("  Ada   Lovelace ")).toBe("ada lovelace");
    expect(normalizeAccountName("ADA LOVELACE")).toBe("ada lovelace");
  });

  it("creates distinct scoped idempotency keys for request, debit, and restore", () => {
    expect(withdrawalIdempotencyKey(7, "customer-key-123")).toBe("withdrawal:7:customer-key-123");
    expect(withdrawalDebitIdempotencyKey("dvh_1234567890abcdef")).toBe("withdrawal-debit:dvh_1234567890abcdef");
    expect(withdrawalRestoreIdempotencyKey("dvh_1234567890abcdef")).toBe("withdrawal-restore:dvh_1234567890abcdef");
  });

  it("preserves the retry rule: a conclusive failure requires a new request/reference", () => {
    expect(shouldReuseTransferReference("failed")).toBe(false);
    expect(shouldReuseTransferReference("reversed")).toBe(false);
    expect(withdrawalIdempotencyKey(7, "retry-key-456")).not.toBe(withdrawalIdempotencyKey(7, "customer-key-123"));
  });
});
