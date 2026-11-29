import { describe, expect, it } from "vitest";
import { canCreateFulfillmentRecord, canMarkOrderPaid, canStartWalletPurchaseWithPendingPaystack } from "./safeguards";
import { getCheapDataHubMode } from "./providerMode";

const representativePlans = [
  { planId: 44, network: "MTN", data: "500MB", validity: "30 Days", apiCostNaira: 300, sellingPriceNaira: 360 },
  { planId: 17, network: "AIRTEL", data: "2GB", validity: "30 Days", apiCostNaira: 1490, sellingPriceNaira: 1790 },
  { planId: 36, network: "GLO", data: "1GB", validity: "30 Days", apiCostNaira: 425, sellingPriceNaira: 510 },
] as const;

describe("controlled CheapDataHub MOCK validation fixtures", () => {
  it("uses the intended representative Plan IDs and confirmed API costs", () => {
    expect(representativePlans).toEqual([
      expect.objectContaining({ planId: 44, network: "MTN", apiCostNaira: 300 }),
      expect.objectContaining({ planId: 17, network: "AIRTEL", apiCostNaira: 1490 }),
      expect.objectContaining({ planId: 36, network: "GLO", apiCostNaira: 425 }),
    ]);
    expect(representativePlans.some((plan) => plan.planId === 78 || plan.planId === 81)).toBe(false);
  });

  it.each(representativePlans)("calculates the proposed price and profit for Plan ID $planId", (plan) => {
    expect(plan.sellingPriceNaira).toBe(Math.ceil((plan.apiCostNaira * 1.2) / 10) * 10);
    expect(plan.sellingPriceNaira - plan.apiCostNaira).toBeGreaterThan(0);
  });

  it("keeps the Wallet purchase and MOCK fulfillment gates in the expected order", () => {
    expect(getCheapDataHubMode(undefined, "mock")).toBe("mock");
    expect(canStartWalletPurchaseWithPendingPaystack(false)).toBe(true);
    expect(canMarkOrderPaid("verified", "pending")).toBe(true);
    expect(canCreateFulfillmentRecord("paid", false)).toBe(true);
    expect(canCreateFulfillmentRecord("paid", true)).toBe(false);
  });

  it("blocks duplicate wallet routing and duplicate MOCK fulfillment claims", () => {
    expect(canStartWalletPurchaseWithPendingPaystack(true)).toBe(false);
    expect(canCreateFulfillmentRecord("paid", true)).toBe(false);
  });
});
