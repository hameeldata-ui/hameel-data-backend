export type PricingProductType = "data" | "airtime" | "electricity" | "cable" | "education";

export type PaystackFeeConfig = {
  percentageBps: number;
  fixedKobo: number;
  fixedFeeThresholdKobo: number;
  capKobo: number | null;
  verified: boolean;
  source: string;
};

export type PricingInput = {
  productType: PricingProductType;
  productKey: string;
  displayName: string;
  currency: string;
  providerCostKobo: number | null;
  providerCostVerified: boolean;
  sourceMetadata?: Record<string, unknown>;
};

export type PricingProposal = PricingInput & {
  profitRateBps: number | null;
  minimumProfitKobo: number | null;
  targetProfitKobo: number | null;
  paystackFeeKobo: number | null;
  paystackSellingPriceKobo: number | null;
  paystackExpectedNetProfitKobo: number | null;
  internationalPaystackFeeKobo: number | null;
  internationalPaystackSellingPriceKobo: number | null;
  internationalPaystackExpectedNetProfitKobo: number | null;
  walletSellingPriceKobo: number | null;
  walletExpectedNetProfitKobo: number | null;
  status: "pending_review" | "unavailable";
  unavailableReason: string | null;
};

const TIERS = [
  { maxNaira: 300, rateBps: 2_000, minimumProfitKobo: 4_000 },
  { maxNaira: 1_000, rateBps: 1_800, minimumProfitKobo: 7_000 },
  { maxNaira: 3_000, rateBps: 1_600, minimumProfitKobo: 18_000 },
  { maxNaira: 5_000, rateBps: 1_500, minimumProfitKobo: 45_000 },
  { maxNaira: 10_000, rateBps: 1_400, minimumProfitKobo: 80_000 },
  { maxNaira: 20_000, rateBps: 1_300, minimumProfitKobo: 150_000 },
  { maxNaira: Number.POSITIVE_INFINITY, rateBps: 1_200, minimumProfitKobo: 250_000 },
] as const;

const AIRTIME_MINIMUM_PROFITS_KOBO = [1_000, 2_000, 5_000, 10_000, 20_000, 40_000, 70_000] as const;

export const PAYSTACK_LOCAL_FEE_CONFIG: PaystackFeeConfig = {
  percentageBps: 150,
  fixedKobo: 10_000,
  fixedFeeThresholdKobo: 250_000,
  capKobo: 200_000,
  verified: true,
  source: "confirmed Paystack Nigeria local NGN rules",
};

export const PAYSTACK_INTERNATIONAL_FEE_CONFIG: PaystackFeeConfig = {
  percentageBps: 390,
  fixedKobo: 10_000,
  fixedFeeThresholdKobo: 0,
  capKobo: null,
  verified: true,
  source: "confirmed Paystack international card rules",
};

export function getConfirmedPaystackFeeConfigs() {
  return { local: PAYSTACK_LOCAL_FEE_CONFIG, international: PAYSTACK_INTERNATIONAL_FEE_CONFIG };
}

export function getProgressiveTier(providerCostKobo: number) {
  if (!Number.isInteger(providerCostKobo) || providerCostKobo < 100) throw new Error("Provider cost must be at least ₦1.00.");
  const costNaira = providerCostKobo / 100;
  return TIERS.find(tier => costNaira <= tier.maxNaira) ?? TIERS[TIERS.length - 1];
}

export function getAirtimeMinimumProfitKobo(providerCostKobo: number) {
  const tierIndex = TIERS.findIndex(tier => providerCostKobo / 100 <= tier.maxNaira);
  return AIRTIME_MINIMUM_PROFITS_KOBO[tierIndex < 0 ? AIRTIME_MINIMUM_PROFITS_KOBO.length - 1 : tierIndex];
}

export function roundUpNaira(kobo: number) {
  return Math.ceil(kobo / 100) * 100;
}

/** Retained for compatibility with tests/tools that provide an explicit verified fee config. */
export function loadPaystackFeeConfig(env: NodeJS.ProcessEnv = process.env): PaystackFeeConfig | null {
  if (env.PAYSTACK_FEE_PERCENT_BPS === undefined || env.PAYSTACK_FEE_FIXED_KOBO === undefined) return null;
  const percent = Number(env.PAYSTACK_FEE_PERCENT_BPS);
  const fixed = Number(env.PAYSTACK_FEE_FIXED_KOBO);
  const capRaw = env.PAYSTACK_FEE_CAP_KOBO;
  const thresholdRaw = env.PAYSTACK_FEE_FIXED_THRESHOLD_KOBO;
  const cap = capRaw === undefined || capRaw.trim() === "" ? null : Number(capRaw);
  const fixedFeeThresholdKobo = thresholdRaw === undefined || thresholdRaw.trim() === "" ? 0 : Number(thresholdRaw);
  if (!Number.isInteger(percent) || percent < 0 || !Number.isInteger(fixed) || fixed < 0 || !Number.isInteger(fixedFeeThresholdKobo) || fixedFeeThresholdKobo < 0 || (cap !== null && (!Number.isInteger(cap) || cap < 0))) return null;
  return { percentageBps: percent, fixedKobo: fixed, fixedFeeThresholdKobo, capKobo: cap, verified: env.PAYSTACK_FEE_CONFIG_VERIFIED === "true", source: env.PAYSTACK_FEE_CONFIG_SOURCE ?? "server environment" };
}

