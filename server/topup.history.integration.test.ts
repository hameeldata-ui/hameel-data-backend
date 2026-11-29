import { describe, expect, it } from "vitest";
import { getPaystackPaymentByReference, listCustomerTransactions, listFullCustomerTransactions } from "./db";

const reconciledReference = "TOPUP-BHXJAEC6IM4X5I1T";

describe("verified Paystack wallet top-up history integration", () => {
  it("returns one completed Add Money record only for its owning customer", async () => {
    const payment = await getPaystackPaymentByReference(reconciledReference);
    expect(payment?.purpose).toBe("wallet_topup");
    expect(payment?.status).toBe("verified");
    expect(payment?.walletTransactionId).toBeTruthy();

    const history = await listFullCustomerTransactions(payment!.userId);
    const matching = history.filter(transaction => transaction.id === payment!.walletTransactionId);
    expect(matching).toHaveLength(1);
    expect(matching[0]).toMatchObject({
      userId: payment!.userId,
      type: "topup",
      direction: "credit",
      status: "completed",
      amountKobo: payment!.amountKobo,
      reference: `WALLET-${reconciledReference}`,
    });

    const recent = await listCustomerTransactions(payment!.userId);
    expect(recent.map(transaction => transaction.id)).toEqual(history.slice(0, 8).map(transaction => transaction.id));

    const unrelatedHistory = await listFullCustomerTransactions(payment!.userId + 10_000);
    expect(unrelatedHistory.some(transaction => transaction.id === payment!.walletTransactionId)).toBe(false);
  });
});
