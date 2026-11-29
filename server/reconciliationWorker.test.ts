import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildReconciliationPlan, MAX_RECONCILIATION_ATTEMPTS, RECONCILIATION_PATH } from "./reconciliationWorker";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

const candidate = (overrides: Partial<Parameters<typeof buildReconciliationPlan>[0]["candidates"][number]> = {}) => ({
  kind: "data" as const,
  id: 1,
  reference: "DVH-RECON-1",
  paymentStatus: "paid",
  fulfillmentStatus: "pending",
  hasFulfillment: false,
  attemptCount: 0,
  createdAt: "2026-11-02T12:00:00.000Z",
  ...overrides,
});

describe("background reconciliation safety", () => {
  it("selects only stale, paid, unclaimed data orders for an explicit mock retry", () => {
    const result = buildReconciliationPlan({ now: new Date("2026-11-02T13:00:00.000Z"), candidates: [candidate(), candidate({ id: 2, createdAt: "2026-11-02T12:59:30.000Z" }), candidate({ id: 3, hasFulfillment: true }), candidate({ id: 4, attemptCount: MAX_RECONCILIATION_ATTEMPTS }), candidate({ id: 5, kind: "bill" })] });
    expect(result.eligible.map(item => item.id)).toEqual([1]);
    expect(result.skipped.map(item => item.reason)).toEqual(["too_recent", "uncertain_or_already_claimed", "retry_limit_reached", "safe_audit_only"]);
  });

  it("keeps unpaid, uncertain, and recent transactions out of retries", () => {
    const result = buildReconciliationPlan({ now: new Date("2026-11-02T13:00:00.000Z"), candidates: [candidate({ id: 1, paymentStatus: "pending" }), candidate({ id: 2, fulfillmentStatus: "processing" }), candidate({ id: 3, createdAt: "2026-11-02T12:55:00.000Z" })] });
    expect(result.eligible).toHaveLength(0);
    expect(result.skipped.map(item => item.reason)).toEqual(["payment_not_verified", "uncertain_or_already_claimed", "too_recent"]);
  });

  it("registers a cron-only scheduled endpoint and disables live actions by default", () => {
    const server = source("server/_core/index.ts");
    const worker = source("server/reconciliationWorker.ts");
    expect(server).toContain(`app.post(RECONCILIATION_PATH`);
    expect(server).toContain(`if (!user.isCron || !user.taskUid)`);
    expect(worker).toContain(`RECONCILIATION_PATH = "${RECONCILIATION_PATH}"`);
    expect(worker).toContain("Provider retries stay disabled until CheapDataHub endpoints");
    expect(worker).toContain("liveCalls: false");
    expect(worker).toContain("reconciliationRuns");
  });

  it("includes a stale Paystack data-payment recovery pass before queue processing", () => {
    const worker = source("server/reconciliationWorker.ts");
    expect(worker).toContain("reconcileInitializedPaystackDataPayments");
    expect(worker).toContain('eq(payments.purpose, "data_order")');
    expect(worker).toContain('eq(payments.status, "initialized")');
    expect(worker).toContain("verifyAndPayPaystackDataOrder");
    expect(worker).toContain("const paystack = await reconcileInitializedPaystackDataPayments");
    expect(worker).toContain("const queue = await enqueueMissingPaidCheapDataOrders");
    expect(worker).not.toContain("refundPaystackTransaction");
  });
});
