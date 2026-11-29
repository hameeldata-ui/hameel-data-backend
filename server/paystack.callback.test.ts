import { describe, expect, it } from "vitest";
import { getPaystackCallbackReference } from "../shared/paystackCallback";

describe("Paystack callback reference parsing", () => {
  it("accepts the standard reference parameter", () => {
    expect(getPaystackCallbackReference("reference=TOPUP-ABC123")).toBe("TOPUP-ABC123");
  });

  it("accepts Paystack's trxref fallback without trusting unrelated parameters", () => {
    expect(getPaystackCallbackReference("trxref=TOPUP-ABC123&status=success")).toBe("TOPUP-ABC123");
    expect(getPaystackCallbackReference("/wallet/add-money/complete?trxref=TOPUP-ABC123")).toBe("TOPUP-ABC123");
    expect(getPaystackCallbackReference("status=success")).toBe("");
  });
});
