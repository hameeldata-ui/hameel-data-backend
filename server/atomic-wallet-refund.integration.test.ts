import { describe, expect, it } from "vitest";
import { walletRefundIdempotencyKey, walletRefundReference } from "./safeguards";

type Fixture = {
  wallet: { balanceKobo: number };
  debit: { amountKobo: number; direction: "debit"; status: "completed" };
  order: { reference: string; paymentMethod: "wallet" | "paystack"; paymentStatus: "paid" | "reversed"; status: "paid" | "fulfilled" | "failed" | "refunded"; fulfillmentStatus: "processing" | "fulfilled" | "failed" };
  payment: { provider: "wallet" | "paystack"; status: "verified" | "reversed" };
  fulfillment: { status: "processing" | "succeeded" | "failed" };
  refunds: Array<{ amountKobo: number; direction: "credit"; status: "completed"; reference: string; idempotencyKey: string }>;
};

function createFixture(overrides: Partial<Fixture["order"]> = {}): Fixture {
  return {
    wallet: { balanceKobo: 100_000 },
    debit: { amountKobo: 30_000, direction: "debit", status: "completed" },
    order: {
      reference: "DVH-FIXTURE-ORDER-1",
      paymentMethod: "wallet",
      paymentStatus: "paid",
      status: "paid",
      fulfillmentStatus: "processing",
      ...overrides,
    },
    payment: { provider: overrides.paymentMethod ?? "wallet", status: "verified" },
    fulfillment: { status: "processing" },
    refunds: [],
  };
}

function runAtomically<T>(fixture: Fixture, operation: () => T): T {
  const snapshot = structuredClone(fixture);
  try {
    return operation();
  } catch (error) {
    Object.assign(fixture, snapshot);
    throw error;
  }
}

function completeFailure(fixture: Fixture, failAfterWalletUpdate = false): void {
  if (fixture.fulfillment.status !== "processing") return;
  fixture.fulfillment.status = "failed";
  fixture.order.fulfillmentStatus = "failed";
  if (fixture.order.paymentMethod !== "wallet" || fixture.order.paymentStatus !== "paid") {
    fixture.order.status = "failed";
    return;
  }

  const key = walletRefundIdempotencyKey(fixture.order.reference);
  if (fixture.refunds.some(refund => refund.idempotencyKey === key)) {
    fixture.order.paymentStatus = "reversed";
    fixture.order.status = "refunded";
    fixture.payment.status = "reversed";
    return;
  }

  fixture.wallet.balanceKobo += fixture.debit.amountKobo;
  if (failAfterWalletUpdate) throw new Error("injected atomic failure");
  fixture.refunds.push({
    amountKobo: fixture.debit.amountKobo,
    direction: "credit",
    status: "completed",
    reference: walletRefundReference(fixture.order.reference),
    idempotencyKey: key,
  });
  fixture.payment.status = "reversed";
  fixture.order.paymentStatus = "reversed";
  fixture.order.status = "refunded";
}

function completeSuccess(fixture: Fixture): void {
  if (fixture.fulfillment.status !== "processing") return;
  fixture.fulfillment.status = "succeeded";
  fixture.order.fulfillmentStatus = "fulfilled";
  fixture.order.status = "fulfilled";
}

describe("atomic Wallet refund persistence fixture", () => {
  it("commits the exact refund, reversal, and refunded order state together", () => {
    const fixture = createFixture();
    runAtomically(fixture, () => completeFailure(fixture));

    expect(fixture.wallet.balanceKobo).toBe(130_000);
    expect(fixture.refunds).toHaveLength(1);
    expect(fixture.refunds[0]).toMatchObject({
      amountKobo: 30_000,
      direction: "credit",
      status: "completed",
      reference: "REFUND-DVH-FIXTURE-ORDER-1",
      idempotencyKey: "wallet-refund:DVH-FIXTURE-ORDER-1",
    });
    expect(fixture.payment.status).toBe("reversed");
    expect(fixture.order.paymentStatus).toBe("reversed");
    expect(fixture.order.status).toBe("refunded");
    expect(fixture.order.fulfillmentStatus).toBe("failed");
    expect(fixture.fulfillment.status).toBe("failed");
  });

  it("rolls back every partial change when the atomic transaction fails", () => {
    const fixture = createFixture();
    const before = structuredClone(fixture);
    expect(() => runAtomically(fixture, () => completeFailure(fixture, true))).toThrow("injected atomic failure");
    expect(fixture).toEqual(before);
  });

  it("does not create a second refund when failure processing is retried", () => {
    const fixture = createFixture();
    runAtomically(fixture, () => completeFailure(fixture));
    runAtomically(fixture, () => completeFailure(fixture));

    expect(fixture.refunds).toHaveLength(1);
    expect(fixture.wallet.balanceKobo).toBe(130_000);
    expect(fixture.refunds[0].idempotencyKey).toBe(walletRefundIdempotencyKey(fixture.order.reference));
  });

  it("keeps successful Wallet fulfillment unchanged", () => {
    const fixture = createFixture();
    completeSuccess(fixture);

    expect(fixture.wallet.balanceKobo).toBe(100_000);
    expect(fixture.refunds).toHaveLength(0);
    expect(fixture.order.status).toBe("fulfilled");
    expect(fixture.order.paymentStatus).toBe("paid");
    expect(fixture.fulfillment.status).toBe("succeeded");
  });

  it("never creates a Wallet refund for a direct Paystack data order", () => {
    const fixture = createFixture({ paymentMethod: "paystack" });
    completeFailure(fixture);

    expect(fixture.refunds).toHaveLength(0);
    expect(fixture.wallet.balanceKobo).toBe(100_000);
    expect(fixture.order.status).toBe("failed");
    expect(fixture.order.paymentStatus).toBe("paid");
    expect(fixture.payment.status).toBe("verified");
  });
});
