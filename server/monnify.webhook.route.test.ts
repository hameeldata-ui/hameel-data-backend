import crypto from "node:crypto";
import express from "express";
import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const state = { paymentStatus: "initialized" as "initialized" | "verified", creditCalls: 0, claimedFingerprints: new Set<string>() };
  const getPayment = vi.fn(async () => ({
    id: 11,
    userId: 7,
    providerReference: "MNFY-TOPUP-ROUTE-1",
    purpose: "wallet_topup",
    provider: "monnify",
    status: state.paymentStatus,
    amountKobo: 10_000,
    currency: "NGN",
    idempotencyKey: "payment:route-test-1",
  }));
  const verifyAndCredit = vi.fn(async () => {
    state.creditCalls += 1;
    // Force both webhook requests to overlap before the compare-and-set step.
    await new Promise<void>(resolve => setImmediate(resolve));
    if (state.paymentStatus === "verified") return { credited: false };
    state.paymentStatus = "verified";
    return { credited: true };
  });
  const claimEvent = vi.fn(async ({ eventFingerprint }: { eventFingerprint: string }) => {
    if (state.claimedFingerprints.has(eventFingerprint)) return { claimed: false, duplicate: true, eventId: 1 };
    state.claimedFingerprints.add(eventFingerprint);
    return { claimed: true, eventId: 1 };
  });
  const markEventProcessed = vi.fn(async () => undefined);
  const releaseEvent = vi.fn(async () => undefined);
  return { state, getPayment, verifyAndCredit, claimEvent, markEventProcessed, releaseEvent };
});

vi.mock("./db", () => ({
  claimMonnifyWebhookEvent: mocks.claimEvent,
  getMonnifyPaymentByReference: mocks.getPayment,
  markMonnifyWebhookEventProcessed: mocks.markEventProcessed,
  releaseMonnifyWebhookEvent: mocks.releaseEvent,
  verifyAndCreditMonnifyTopup: mocks.verifyAndCredit,
  getPaystackPaymentByReference: vi.fn(),
  verifyAndCreditPaystackTopup: vi.fn(),
  verifyAndPayPaystackDataOrder: vi.fn(),
}));
vi.mock("./fulfillment", () => ({ dispatchDataFulfillment: vi.fn() }));
vi.mock("./paystack", () => ({ getPaystackSecret: () => "paystack-test-secret" }));
vi.mock("./cheapdatahubWebhook", () => ({
  authenticateCheapDataHubWebhook: vi.fn(),
  parseCheapDataHubWebhook: vi.fn(),
  reconcileCheapDataHubWebhook: vi.fn(),
}));
vi.mock("./withdrawals", () => ({ processPaystackTransferWebhook: vi.fn() }));

const { registerPaymentWebhooks } = await import("./webhooks");

describe("Monnify webhook route duplicate protection", () => {
  const originalSecret = process.env.MONNIFY_SECRET_KEY;

  afterEach(() => {
    mocks.state.paymentStatus = "initialized";
    mocks.state.creditCalls = 0;
    mocks.getPayment.mockClear();
    mocks.verifyAndCredit.mockClear();
    mocks.claimEvent.mockClear();
    mocks.markEventProcessed.mockClear();
    mocks.releaseEvent.mockClear();
    mocks.state.claimedFingerprints.clear();
    if (originalSecret === undefined) delete process.env.MONNIFY_SECRET_KEY;
    else process.env.MONNIFY_SECRET_KEY = originalSecret;
  });

  it("credits the wallet at most once when the same signed webhook arrives concurrently", async () => {
    const secret = "route-test-monnify-secret";
    process.env.MONNIFY_SECRET_KEY = secret;

    const body = Buffer.from(JSON.stringify({
      eventType: "SUCCESSFUL_TRANSACTION",
      eventData: {
        paymentReference: "MNFY-TOPUP-ROUTE-1",
        transactionReference: "MNFY-TRANSACTION-ROUTE-1",
        paymentStatus: "PAID",
        amountPaid: 100,
        currency: "NGN",
      },
    }));
    const signature = crypto.createHmac("sha512", secret).update(body).digest("hex");

    const app = express();
    registerPaymentWebhooks(app);
    const server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");

    try {
      const url = `http://127.0.0.1:${address.port}/api/monnify/webhook`;
      const request = () => fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "monnify-signature": signature },
        body,
      });
      const responses = await Promise.all([request(), request()]);
      const payloads = await Promise.all(responses.map(response => response.json() as Promise<{ accepted: boolean; credited?: boolean; duplicate?: boolean }>));

      expect(responses.map(response => response.status)).toEqual([200, 200]);
      expect(responses[0].headers.get("cache-control")).toBe("no-store");
      expect(responses[0].headers.get("x-content-type-options")).toBe("nosniff");
      expect(responses[0].headers.get("referrer-policy")).toBe("no-referrer");
      expect(payloads.every(payload => payload.accepted)).toBe(true);
      expect(payloads.filter(payload => payload.credited === true)).toHaveLength(1);
      expect(payloads.filter(payload => payload.duplicate === true)).toHaveLength(1);
      expect(mocks.getPayment).toHaveBeenCalledTimes(1);
      expect(mocks.verifyAndCredit).toHaveBeenCalledTimes(1);
      expect(mocks.state.creditCalls).toBe(1);
      expect(mocks.state.paymentStatus).toBe("verified");
      expect(mocks.markEventProcessed).toHaveBeenCalledTimes(1);
    } finally {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
});
