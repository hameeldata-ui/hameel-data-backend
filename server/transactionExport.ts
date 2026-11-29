import { z } from "zod";

export const transactionExportFilterSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.enum(["pending", "completed", "failed", "reversed"]).optional(),
  type: z.enum(["topup", "purchase", "refund", "adjustment"]).optional(),
  references: z.array(z.string().trim().min(1).max(100)).min(1).max(100).optional(),
}).optional();

export type TransactionExportFilters = z.infer<Exclude<typeof transactionExportFilterSchema, undefined>> | undefined;

export type TransactionExportRow = {
  reference: string;
  createdAt: Date;
  type: "topup" | "purchase" | "refund" | "adjustment";
  amountKobo: number;
  direction: "credit" | "debit";
  status: "pending" | "completed" | "failed" | "reversed";
  balanceAfterKobo: number;
  narration: string;
  relatedOrderReference: string | null;
};

export type TransactionExportSourceRow = Omit<TransactionExportRow, "relatedOrderReference"> & {
  id: number;
  idempotencyKey: string;
};

export function mapTransactionExportRows(
  transactions: TransactionExportSourceRow[],
  relatedOrders: Array<{ reference: string; walletTransactionId: number | null }>,
): TransactionExportRow[] {
  const orderByWalletTransactionId = new Map(relatedOrders.filter(order => order.walletTransactionId !== null).map(order => [order.walletTransactionId as number, order.reference]));
  const permittedOrderReferences = new Set(relatedOrders.map(order => order.reference));
  return transactions.map(transaction => {
    const refundOrderReference = transaction.idempotencyKey.startsWith("wallet-refund:") ? transaction.idempotencyKey.slice("wallet-refund:".length) : null;
    return {
      reference: transaction.reference,
      createdAt: transaction.createdAt,
      type: transaction.type,
      amountKobo: transaction.amountKobo,
      direction: transaction.direction,
      status: transaction.status,
      balanceAfterKobo: transaction.balanceAfterKobo,
      narration: transaction.narration,
      relatedOrderReference: orderByWalletTransactionId.get(transaction.id) ?? (refundOrderReference && permittedOrderReferences.has(refundOrderReference) ? refundOrderReference : null),
    };
  });
}

function utcDateBounds(filters?: TransactionExportFilters) {
  return {
    start: filters?.startDate ? Date.parse(`${filters.startDate}T00:00:00.000Z`) : Number.NEGATIVE_INFINITY,
    end: filters?.endDate ? Date.parse(`${filters.endDate}T23:59:59.999Z`) : Number.POSITIVE_INFINITY,
  };
}

export function filterTransactionExportRows(rows: TransactionExportRow[], filters?: TransactionExportFilters) {
  const { start, end } = utcDateBounds(filters);
  return rows.filter(row => {
    const timestamp = row.createdAt.getTime();
    return timestamp >= start && timestamp <= end && (!filters?.status || row.status === filters.status) && (!filters?.type || row.type === filters.type) && (!filters?.references || filters.references.includes(row.reference));
  });
}

function csvCell(value: string) {
  const formulaSafe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(formulaSafe) ? `"${formulaSafe.replaceAll('"', '""')}"` : formulaSafe;
}

export function serializeTransactionExportCsv(rows: TransactionExportRow[]) {
  const headers = ["transaction_reference", "date_time_utc", "type", "amount_ngn", "direction", "status", "balance_after_ngn", "narration", "related_order_reference"];
  const body = rows.map(row => [
    row.reference,
    row.createdAt.toISOString(),
    row.type,
    (row.amountKobo / 100).toFixed(2),
    row.direction,
    row.status,
    (row.balanceAfterKobo / 100).toFixed(2),
    row.narration,
    row.relatedOrderReference ?? "",
  ].map(value => csvCell(String(value))).join(","));
  return [headers.join(","), ...body].join("\n");
}

export function transactionExportFileName(scope: "admin" | "customer") {
  return `data-vendor-hub-${scope}-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
}
