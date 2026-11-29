import { describe, expect, it } from "vitest";
import { isCustomerPurchasableDataPlan } from "./db";

function plan(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    network: "MTN",
    country: "NG",
    provider: "cheapdatahub",
    currency: "NGN",
    providerBundleId: "43",
    name: "110MB Gifting",
    dataSize: "110MB",
    validity: "1 Day",
    sellingPriceKobo: 12000,
    providerCostKobo: 9900,
    providerCostVerified: true,
    isActive: true,
    sortOrder: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as any;
}

describe("customer data plan eligibility", () => {
  it("keeps a verified active CheapDataHub plan purchasable", () => {
    expect(isCustomerPurchasableDataPlan(plan())).toBe(true);
  });

  it("hides the known unavailable GLO bundle 42", () => {
    expect(isCustomerPurchasableDataPlan(plan({ network: "Glo", providerBundleId: "42" }))).toBe(false);
  });

  it("hides unverified, invalidly mapped, and loss-making plans", () => {
    expect(isCustomerPurchasableDataPlan(plan({ providerCostVerified: false }))).toBe(false);
    expect(isCustomerPurchasableDataPlan(plan({ providerBundleId: null }))).toBe(false);
    expect(isCustomerPurchasableDataPlan(plan({ sellingPriceKobo: 9000 }))).toBe(false);
  });

  it("hides inactive, non-Nigerian, and non-CheapDataHub plans", () => {
    expect(isCustomerPurchasableDataPlan(plan({ isActive: false }))).toBe(false);
    expect(isCustomerPurchasableDataPlan(plan({ country: "GH" }))).toBe(false);
    expect(isCustomerPurchasableDataPlan(plan({ provider: "other-provider" }))).toBe(false);
  });
});
