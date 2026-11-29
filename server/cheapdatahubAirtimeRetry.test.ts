import { describe, expect, it } from "vitest";
import { airtimeRetryAt, canSafelyRetryExistingFulfillment, computeQueueBackoffMs, isRetryableCheapDataHubResponse, readAirtimeRetryState } from "./cheapdatahubQueue";

describe("CheapDataHub Airtime retry safety", () => {
  it("reads persisted attempt and retry state safely", () => {
    const state = readAirtimeRetryState(JSON.stringify({ attemptCount: 2, retryAt: "2026-11-07T00:00:30.000Z" }));
    expect(state.attemptCount).toBe(2);
    expect(state.retryAt?.toISOString()).toBe("2026-11-07T00:00:30.000Z");
    expect(readAirtimeRetryState("not-json")).toEqual({ attemptCount: 0, retryAt: null });
  });

  it("treats 429, 500, and 502 as retryable but not unknown outcomes", () => {
    expect(isRetryableCheapDataHubResponse({ httpStatus: 429, success: false })).toBe(true);
    expect(isRetryableCheapDataHubResponse({ httpStatus: 500, success: false })).toBe(true);
    expect(isRetryableCheapDataHubResponse({ httpStatus: 502, success: false })).toBe(true);
    expect(isRetryableCheapDataHubResponse({ httpStatus: 0, success: false })).toBe(false);
    expect(isRetryableCheapDataHubResponse({ httpStatus: 404, success: false })).toBe(false);
  });

  it("honors valid Retry-After while retaining exponential backoff", () => {
    const now = Date.parse("2026-11-07T00:00:00.000Z");
    const retryAt = airtimeRetryAt(1, 45_000, now);
    expect(retryAt.getTime()).toBe(now + 45_000);
    expect(computeQueueBackoffMs(2, null, 0)).toBe(60_000);
  });

  it("retries only a provider-confirmed retry-safe response without a reference", () => {
    expect(canSafelyRetryExistingFulfillment({ lastHttpStatus: 429, providerReference: null, attemptCount: 2 })).toBe(true);
    expect(canSafelyRetryExistingFulfillment({ lastHttpStatus: 500, providerReference: null, attemptCount: 5 })).toBe(true);
    expect(canSafelyRetryExistingFulfillment({ lastHttpStatus: 0, providerReference: null, attemptCount: 2 })).toBe(false);
    expect(canSafelyRetryExistingFulfillment({ lastHttpStatus: 429, providerReference: "provider-ref", attemptCount: 2 })).toBe(false);
    expect(canSafelyRetryExistingFulfillment({ lastHttpStatus: 429, providerReference: null, attemptCount: 6 })).toBe(false);
  });
});
