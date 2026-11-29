import { describe, expect, it } from "vitest";
import { assessCheapDataHubResponse, providerReferenceForStorage } from "./fulfillmentReconciliation";

describe("CheapDataHub fulfillment reconciliation", () => {
  it("classifies a successful acceptance without delivery evidence as accepted", () => {
    expect(assessCheapDataHubResponse({ httpStatus: 200, payloadText: JSON.stringify({ status: "true", message: "Data Purchase Successful" }) })).toEqual({
      responseStatus: "success",
      providerStatus: "true",
      deliveryStatus: "accepted",
      actualProviderReference: null,
    });
  });

  it("extracts the actual provider reference and requires explicit delivery confirmation", () => {
    expect(assessCheapDataHubResponse({ httpStatus: 201, payloadText: JSON.stringify({ status: true, reference: "CDH-123", delivery_status: "delivered" }) })).toEqual({
      responseStatus: "success",
      providerStatus: "true",
      deliveryStatus: "confirmed",
      actualProviderReference: "CDH-123",
    });
  });

  it("recognizes nested provider references and does not treat HTTP failure as delivery", () => {
    expect(assessCheapDataHubResponse({ httpStatus: 422, payloadText: JSON.stringify({ status: true, data: { provider_reference: "CDH-422" } }) })).toEqual({
      responseStatus: "failed",
      providerStatus: "true",
      deliveryStatus: "failed",
      actualProviderReference: "CDH-422",
    });
  });

  it("keeps fallback references distinct from actual provider references", () => {
    expect(providerReferenceForStorage("DVH-ORDER", null)).toBe("CDH-DVH-ORDER");
    expect(providerReferenceForStorage("DVH-ORDER", "CDH-ACTUAL")).toBe("CDH-ACTUAL");
  });

  it("does not claim final delivery for a non-JSON success body", () => {
    expect(assessCheapDataHubResponse({ httpStatus: 200, payloadText: "Data Purchase Successful" }).deliveryStatus).toBe("unknown");
  });
});
