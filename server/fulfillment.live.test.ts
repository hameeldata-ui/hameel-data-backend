import { describe, expect, it } from "vitest";
import { computeQueueBackoffMs, classifyProviderFinalStatus, isRetryableCheapDataHubResponse, DEFAULT_QUEUE_CONCURRENCY, queueStatusForUncertainProvider } from "./cheapdatahubQueue";

describe("CheapDataHub production queue safety", () => {
  it("starts with global concurrency one", () => {
    expect(DEFAULT_QUEUE_CONCURRENCY).toBe(1);
  });

  it.each([429, 500, 502])("treats HTTP %s as retry-safe only when provider has no success signal", httpStatus => {
    expect(isRetryableCheapDataHubResponse({ httpStatus, success: false })).toBe(true);
    expect(isRetryableCheapDataHubResponse({ httpStatus, success: true })).toBe(false);
  });

  it("uses valid Retry-After as a lower bound and applies exponential jitter", () => {
    expect(computeQueueBackoffMs(1, 45_000, 0)).toBe(45_000);
    expect(computeQueueBackoffMs(2, null, 0)).toBe(60_000);
    expect(computeQueueBackoffMs(3, null, 1)).toBeGreaterThan(120_000);
  });

  it("never retries unknown outcomes and only classifies conclusive history", () => {
    expect(queueStatusForUncertainProvider()).toBe("unknown");
    expect(classifyProviderFinalStatus("processing")).toBe("unknown");
    expect(classifyProviderFinalStatus("delivered")).toBe("confirmed");
    expect(classifyProviderFinalStatus("failed")).toBe("failed");
  });
});
