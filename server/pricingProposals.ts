import { and, desc, eq, like, notInArray } from "drizzle-orm";
import { dataPlans, pricingProposals } from "../drizzle/schema";
import { getDb, BusinessRuleError } from "./db";
import { buildAirtimeProductProposals, buildUnavailableProductProposals, calculateProgressiveProposal, getConfirmedPaystackFeeConfigs, type PricingProposal } from "./progressivePricing";

function proposalValues(proposal: PricingProposal) {
  return {
    productType: proposal.productType,
    productKey: proposal.productKey,
    displayName: proposal.displayName,
    currency: proposal.currency,
    providerCostKobo: proposal.providerCostKobo,
    providerCostVerified: proposal.providerCostVerified,
    profitRateBps: proposal.profitRateBps,
    minimumProfitKobo: proposal.minimumProfitKobo,
    targetProfitKobo: proposal.targetProfitKobo,
    paystackFeeKobo: proposal.paystackFeeKobo,
    walletSellingPriceKobo: proposal.walletSellingPriceKobo,
    paystackSellingPriceKobo: proposal.paystackSellingPriceKobo,
    walletExpectedNetProfitKobo: proposal.walletExpectedNetProfitKobo,
    paystackExpectedNetProfitKobo: proposal.paystackExpectedNetProfitKobo,
    internationalPaystackFeeKobo: proposal.internationalPaystackFeeKobo,
    internationalPaystackSellingPriceKobo: proposal.internationalPaystackSellingPriceKobo,
    internationalPaystackExpectedNetProfitKobo: proposal.internationalPaystackExpectedNetProfitKobo,
    status: proposal.status,
    unavailableReason: proposal.unavailableReason,
    sourceMetadata: proposal.sourceMetadata ? JSON.stringify(proposal.sourceMetadata) : null,
  };
}

export async function generatePricingProposals() {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const feeConfigs = getConfirmedPaystackFeeConfigs();
  const plans = await db.select().from(dataPlans).where(and(eq(dataPlans.isActive, true), eq(dataPlans.country, "NG")));
  const proposals: PricingProposal[] = plans.map(plan => calculateProgressiveProposal({ productType: "data", productKey: `data-plan:${plan.id}`, displayName: `${plan.network} ${plan.dataSize} · ${plan.validity}`, currency: plan.currency, providerCostKobo: plan.providerCostKobo, providerCostVerified: plan.providerCostVerified, sourceMetadata: { planId: plan.id, provider: plan.provider, providerBundleId: plan.providerBundleId } }, feeConfigs.local, feeConfigs.international));
  proposals.push(...buildAirtimeProductProposals(feeConfigs.local, feeConfigs.international));
  proposals.push(...buildUnavailableProductProposals());
  await db.transaction(async tx => {
    await tx.delete(pricingProposals).where(eq(pricingProposals.productKey, "catalog:airtime:airtime-products"));
    const currentDataKeys = plans.map(plan => `data-plan:${plan.id}`);
    if (currentDataKeys.length) {
      await tx.delete(pricingProposals).where(and(like(pricingProposals.productKey, "data-plan:%"), notInArray(pricingProposals.productKey, currentDataKeys)));
    }
    for (const proposal of proposals) {
      await tx.insert(pricingProposals).values(proposalValues(proposal)).onConflictDoUpdate({ target: pricingProposals.productKey, set: proposalValues(proposal) });
    }
  });
  return { count: proposals.length, verifiedCostCount: proposals.filter(proposal => proposal.providerCostVerified).length, feeConfigVerified: feeConfigs.local.verified && feeConfigs.international.verified, feeConfigSource: `${feeConfigs.local.source}; ${feeConfigs.international.source}` };
}

export async function listPricingProposals() {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  return db.select().from(pricingProposals).orderBy(desc(pricingProposals.updatedAt));
}
