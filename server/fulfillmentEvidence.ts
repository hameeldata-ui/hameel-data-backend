export type FulfillmentEvidenceRow = {
  orderReference: string;
  providerReference: string | null;
  providerHttpStatus: number | null;
  providerStatus: string | null;
  providerResponse: string | null;
  reconciliationOutcome: string;
  fulfillmentStatus: string;
  paymentStatus: string;
  orderCreatedAt: Date | null;
  fulfillmentCreatedAt: Date | null;
  fulfilledAt: Date | null;
  eventCreatedAt: Date | null;
  eventProcessedAt: Date | null;
  idempotencyKey: string;
};

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const headers = [
  "order_reference",
  "provider_reference",
  "provider_http_status",
  "provider_status",
  "provider_response",
  "reconciliation_outcome",
  "fulfillment_status",
  "payment_status",
  "order_created_at",
  "fulfillment_created_at",
  "fulfilled_at",
  "provider_event_created_at",
  "provider_event_processed_at",
  "idempotency_key",
];

export function filterFulfillmentEvidenceRows(rows: FulfillmentEvidenceRow[], dateRange?: { startDate?: string; endDate?: string }): FulfillmentEvidenceRow[] {
  const start = dateRange?.startDate ? Date.parse(`${dateRange.startDate}T00:00:00.000Z`) : Number.NEGATIVE_INFINITY;
  const end = dateRange?.endDate ? Date.parse(`${dateRange.endDate}T23:59:59.999Z`) : Number.POSITIVE_INFINITY;
  return rows.filter(row => {
    const timestamp = row.orderCreatedAt?.getTime() ?? Number.NaN;
    return Number.isFinite(timestamp) && timestamp >= start && timestamp <= end;
  });
}

export type EvidenceOutcomeFilter = "all" | "accepted" | "confirmed" | "failed" | "unknown";

export function filterFulfillmentEvidenceByOutcome(rows: FulfillmentEvidenceRow[], outcome: EvidenceOutcomeFilter): FulfillmentEvidenceRow[] {
  return outcome === "all" ? rows : rows.filter(row => row.reconciliationOutcome === outcome);
}

export function summarizeFulfillmentEvidence(rows: FulfillmentEvidenceRow[]): Record<Exclude<EvidenceOutcomeFilter, "all">, number> & { total: number } {
  const summary = { total: rows.length, accepted: 0, confirmed: 0, failed: 0, unknown: 0 };
  for (const row of rows) {
    if (row.reconciliationOutcome in summary) summary[row.reconciliationOutcome as keyof typeof summary] += 1;
  }
  return summary;
}

export function serializeFulfillmentEvidenceCsv(rows: FulfillmentEvidenceRow[]): string {
  return [headers.join(","), ...rows.map(row => [
    row.orderReference,
    row.providerReference,
    row.providerHttpStatus,
    row.providerStatus,
    row.providerResponse,
    row.reconciliationOutcome,
    row.fulfillmentStatus,
    row.paymentStatus,
    row.orderCreatedAt,
    row.fulfillmentCreatedAt,
    row.fulfilledAt,
    row.eventCreatedAt,
    row.eventProcessedAt,
    row.idempotencyKey,
  ].map(csvCell).join(","))].join("\n");
}
