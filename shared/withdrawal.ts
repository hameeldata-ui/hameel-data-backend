export const MIN_WITHDRAWAL_KOBO = 100_000;
export const WITHDRAWAL_FEE_KOBO = 5_000;

export type WithdrawalStatus = "pending" | "processing" | "paid" | "failed" | "reversed";
export type ProviderTransferStatus = "pending" | "success" | "failed" | "reversed" | "otp" | "received" | "abandoned" | "blocked" | "rejected";

export function calculateWithdrawalAmounts(amountKobo: number) {
  if (!Number.isInteger(amountKobo) || amountKobo < MIN_WITHDRAWAL_KOBO) {
    throw new Error("Minimum withdrawal amount is ₦1,000.");
  }
  return { amountKobo, feeKobo: WITHDRAWAL_FEE_KOBO, totalDebitKobo: amountKobo + WITHDRAWAL_FEE_KOBO };
}

export function canTransitionWithdrawal(from: WithdrawalStatus, to: WithdrawalStatus): boolean {
  if (from === "pending" && to === "processing") return true;
  if (from === "processing" && ["paid", "failed", "reversed"].includes(to)) return true;
  if (from === "paid" && to === "reversed") return true;
  return false;
}

export function isConclusiveProviderStatus(status: string): boolean {
  return ["success", "failed", "reversed", "abandoned", "blocked", "rejected"].includes(status);
}

export function shouldReuseTransferReference(status: string): boolean {
  return !isConclusiveProviderStatus(status);
}

export function canRestoreWithdrawal(status: WithdrawalStatus, hasRestoreLedger: boolean): boolean {
  return !hasRestoreLedger && (status === "processing" || status === "paid");
}

export function normalizeBankAccount(accountNumber: string): string {
  return accountNumber.replace(/\s+/g, "");
}

export function normalizeAccountName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function isValidTransferReference(reference: string): boolean {
  return reference.length >= 16 && reference.length <= 50 && /^[a-z0-9_-]+$/.test(reference);
}

export function withdrawalIdempotencyKey(userId: number, key: string): string {
  return `withdrawal:${userId}:${key}`;
}

export function withdrawalDebitIdempotencyKey(reference: string): string {
  return `withdrawal-debit:${reference}`;
}

export function withdrawalRestoreIdempotencyKey(reference: string): string {
  return `withdrawal-restore:${reference}`;
}
