export function calculateWalletFeeKobo(baseAmountKobo: number): number {
  if (!Number.isInteger(baseAmountKobo) || baseAmountKobo < 0) throw new Error("Base amount must be a non-negative whole kobo amount.");
  return Math.round(baseAmountKobo * 0.09);
}

export function calculateWalletTotalKobo(baseAmountKobo: number): number {
  return baseAmountKobo + calculateWalletFeeKobo(baseAmountKobo);
}

// Backward-compatible names used by the existing Airtime flow.
export const calculateWalletAirtimeFeeKobo = calculateWalletFeeKobo;
export const calculateWalletAirtimeTotalKobo = calculateWalletTotalKobo;

/** HAMEEL DATA customer-facing Paystack markup: 1.5% + ₦100, capped at ₦2,000. */
export function calculatePaystackFeeKobo(baseAmountKobo: number): number {
  if (!Number.isInteger(baseAmountKobo) || baseAmountKobo < 0) throw new Error("Base amount must be a non-negative whole kobo amount.");
  return Math.min(Math.round(baseAmountKobo * 0.015) + 10_000, 200_000);
}

export function calculatePaystackTotalKobo(baseAmountKobo: number): number {
  return baseAmountKobo + calculatePaystackFeeKobo(baseAmountKobo);
}
