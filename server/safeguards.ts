export function canCreateFulfillmentRecord(paymentStatus: string, alreadyHasRecord: boolean): boolean {
  return paymentStatus === "paid" && !alreadyHasRecord;
}

export function isExactPaystackPayment(
  expected: { reference: string; amountKobo: number; currency: string },
  actual: { reference: string; amountKobo: number; currency: string; status: string },
): boolean {
  return actual.status === "success" && actual.reference === expected.reference && actual.amountKobo === expected.amountKobo && actual.currency === expected.currency;
}

export function canRestartPaystackOrder(orderStatus: string, paymentStatus: string): boolean {
  return orderStatus === "failed" && paymentStatus === "failed";
}

export function canVerifyInitializedPayment(paymentStatus: string): boolean {
  return paymentStatus === "initialized";
}

export function canApplyWalletCredit(paymentStatus: string, walletCreditAlreadyExists: boolean): boolean {
  return paymentStatus === "verified" && !walletCreditAlreadyExists;
}

export function canMarkOrderPaid(paymentStatus: string, orderPaymentStatus: string): boolean {
  return paymentStatus === "verified" && orderPaymentStatus === "pending";
}

export function canStartWalletPurchaseWithPendingPaystack(hasPendingEquivalentPaystackOrder: boolean): boolean {
  return !hasPendingEquivalentPaystackOrder;
}

export function canRefundFailedWalletOrder(input: {
  paymentMethod: string;
  paymentStatus: string;
  fulfillmentSucceeded: boolean;
  walletTransactionId: number | null;
  refundAlreadyExists: boolean;
}): boolean {
  return input.paymentMethod === "wallet"
    && input.paymentStatus === "paid"
    && !input.fulfillmentSucceeded
    && input.walletTransactionId !== null
    && !input.refundAlreadyExists;
}

export function walletRefundIdempotencyKey(orderReference: string): string {
  return `wallet-refund:${orderReference}`;
}

export function walletRefundReference(orderReference: string): string {
  return `REFUND-${orderReference}`;
}
