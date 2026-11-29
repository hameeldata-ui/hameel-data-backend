import { describe, expect, it } from "vitest";
import { calculateWalletReconciliation } from "./reconciliation";
import { getReconciliationPresetRange } from "../shared/reconciliationDatePresets";

const baseInput = {
  wallets: [{ id: 1, balanceKobo: 150_000, status: "active" }],
  orders: [{ id: 10, walletTransactionId: 20, idempotencyKey: "order-1", paymentMethod: "wallet", paymentStatus: "paid", status: "fulfilled", fulfillmentStatus: "fulfilled", sellingPriceKobo: 50_000 }],
  ledger: [{ id: 20, idempotencyKey: "wallet:order-1", direction: "debit", status: "completed", amountKobo: 50_000 }, { id: 21, idempotencyKey: "topup-1", direction: "credit", status: "completed", amountKobo: 200_000 }],
  payments: [{ id: 30, orderId: 10, walletTransactionId: 20, purpose: "data_order", provider: "wallet", status: "verified", amountKobo: 50_000 }],
  fulfillments: [{ id: 40, orderId: 10, mode: "mock", status: "succeeded", deliveryStatus: "confirmed" }],
};

describe("Wallet reconciliation calculations", () => {
  it("builds inclusive UTC ranges for Today, Last 7 Days, and Last 30 Days", () => {
    const now = new Date("2026-08-25T22:30:00.000Z");
    expect(getReconciliationPresetRange("today", now)).toEqual({ startDate: "2026-08-25", endDate: "2026-08-25" });
    expect(getReconciliationPresetRange("last7Days", now)).toEqual({ startDate: "2026-08-19", endDate: "2026-08-25" });
    expect(getReconciliationPresetRange("last30Days", now)).toEqual({ startDate: "2026-07-27", endDate: "2026-08-25" });
  });

  it("handles UTC date boundaries across month and leap-year transitions", () => {
    expect(getReconciliationPresetRange("last7Days", new Date("2024-03-01T00:05:00.000Z"))).toEqual({ startDate: "2024-02-24", endDate: "2024-03-01" });
    expect(getReconciliationPresetRange("last30Days", new Date("2024-03-01T00:05:00.000Z"))).toEqual({ startDate: "2024-02-01", endDate: "2024-03-01" });
  });
  it("calculates a healthy paid and fulfilled Wallet snapshot", () => {
    expect(calculateWalletReconciliation(baseInput)).toMatchObject({
      walletBalanceKobo: 150_000,
      totalCompletedDebitsKobo: 50_000,
      totalCompletedCreditsKobo: 200_000,
      paidWalletOrders: 1,
      fulfilledWalletOrders: 1,
      pendingInterruptedOrders: 0,
      failedOrders: 0,
      nonCompletedLedgerRows: 0,
      duplicateAnomalies: 0,
      mismatchCount: 0,
      mismatchOrderIds: [],
    });
  });

  it("treats accepted-but-unconfirmed delivery as interrupted and mismatched", () => {
    const result = calculateWalletReconciliation({
      ...baseInput,
      orders: [{ ...baseInput.orders[0], status: "accepted", fulfillmentStatus: "accepted" }],
      fulfillments: [{ ...baseInput.fulfillments[0], status: "accepted", deliveryStatus: "accepted" }],
    });
    expect(result.pendingInterruptedOrders).toBe(1);
    expect(result.fulfilledWalletOrders).toBe(0);
    expect(result.mismatchCount).toBe(1);
    expect(result.mismatchOrderIds).toEqual([10]);
  });

  it("counts pending Wallet orders and does not treat missing fulfillment as healthy", () => {
    const result = calculateWalletReconciliation({
      ...baseInput,
      orders: [{ ...baseInput.orders[0], paymentStatus: "pending", status: "pending_payment", fulfillmentStatus: "pending" }],
      payments: [{ ...baseInput.payments[0], status: "initialized" }],
      fulfillments: [],
    });
    expect(result.pendingInterruptedOrders).toBe(1);
    expect(result.paidWalletOrders).toBe(0);
    expect(result.fulfilledWalletOrders).toBe(0);
    expect(result.mismatchCount).toBe(1);
    expect(result.mismatchOrderIds).toEqual([10]);
  });

  it("filters event totals inclusively by the UTC date range while keeping the current balance snapshot", () => {
    const result = calculateWalletReconciliation({
      ...baseInput,
      orders: [
        { ...baseInput.orders[0], createdAt: "2026-08-01T23:59:59.000Z" },
        { ...baseInput.orders[0], id: 11, walletTransactionId: null, idempotencyKey: "outside", paymentStatus: "pending", status: "pending_payment", fulfillmentStatus: "pending", sellingPriceKobo: 10_000, createdAt: "2026-08-02T00:00:00.000Z" },
      ],
      ledger: [
        { ...baseInput.ledger[0], createdAt: "2026-08-01T12:00:00.000Z" },
        { ...baseInput.ledger[1], createdAt: "2026-08-02T00:00:00.000Z" },
      ],
      dateRange: { startDate: "2026-08-01", endDate: "2026-08-01" },
    });
    expect(result.walletBalanceKobo).toBe(150_000);
    expect(result.totalCompletedDebitsKobo).toBe(50_000);
    expect(result.totalCompletedCreditsKobo).toBe(0);
    expect(result.paidWalletOrders).toBe(1);
    expect(result.pendingInterruptedOrders).toBe(0);
  });

  it("accepts open-ended date ranges and rejects invalid or reversed ranges", () => {
    expect(calculateWalletReconciliation({ ...baseInput, orders: [{ ...baseInput.orders[0], createdAt: "2026-08-03T00:00:00.000Z" }], ledger: baseInput.ledger.map(entry => ({ ...entry, createdAt: "2026-08-03T00:00:00.000Z" })), dateRange: { startDate: "2026-08-03" } }).paidWalletOrders).toBe(1);
    expect(() => calculateWalletReconciliation({ ...baseInput, dateRange: { startDate: "2026-08-04", endDate: "2026-08-03" } })).toThrow("Start date must be on or before end date.");
    expect(() => calculateWalletReconciliation({ ...baseInput, dateRange: { startDate: "2026-02-30" } })).toThrow("Start date is not a valid calendar date.");
    expect(calculateWalletReconciliation({ ...baseInput, orders: [{ ...baseInput.orders[0], createdAt: "2026-08-03T00:00:00.000Z" }], dateRange: { startDate: "08/03/2026" } }).paidWalletOrders).toBe(1);
  });

  it("flags duplicate idempotency keys and status mismatches", () => {
    const result = calculateWalletReconciliation({
      ...baseInput,
      orders: [{ ...baseInput.orders[0], idempotencyKey: "duplicate" }, { ...baseInput.orders[0], id: 11, walletTransactionId: 22, idempotencyKey: "duplicate" }],
      ledger: [{ ...baseInput.ledger[0], idempotencyKey: "duplicate-ledger" }, { ...baseInput.ledger[0], id: 22, idempotencyKey: "duplicate-ledger", status: "pending" }, baseInput.ledger[1]],
      payments: [{ ...baseInput.payments[0], status: "initialized" }],
      fulfillments: [],
    });
    expect(result.duplicateAnomalies).toBe(2);
    expect(result.nonCompletedLedgerRows).toBe(1);
    expect(result.mismatchCount).toBe(2);
    expect(result.mismatchOrderIds).toEqual([10, 11]);
  });
});
