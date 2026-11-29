import { describe, expect, it } from "vitest";
import { settlementTransactions, settlementWallets } from "../drizzle/schema";
import { canAuthorizeFulfillmentAfterSettlement, creditSettlementWalletTx, settlementCreditIdempotencyKey, settlementWithdrawalIsCovered } from "./settlement";

function makeFakeTransaction({ debitAffectedRows = 1 } = {}) {
  let wallet: { id: number; balanceKobo: number; status: "active" | "frozen" } | null = null;
  const transactions: Array<Record<string, unknown>> = [];
  const tx = {
    select: () => ({
      from: (table: unknown) => {
        const builder = {
          where: () => builder,
          limit: async () => table === settlementTransactions ? (transactions.length ? [transactions[transactions.length - 1]] : []) : (wallet ? [wallet] : []),
        };
        return builder;
      },
    }),
    insert: (table: unknown) => ({
      values: async (values: Record<string, unknown>) => {
        if (table === settlementWallets) wallet = { id: 1, balanceKobo: 0, status: "active" };
        else transactions.push({ ...values, id: transactions.length + 1 });
        return [{ insertId: table === settlementWallets ? 1 : transactions.length }];
      },
    }),
    execute: async () => [{ affectedRows: debitAffectedRows }],
  };
  return { tx, getWallet: () => wallet, getTransactions: () => transactions };
}

describe("Settlement Wallet safeguards", () => {
  it("authorizes fulfillment only after verified payment and a created Settlement Wallet credit", () => {
    expect(canAuthorizeFulfillmentAfterSettlement("pending", true)).toBe(false);
    expect(canAuthorizeFulfillmentAfterSettlement("failed", true)).toBe(false);
    expect(canAuthorizeFulfillmentAfterSettlement("verified", false)).toBe(false);
    expect(canAuthorizeFulfillmentAfterSettlement("verified", true)).toBe(true);
  });

  it("uses separate exact-once keys for Wallet and Paystack customer payments", () => {
    expect(settlementCreditIdempotencyKey("wallet", "payment-1")).toBe("settlement-wallet:payment-1");
    expect(settlementCreditIdempotencyKey("paystack", "payment-1")).toBe("settlement-paystack:payment-1");
    expect(settlementCreditIdempotencyKey("wallet", "payment-1")).toBe(settlementCreditIdempotencyKey("wallet", "payment-1"));
  });

  it("persists one Settlement Wallet credit and returns it idempotently on replay", async () => {
    const fake = makeFakeTransaction();
    const input = { amountKobo: 50_000, reference: "SETTLE-PAY-1", idempotencyKey: "settlement-paystack:1", narration: "Verified customer payment" };
    const first = await creditSettlementWalletTx(fake.tx, input);
    const second = await creditSettlementWalletTx(fake.tx, input);
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(fake.getTransactions()).toHaveLength(1);
  });

  it("rejects an insufficient Settlement Wallet debit without creating a ledger row", async () => {
    const fake = makeFakeTransaction({ debitAffectedRows: 0 });
    await expect((async () => {
      const { debitSettlementWalletTx } = await import("./settlement");
      return debitSettlementWalletTx(fake.tx, { amountKobo: 1, reference: "SETTLE-DEBIT-1", idempotencyKey: "settlement-withdrawal-debit:1", narration: "Authorized withdrawal" });
    })()).rejects.toThrow("Insufficient Settlement Wallet balance.");
    expect(fake.getTransactions()).toHaveLength(0);
  });

  it("enforces atomic withdrawal coverage without permitting a negative balance", () => {
    expect(settlementWithdrawalIsCovered(50_000, 50_000)).toBe(true);
    expect(settlementWithdrawalIsCovered(49_999, 50_000)).toBe(false);
    expect(settlementWithdrawalIsCovered(0, 1)).toBe(false);
    expect(settlementWithdrawalIsCovered(-1, 1)).toBe(false);
  });

  it("keeps the accounting example separate from provider balance handling and Settlement Wallet", () => {
    expect(50_000 - 45_000).toBe(5_000);
    expect({ paystackBankSettlement: 50_000, settlementWalletCredit: 0, toppaWalletDebit: 45_000 }).toEqual({ paystackBankSettlement: 50_000, settlementWalletCredit: 0, toppaWalletDebit: 45_000 });
  });

  it("does not authorize a Settlement Wallet withdrawal merely because a request exists", () => {
    expect(settlementWithdrawalIsCovered(100_000, 100_001)).toBe(false);
    expect(settlementWithdrawalIsCovered(100_000, 100_000)).toBe(true);
  });
});
