import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dbSource = readFileSync(new URL("./db.ts", import.meta.url), "utf8");
const schemaSource = readFileSync(new URL("../drizzle/schema.ts", import.meta.url), "utf8");
const panelSource = readFileSync(new URL("../client/src/components/RefundReviewPanel.tsx", import.meta.url), "utf8");

function helperSource(name: string, nextName: string) {
  const start = dbSource.indexOf(`export async function ${name}`);
  const end = dbSource.indexOf(`export async function ${nextName}`, start);
  return dbSource.slice(start, end === -1 ? undefined : end);
}

describe("method-aware refund safeguards", () => {
  it("keeps legacy review logging isolated while the active refund service owns financial mutations", () => {
    const source = helperSource("createRefundReviewLogIfNotExists", "listFailedOrdersForRefundReview");
    expect(source).toContain("review:${input.orderReference}");
    expect(source).toContain("onDuplicateKeyUpdate");
    expect(source).not.toContain("wallets.balanceKobo");
    expect(source).not.toContain("walletTransactions");
    expect(source).not.toContain("refundPaystackTransaction");
    expect(schemaSource).toContain('"refund_review_logs"');
    expect(schemaSource).toContain('mysqlEnum("method", ["wallet", "paystack"])');
  });

  it("keeps manual review decisions separate from automatic refund execution", () => {
    const source = helperSource("resolveRefundReview", "getPendingRefundReviewsCount");
    expect(source).toContain("approved_for_manual_refund");
    expect(source).toContain("adminNotes");
    expect(source).not.toContain("refundPaystackTransaction");
    expect(source).not.toContain("walletTransactions");
    expect(panelSource).toContain("Manual review");
    expect(panelSource).not.toContain("Refund Now");
    expect(panelSource).toContain("Requires manual Paystack dashboard refund by finance");
  });

  it("keeps disabled provider delivery pending while retaining the refund service for confirmed failures", () => {
    const fulfillmentSource = readFileSync(new URL("./fulfillment.ts", import.meta.url), "utf8");
    const billsSource = readFileSync(new URL("./bills.ts", import.meta.url), "utf8");
    expect(fulfillmentSource).toContain("CHEAPDATAHUB_DATA_FULFILLMENT_DISABLED_MESSAGE");
    expect(fulfillmentSource).toContain("providerCalled: false");
    expect(billsSource).toContain('processFailedPaystackRefund({ billOrderId }');
    expect(billsSource).toContain("CHEAPDATAHUB_BILL_FULFILLMENT_DISABLED_MESSAGE");
    expect(billsSource).not.toContain("BILL_PAYSTACK_REFUND_MODE=live");
  });
});
