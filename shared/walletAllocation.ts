export type WalletSource = "monnify" | "user_transfer";

export type WalletBalances = Record<WalletSource, number>;

export type WalletDebitAllocation = {
  amountKobo: number;
  fromMonnifyKobo: number;
  fromUserTransferKobo: number;
  remainingMonnifyKobo: number;
  remainingUserTransferKobo: number;
};

/**
 * Allocates a purchase from Monnify first, then the internal user-transfer
 * balance. It is deliberately pure so it can be tested before wiring it into
 * the live wallet debit transaction.
 */
export function allocateMonnifyFirstDebit(
  balances: WalletBalances,
  amountKobo: number,
): WalletDebitAllocation {
  if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
    throw new Error("Wallet debit amount must be a positive integer in kobo.");
  }

  for (const value of [balances.monnify, balances.user_transfer]) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error("Wallet balances must be non-negative integer amounts in kobo.");
    }
  }

  const total = balances.monnify + balances.user_transfer;
  if (total < amountKobo) {
    throw new Error("Insufficient wallet balance.");
  }

  const fromMonnifyKobo = Math.min(balances.monnify, amountKobo);
  const fromUserTransferKobo = amountKobo - fromMonnifyKobo;

  return {
    amountKobo,
    fromMonnifyKobo,
    fromUserTransferKobo,
    remainingMonnifyKobo: balances.monnify - fromMonnifyKobo,
    remainingUserTransferKobo: balances.user_transfer - fromUserTransferKobo,
  };
}

export function totalWalletBalanceKobo(balances: WalletBalances): number {
  if (!Number.isSafeInteger(balances.monnify) || !Number.isSafeInteger(balances.user_transfer)) {
    throw new Error("Wallet balances must be integer amounts in kobo.");
  }
  return balances.monnify + balances.user_transfer;
}
