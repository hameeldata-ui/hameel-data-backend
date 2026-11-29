import { describe, expect, it } from "vitest";
import {
  calculatePaystackFeeKobo,
  calculateProgressiveProposal,
  getAirtimeMinimumProfitKobo,
  getConfirmedPaystackFeeConfigs,
  getProgressiveTier,
  loadPaystackFeeConfig,
  solvePaystackSellingPriceKobo,
} from "./progressivePricing";

describe("progressive profit pricing with confirmed Paystack fees", () => {
  it("uses the approved small, medium, and large progressive tiers", () => {
    expect(getProgressiveTier(30_000)).toMatchObject({ rateBps: 2_000, minimumProfitKobo: 4_000 });
    expect(getProgressiveTier(100_000)).toMatchObject({ rateBps: 1_800, minimumProfitKobo: 7_000 });
    expect(getProgressiveTier(250_000)).toMatchObject({ rateBps: 1_600, minimumProfitKobo: 18_000 });
    expect(getProgressiveTier(25_000_000)).toMatchObject({ rateBps: 1_200, minimumProfitKobo: 250_000 });
  });

  it("waives the ₦100 local fixed fee below ₦2,500", () => {
    const { local } = getConfirmedPaystackFeeConfigs();
    expect(calculatePaystackFeeKobo(249_900, local)).toBe(Math.ceil(249_900 * 150 / 10_000));
    expect(calculatePaystackFeeKobo(250_000, local)).toBe(Math.ceil(250_000 * 150 / 10_000) + 10_000);
  });

  it("caps local fees at ₦2,000", () => {
    const { local } = getConfirmedPaystackFeeConfigs();
    expect(calculatePaystackFeeKobo(2_000_000, local)).toBe(40_000);
    expect(calculatePaystackFeeKobo(20_000_000, local)).toBe(200_000);
  });

  it("solves the local Paystack price using the fee on the additional amount", () => {
    const { local } = getConfirmedPaystackFeeConfigs();
    const result = solvePaystackSellingPriceKobo(200_000, 40_000, local);
    expect(result.sellingPriceKobo % 100).toBe(0);
    expect(result.sellingPriceKobo).toBeGreaterThanOrEqual(200_000 + 40_000 + result.feeKobo);
    expect(result.expectedNetProfitKobo).toBeGreaterThanOrEqual(40_000);
  });

  it("calculates international cards at 3.9% plus ₦100", () => {
    const { international } = getConfirmedPaystackFeeConfigs();
    const result = solvePaystackSellingPriceKobo(100_000, 18_000, international);
    expect(result.feeKobo).toBe(calculatePaystackFeeKobo(result.sellingPriceKobo, international));
    expect(result.feeKobo).toBeGreaterThan(10_000);
    expect(result.expectedNetProfitKobo).toBeGreaterThanOrEqual(18_000);
  });

  it("keeps wallet pricing free of Paystack fees while calculating both card variants", () => {
    const configs = getConfirmedPaystackFeeConfigs();
    const proposal = calculateProgressiveProposal({ productType: "data", productKey: "wallet-card", displayName: "Data", currency: "NGN", providerCostKobo: 100_000, providerCostVerified: true }, configs.local, configs.international);
    expect(proposal.walletSellingPriceKobo).toBe(118_000);
    expect(proposal.walletExpectedNetProfitKobo).toBe(18_000);
    expect(proposal.paystackSellingPriceKobo).toBeTruthy();
    expect(proposal.internationalPaystackSellingPriceKobo).toBeTruthy();
    expect(proposal.paystackExpectedNetProfitKobo).toBeGreaterThanOrEqual(18_000);
    expect(proposal.internationalPaystackExpectedNetProfitKobo).toBeGreaterThanOrEqual(18_000);
  });

  it("uses the approved lower Airtime minimum-profit schedule only for Airtime", () => {
    expect(getAirtimeMinimumProfitKobo(30_000)).toBe(1_000);
    expect(getAirtimeMinimumProfitKobo(30_100)).toBe(2_000);
    expect(getAirtimeMinimumProfitKobo(100_100)).toBe(5_000);
    expect(getAirtimeMinimumProfitKobo(2_500_000)).toBe(70_000);
    const configs = getConfirmedPaystackFeeConfigs();
    const airtime = calculateProgressiveProposal({ productType: "airtime", productKey: "airtime:mtn:50", displayName: "MTN Airtime ₦50", currency: "NGN", providerCostKobo: 4_875, providerCostVerified: true }, configs.local, configs.international);
    const data = calculateProgressiveProposal({ productType: "data", productKey: "data:sample", displayName: "Sample Data", currency: "NGN", providerCostKobo: 4_875, providerCostVerified: true }, configs.local, configs.international);
    expect(airtime.minimumProfitKobo).toBe(1_000);
    expect(data.minimumProfitKobo).toBe(4_000);
    expect(airtime.targetProfitKobo).toBe(1_000);
    expect(data.targetProfitKobo).toBe(4_000);
  });

  it("does not invent prices for unavailable provider costs", () => {
    const proposal = calculateProgressiveProposal({ productType: "electricity", productKey: "meter", displayName: "Electricity", currency: "NGN", providerCostKobo: null, providerCostVerified: false }, getConfirmedPaystackFeeConfigs().local, getConfirmedPaystackFeeConfigs().international);
    expect(proposal.status).toBe("unavailable");
    expect(proposal.walletSellingPriceKobo).toBeNull();
    expect(proposal.paystackSellingPriceKobo).toBeNull();
    expect(proposal.internationalPaystackSellingPriceKobo).toBeNull();
  });

  it("keeps explicit environment-loader compatibility without treating missing values as fees", () => {
    expect(loadPaystackFeeConfig({})).toBeNull();
  });
});
