export const SERVICE_CHARGE_TYPES = ["electricity", "cable", "airtime", "waec", "jamb", "neco"] as const;
export type ServiceChargeType = typeof SERVICE_CHARGE_TYPES[number];

export const DEFAULT_SERVICE_CHARGES: Record<ServiceChargeType, number> = {
  electricity: 100,
  cable: 50,
  airtime: 0,
  waec: 700,
  jamb: 500,
  neco: 300,
};

export const AIRTIME_COST_RATES = {
  MTN: 0.975,
  GLO: 0.965,
  AIRTEL: 0.975,
  "9MOBILE": 0.97,
} as const;
export type AirtimeNetwork = keyof typeof AIRTIME_COST_RATES;

export function calculateAirtimePricing(network: AirtimeNetwork, faceValueKobo: number) {
  if (!Number.isInteger(faceValueKobo) || faceValueKobo < 5_000) throw new Error("Airtime face value must be at least ₦50.");
  const providerCostKobo = Math.round(faceValueKobo * AIRTIME_COST_RATES[network]);
  return { network, sellingPriceKobo: faceValueKobo, providerCostKobo, profitKobo: faceValueKobo - providerCostKobo };
}

export type BillTotal = {
  billAmount: number;
  serviceCharge: number;
  total: number;
};

export function calculateBillTotal(billAmount: number, serviceCharge: number): BillTotal {
  if (!Number.isInteger(billAmount) || billAmount < 0) throw new Error("Bill amount must be a non-negative whole Naira amount.");
  if (!Number.isInteger(serviceCharge) || serviceCharge < 0) throw new Error("Service charge must be a non-negative whole Naira amount.");
  return { billAmount, serviceCharge, total: billAmount + serviceCharge };
}

export function previewBillCheckout(input: { type: ServiceChargeType; billAmount: number; serviceCharge: number }) {
  const total = calculateBillTotal(input.billAmount, input.serviceCharge);
  return {
    ...total,
    type: input.type,
    provider: "CheapDataHub" as const,
    previewOnly: true as const,
    status: "validated" as const,
    message: "Checkout details validated. Preview mode made no payment and no CheapDataHub provider call.",
  };
}
