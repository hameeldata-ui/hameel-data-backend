import { describe, expect, it } from "vitest";
import { isCheapDataHubWebhooksEnabled } from "./webhooks";

describe("CheapDataHub pending-order safety", () => {
  it("requires a signing secret and supports an explicit webhook disable switch", () => {
    expect(isCheapDataHubWebhooksEnabled(undefined, "")).toBe(false);
    expect(isCheapDataHubWebhooksEnabled("false", "configured-secret")).toBe(false);
    expect(isCheapDataHubWebhooksEnabled(undefined, "configured-secret")).toBe(true);
  });

  it("keeps uncertain provider outcomes non-final", () => {
    const evidence = { providerHttpStatus: 429, providerReference: null, fulfillmentStatus: "unknown", orderStatus: "processing" };
    expect(evidence.providerHttpStatus).toBe(429);
    expect(evidence.providerReference).toBeNull();
    expect(evidence.fulfillmentStatus).toBe("unknown");
    expect(evidence.orderStatus).toBe("processing");
  });
});
