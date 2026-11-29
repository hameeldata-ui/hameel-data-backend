import { describe, expect, it } from "vitest";
import { filterFulfillmentEvidenceByOutcome, filterFulfillmentEvidenceRows, serializeFulfillmentEvidenceCsv, summarizeFulfillmentEvidence, type FulfillmentEvidenceRow } from "./fulfillmentEvidence";

const row: FulfillmentEvidenceRow = {
  orderReference: "DVH-1",
  providerReference: null,
  providerHttpStatus: 200,
  providerStatus: "true",
  providerResponse: '{"status":"true","message":"Data Purchase Successful"}',
  reconciliationOutcome: "accepted",
  fulfillmentStatus: "accepted",
  paymentStatus: "paid",
  orderCreatedAt: new Date("2026-08-28T12:00:00.000Z"),
  fulfillmentCreatedAt: new Date("2026-08-28T12:00:01.000Z"),
  fulfilledAt: null,
  eventCreatedAt: null,
  eventProcessedAt: null,
  idempotencyKey: "fulfillment:DVH-1",
};

describe("CheapDataHub fulfillment evidence CSV", () => {
  it("exports all persisted evidence columns without credentials", () => {
    const csv = serializeFulfillmentEvidenceCsv([row]);
    expect(csv.split("\n")[0]).toBe("order_reference,provider_reference,provider_http_status,provider_status,provider_response,reconciliation_outcome,fulfillment_status,payment_status,order_created_at,fulfillment_created_at,fulfilled_at,provider_event_created_at,provider_event_processed_at,idempotency_key");
    expect(csv).toContain("DVH-1,,200,true");
    expect(csv).toContain("accepted,accepted,paid");
    expect(csv).toContain("fulfillment:DVH-1");
    expect(csv).not.toMatch(/API_KEY|WEBHOOK_SECRET|Bearer/i);
  });

  it("filters by inclusive UTC order-created dates", () => {
    const filtered = filterFulfillmentEvidenceRows([
      row,
      { ...row, orderReference: "DVH-2", orderCreatedAt: new Date("2026-08-29T00:00:00.000Z") },
    ], { startDate: "2026-08-28", endDate: "2026-08-28" });
    expect(filtered.map(item => item.orderReference)).toEqual(["DVH-1"]);
  });

  it("filters by outcome and summarizes the filtered records", () => {
    const rows = [row, { ...row, orderReference: "DVH-2", reconciliationOutcome: "confirmed" }, { ...row, orderReference: "DVH-3", reconciliationOutcome: "failed" }];
    expect(filterFulfillmentEvidenceByOutcome(rows, "confirmed").map(item => item.orderReference)).toEqual(["DVH-2"]);
    expect(summarizeFulfillmentEvidence(rows)).toEqual({ total: 3, accepted: 1, confirmed: 1, failed: 1, unknown: 0 });
  });

  it("escapes provider response commas, quotes, and line breaks safely", () => {
    const csv = serializeFulfillmentEvidenceCsv([{ ...row, providerResponse: 'message: "accepted",\nnext' }]);
    expect(csv).toContain('"message: ""accepted"",\nnext"');
  });
});
