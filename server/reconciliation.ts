export type ReconciliationDateRangeInput = {
  startDate?: string;
  endDate?: string;
};

export type ReconciliationWallet = {
  id: number;
  balanceKobo: number;
  status: string;
};

export type ReconciliationOrder = {
  id: number;
  walletTransactionId: number | null;
  idempotencyKey: string;
  paymentMethod: string;
  paymentStatus: string;
  status: string;
  fulfillmentStatus: string;
  sellingPriceKobo: number;
  createdAt?: Date | string;
};

export type ReconciliationLedger = {
  id: number;
  idempotencyKey: string;
  direction: string;
  status: string;
  amountKobo: number;
  createdAt?: Date | string;
};

export type ReconciliationPayment = {
  id: number;
  orderId: number | null;
  walletTransactionId: number | null;
  purpose: string;
  provider: string;
  status: string;
  amountKobo: number;
  createdAt?: Date | string;
};

export type ReconciliationFulfillment = {
  id: number;
  orderId: number;
  mode: string;
  status: string;
  deliveryStatus?: string;
  providerHttpStatus?: number | null;
  actualProviderReference?: string | null;
  createdAt?: Date | string;
};

function duplicateKeyCount(values: string[]): number {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Array.from(counts.values()).filter(count => count > 1).reduce((total, count) => total + count - 1, 0);
}

function parseUtcDate(value: string | undefined, label: string): Date | undefined {
  if (!value) return undefined;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const localeMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!isoMatch && !localeMatch) throw new Error(`${label} must use YYYY-MM-DD format.`);
  const [year, month, day] = isoMatch ? [Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])] : [Number(localeMatch![3]), Number(localeMatch![1]), Number(localeMatch![2])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new Error(`${label} is not a valid calendar date.`);
  return date;
}

export function normalizeReconciliationDateRange(input: ReconciliationDateRangeInput = {}) {
  const startAt = parseUtcDate(input.startDate, "Start date");
  const endDate = parseUtcDate(input.endDate, "End date");
  const endExclusive = endDate ? new Date(endDate.getTime() + 24 * 60 * 60 * 1000) : undefined;
  if (startAt && endExclusive && startAt >= endExclusive) throw new Error("Start date must be on or before end date.");
  return { startAt, endExclusive };
}

function isWithinDateRange(createdAt: Date | string | undefined, range: ReturnType<typeof normalizeReconciliationDateRange>): boolean {
  if (!range.startAt && !range.endExclusive) return true;
  if (!createdAt) return false;
  const timestamp = new Date(createdAt).getTime();
  return Number.isFinite(timestamp) && (!range.startAt || timestamp >= range.startAt.getTime()) && (!range.endExclusive || timestamp < range.endExclusive.getTime());
}

export function calculateWalletReconciliation(input: {
  wallets: ReconciliationWallet[];
  orders: ReconciliationOrder[];
  ledger: ReconciliationLedger[];
  payments: ReconciliationPayment[];
  fulfillments: ReconciliationFulfillment[];
  dateRange?: ReconciliationDateRangeInput;
}) {
  const range = normalizeReconciliationDateRange(input.dateRange);
  const orders = input.orders.filter(order => isWithinDateRange(order.createdAt, range));
  const ledger = input.ledger.filter(entry => isWithinDateRange(entry.createdAt, range));
  const walletOrders = orders.filter(order => order.paymentMethod === "wallet");
  const walletLedger = ledger.filter(entry => entry.direction === "debit" || entry.direction === "credit");
  const walletPayments = input.payments.filter(payment => payment.provider === "wallet" || payment.purpose === "data_order");
  const paymentByOrder = new Map(walletPayments.filter(payment => payment.orderId !== null).map(payment => [payment.orderId as number, payment]));
  const ledgerById = new Map(input.ledger.map(entry => [entry.id, entry]));
  const fulfillmentByOrder = new Map(input.fulfillments.map(record => [record.orderId, record]));

  const mismatchOrderReferences = walletOrders.filter(order => {
    const payment = paymentByOrder.get(order.id);
    const ledger = order.walletTransactionId === null ? undefined : ledgerById.get(order.walletTransactionId);
    const fulfillment = fulfillmentByOrder.get(order.id);
    const paymentMismatch = !payment || payment.provider !== "wallet" || payment.status !== "verified" || payment.amountKobo !== order.sellingPriceKobo;
    const ledgerMismatch = !ledger || ledger.direction !== "debit" || ledger.status !== "completed" || ledger.amountKobo !== order.sellingPriceKobo;
    const fulfillmentMismatch = order.paymentStatus === "paid"
      ? !fulfillment || fulfillment.status !== "succeeded" || fulfillment.deliveryStatus !== "confirmed"
      : Boolean(fulfillment);
    return paymentMismatch || ledgerMismatch || fulfillmentMismatch;
  }).map(order => order.id);

  const duplicateOrderIdempotencyAnomalies = duplicateKeyCount(walletOrders.map(order => order.idempotencyKey));
  const duplicateLedgerIdempotencyAnomalies = duplicateKeyCount(walletLedger.map(entry => entry.idempotencyKey));
  const duplicateAnomalies = duplicateOrderIdempotencyAnomalies + duplicateLedgerIdempotencyAnomalies;

  return {
    walletBalanceKobo: input.wallets.reduce((total, wallet) => total + wallet.balanceKobo, 0),
    totalCompletedDebitsKobo: walletLedger.filter(entry => entry.direction === "debit" && entry.status === "completed").reduce((total, entry) => total + entry.amountKobo, 0),
    totalCompletedCreditsKobo: walletLedger.filter(entry => entry.direction === "credit" && entry.status === "completed").reduce((total, entry) => total + entry.amountKobo, 0),
    paidWalletOrders: walletOrders.filter(order => order.paymentStatus === "paid").length,
    fulfilledWalletOrders: walletOrders.filter(order => order.fulfillmentStatus === "fulfilled").length,
    pendingInterruptedOrders: walletOrders.filter(order => order.paymentStatus === "pending" || order.status === "pending_payment" || order.status === "processing" || order.status === "accepted" || order.fulfillmentStatus === "pending" || order.fulfillmentStatus === "processing" || order.fulfillmentStatus === "accepted").length,
    failedOrders: walletOrders.filter(order => order.paymentStatus === "failed" || order.status === "failed" || order.fulfillmentStatus === "failed").length,
    nonCompletedLedgerRows: ledger.filter(entry => entry.status !== "completed").length,
    duplicateAnomalies,
    mismatchCount: mismatchOrderReferences.length,
    mismatchOrderIds: mismatchOrderReferences,
  };
}
