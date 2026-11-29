import { beforeEach, describe, expect, it, vi } from "vitest";

const getDbMock = vi.hoisted(() => vi.fn());
const enqueueMock = vi.hoisted(() => vi.fn());
vi.mock("./db", async importOriginal => ({ ...(await importOriginal<typeof import("./db")>()), getDb: getDbMock }));
vi.mock("./cheapdatahubQueue", () => ({ enqueueCheapDataHubPurchase: enqueueMock }));

import { dispatchDataFulfillment } from "./fulfillment";

function databaseFor(order: Record<string, unknown> | null) {
  const limit = vi.fn().mockResolvedValue(order ? [order] : []);
  const where = vi.fn(() => ({ limit }));
  const from = vi.fn(() => ({ where }));
  const select = vi.fn(() => ({ from }));
  return { select };
}

describe("CheapDataHub durable queue entry", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("queues exactly once for a verified paid pending order and does not call a provider", async () => {
    getDbMock.mockResolvedValue(databaseFor({ id: 7001, paymentStatus: "paid", fulfillmentStatus: "pending" }));
    enqueueMock.mockResolvedValue({ queued: true, duplicate: false, jobId: 1, status: "queued" });
    const result = await dispatchDataFulfillment(7001);
    expect(enqueueMock).toHaveBeenCalledWith(7001);
    expect(result).toMatchObject({ dispatched: true, providerCalled: false, status: "queued" });
  });

  it("requires verified payment before queue insertion", async () => {
    getDbMock.mockResolvedValue(databaseFor({ id: 7002, paymentStatus: "pending", fulfillmentStatus: "pending" }));
    await expect(dispatchDataFulfillment(7002)).rejects.toThrow("Payment verification is required before fulfillment");
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it("does not queue an already terminal order", async () => {
    getDbMock.mockResolvedValue(databaseFor({ id: 7003, paymentStatus: "paid", fulfillmentStatus: "fulfilled" }));
    await expect(dispatchDataFulfillment(7003)).resolves.toMatchObject({ dispatched: false, providerCalled: false, status: "fulfilled" });
    expect(enqueueMock).not.toHaveBeenCalled();
  });
});
