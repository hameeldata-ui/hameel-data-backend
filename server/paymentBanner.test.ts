import { describe, expect, it } from "vitest";
import { hasActiveDeliveryProcessing, hasActivePaymentPending } from "../shared/paymentBanner";

describe("customer payment banners", () => {
  const now = Date.parse("2026-11-09T15:00:00.000Z");

  it("ignores stale pending Paystack orders", () => {
    expect(hasActivePaymentPending([
      { paymentMethod: "paystack", paymentStatus: "pending", status: "pending_payment", fulfillmentStatus: "pending", createdAt: "2026-11-06T14:33:16.000Z" },
    ], now)).toBe(false);
  });

  it("shows confirmation only for a recent active pending payment", () => {
    expect(hasActivePaymentPending([
      { paymentMethod: "paystack", paymentStatus: "pending", status: "pending_payment", fulfillmentStatus: "pending", createdAt: "2026-11-09T14:45:00.000Z" },
    ], now)).toBe(true);
  });

  it("does not show processing after the order is fulfilled", () => {
    expect(hasActiveDeliveryProcessing([
      { paymentMethod: "paystack", paymentStatus: "paid", status: "fulfilled", fulfillmentStatus: "fulfilled" },
    ], now)).toBe(false);
  });

  it("does not show processing for an accepted provider outcome", () => {
    expect(hasActiveDeliveryProcessing([
      { paymentMethod: "paystack", paymentStatus: "paid", status: "accepted", fulfillmentStatus: "accepted", createdAt: "2026-11-09T14:00:00.000Z" },
    ], now)).toBe(false);
  });

  it("shows delivery processing only for a recent processing order", () => {
    expect(hasActiveDeliveryProcessing([
      { paymentMethod: "paystack", paymentStatus: "paid", status: "processing", fulfillmentStatus: "processing", createdAt: "2026-11-09T14:45:00.000Z" },
    ], now)).toBe(true);
  });

  it("ignores a processing order older than the active delivery window", () => {
    expect(hasActiveDeliveryProcessing([
      { paymentMethod: "paystack", paymentStatus: "paid", status: "processing", fulfillmentStatus: "processing", createdAt: "2026-11-06T14:26:13.000Z" },
    ], now)).toBe(false);
  });
});