export function calculatePaystackFeeKobo(amountKobo: number, config: PaystackFeeConfig) {
  const fixed = amountKobo >= config.fixedFeeThresholdKobo ? config.fixedKobo : 0;
  const uncapped = Math.ceil((amountKobo * config.percentageBps) / 10_000) + fixed;
  return config.capKobo === null ? uncapped : Math.min(uncapped, config.capKobo);
}

export function solvePaystackSellingPriceKobo(costKobo: number, targetProfitKobo: number, config: PaystackFeeConfig) {
  let selling = roundUpNaira(costKobo + targetProfitKobo);
  for (let i = 0; i < 30; i += 1) {
    const fee = calculatePaystackFeeKobo(selling, config);
    const next = roundUpNaira(costKobo + targetProfitKobo + fee);
    if (next === selling) return { sellingPriceKobo: selling, feeKobo: fee, expectedNetProfitKobo: selling - costKobo - fee };
    selling = next;
  }
  const fee = calculatePaystackFeeKobo(selling, config);
  return { sellingPriceKobo: selling, feeKobo: fee, expectedNetProfitKobo: selling - costKobo - fee };
}

export function calculateProgressiveProposal(input: PricingInput, localFeeConfig: PaystackFeeConfig | null, internationalFeeConfig: PaystackFeeConfig | null = null): PricingProposal {
  const empty = { paystackFeeKobo: null, paystackSellingPriceKobo: null, paystackExpectedNetProfitKobo: null, internationalPaystackFeeKobo: null, internationalPaystackSellingPriceKobo: null, internationalPaystackExpectedNetProfitKobo: null };
  if (!input.providerCostVerified || input.providerCostKobo === null || input.providerCostKobo < 100) {
    return { ...input, profitRateBps: null, minimumProfitKobo: null, targetProfitKobo: null, ...empty, walletSellingPriceKobo: null, walletExpectedNetProfitKobo: null, status: "unavailable", unavailableReason: "Provider API cost is missing or unverified; no proposed selling price was calculated." };
  }
  const tier = getProgressiveTier(input.providerCostKobo);
  const minimumProfitKobo = input.productType === "airtime" ? getAirtimeMinimumProfitKobo(input.providerCostKobo) : tier.minimumProfitKobo;
  const targetProfitKobo = Math.max(Math.ceil((input.providerCostKobo * tier.rateBps) / 10_000), minimumProfitKobo);
  const walletSellingPriceKobo = roundUpNaira(input.providerCostKobo + targetProfitKobo);
  const walletExpectedNetProfitKobo = walletSellingPriceKobo - input.providerCostKobo;
  if (!localFeeConfig?.verified || !internationalFeeConfig?.verified) {
    return { ...input, profitRateBps: tier.rateBps, minimumProfitKobo, targetProfitKobo, ...empty, walletSellingPriceKobo, walletExpectedNetProfitKobo, status: "pending_review", unavailableReason: "Paystack fee configuration is not verified; Paystack selling prices remain pending review." };
  }
  const local = solvePaystackSellingPriceKobo(input.providerCostKobo, targetProfitKobo, localFeeConfig);
  const international = solvePaystackSellingPriceKobo(input.providerCostKobo, targetProfitKobo, internationalFeeConfig);
  return { ...input, profitRateBps: tier.rateBps, minimumProfitKobo, targetProfitKobo, paystackFeeKobo: local.feeKobo, paystackSellingPriceKobo: local.sellingPriceKobo, paystackExpectedNetProfitKobo: local.expectedNetProfitKobo, internationalPaystackFeeKobo: international.feeKobo, internationalPaystackSellingPriceKobo: international.sellingPriceKobo, internationalPaystackExpectedNetProfitKobo: international.expectedNetProfitKobo, walletSellingPriceKobo, walletExpectedNetProfitKobo, status: "pending_review", unavailableReason: null };
}

export function buildUnavailableProductProposals() {
  return (["electricity", "cable", "education"] as const).flatMap(productType => {
    const names = productType === "education" ? ["WAEC PIN", "NECO PIN", "NABTEB PIN", "JAMB PIN (Coming Soon)"] : [productType === "cable" ? "DStv / GOtv / Startimes" : `${productType[0].toUpperCase()}${productType.slice(1)} products`];
    return names.map(name => calculateProgressiveProposal({ productType, productKey: `catalog:${productType}:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, displayName: name, currency: "NGN", providerCostKobo: null, providerCostVerified: false, sourceMetadata: { reason: productType === "education" && name.startsWith("JAMB") ? "coming_soon" : "no_verified_catalog_cost" } }, null, null));
  });
}

export function buildAirtimeProductProposals(localFeeConfig: PaystackFeeConfig | null, internationalFeeConfig: PaystackFeeConfig | null = null) {
  const networks = [["MTN", 0.975], ["GLO", 0.965], ["AIRTEL", 0.975], ["9MOBILE", 0.97]] as const;
  const faceValuesNaira = [50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000];
  return networks.flatMap(([network, rate]) => faceValuesNaira.map(faceValueNaira => calculateProgressiveProposal({ productType: "airtime", productKey: `airtime:${network}:${faceValueNaira}`, displayName: `${network} Airtime ₦${faceValueNaira.toLocaleString("en-NG")}`, currency: "NGN", providerCostKobo: Math.round(faceValueNaira * 100 * rate), providerCostVerified: true, sourceMetadata: { source: "existing AIRTIME_COST_RATES", network, faceValueNaira, discountRate: 1 - rate } }, localFeeConfig, internationalFeeConfig)));
}
