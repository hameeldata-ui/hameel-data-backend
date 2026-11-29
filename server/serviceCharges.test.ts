import { describe, expect, it } from "vitest";
import { calculateAirtimePricing, calculateBillTotal, DEFAULT_SERVICE_CHARGES, previewBillCheckout } from "./serviceCharges";

describe("Service Charges", () => {
  it("uses the approved default charges", () => {
    expect(DEFAULT_SERVICE_CHARGES).toEqual({ electricity: 100, cable: 50, airtime: 0, waec: 700, jamb: 500, neco: 300 });
  });

  it("adds the service charge to the bill amount", () => {
    expect(calculateBillTotal(1_000, 100)).toEqual({ billAmount: 1_000, serviceCharge: 100, total: 1_100 });
    expect(calculateBillTotal(500, 0).total).toBe(500);
  });

  it("rejects negative or fractional amounts", () => {
    expect(() => calculateBillTotal(-1, 100)).toThrow();
    expect(() => calculateBillTotal(1_000, 10.5)).toThrow();
  });

  it("returns the electricity breakdown in preview mode without provider execution", () => {
    expect(previewBillCheckout({ type: "electricity", billAmount: 5_000, serviceCharge: 100 })).toMatchObject({
      billAmount: 5_000,
      serviceCharge: 100,
      total: 5_100,
      provider: "CheapDataHub",
      previewOnly: true,
      status: "validated",
    });
  });

  it("calculates the approved education totals", () => {
    expect(previewBillCheckout({ type: "waec", billAmount: 2_800, serviceCharge: 700 }).total).toBe(3_500);
    expect(previewBillCheckout({ type: "jamb", billAmount: 7_000, serviceCharge: 500 }).total).toBe(7_500);
    expect(previewBillCheckout({ type: "neco", billAmount: 900, serviceCharge: 300 }).total).toBe(1_200);
  });

  it("keeps Airtime customer pricing at face value and retains the approved discount assumptions", () => {
    expect(calculateAirtimePricing("MTN", 10_000)).toEqual({ network: "MTN", sellingPriceKobo: 10_000, providerCostKobo: 9_750, profitKobo: 250 });
    expect(calculateAirtimePricing("GLO", 10_000).profitKobo).toBe(350);
    expect(calculateAirtimePricing("AIRTEL", 10_000).profitKobo).toBe(250);
    expect(calculateAirtimePricing("9MOBILE", 10_000).profitKobo).toBe(300);
  });
});
