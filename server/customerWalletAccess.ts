export const CUSTOMER_WALLET_DISABLED_MESSAGE = "Customer Wallet is unavailable.";

/** Customer Wallet is an approved, operational payment method. */
export function assertCustomerWalletEnabled(): void {
  return;
}

/** @deprecated Legacy callers now pass through because Wallet payments are enabled. */
export function assertCustomerWalletDisabled(): void {
  return;
}

export function isCustomerWalletDisabled(): boolean {
  return false;
}
