import { and, eq, inArray, lt } from "drizzle-orm";
import { billOrders, fulfillmentRecords, orders, payments, reconciliationRuns, reconciliationSchedules, refunds } from "../drizzle/schema";
import { getDb, BusinessRuleError, verifyAndPayPaystackDataOrder } from "./db";
import { enqueueMissingPaidCheapDataOrders, processCheapDataHubQueue, reconcileUnknownCheapDataHubJobs } from "./cheapdatahubQueue";

export const RECONCILIATION_PATH = "/api/scheduled/reconcileTransactions";
export const DEFAULT_RECONCILIATION_CRON = "0 * * * * *";
export const MAX_RECONCILIATION_ATTEMPTS = 3;
const DEFAULT_STALE_AFTER_MS = 10 * 60 * 1000;
const PAYSTACK_PAYMENT_RECOVERY_AFTER_MS = 2 * 60 * 1000;

type CandidateKind = "data" | "bill" | "refund";

export type ReconciliationCandidate = {
  kind: CandidateKind;
  id: number;
  reference: string;
  paymentStatus: string;
  fulfillmentStatus?: string;
  refundStatus?: string;
  hasFulfillment: boolean;
  attemptCount: number;
  createdAt: Date | string;
};

export type ReconciliationPlan = {
  scanned: number;
  eligible: ReconciliationCandidate[];
  skipped: Array<{ candidate: ReconciliationCandidate; reason: string }>;
};

function safeHistoryText(value: string) {
  return value.replace(/authorization\s*:\s*bearer\s+[^\s,;}]+/gi, "authorization: [redacted]").replace(/(api[_-]?key|token|secret)\s*[:=]\s*[^\s,;}]+/gi, "$1: [redacted]").slice(0, 4000);
}

function isStale(createdAt: Date | string, staleBefore: Date) {
  return new Date(createdAt).getTime() <= staleBefore.getTime();
}

/** Pure planning function used by the worker and regression tests. */
export function buildReconciliationPlan(input: {
  candidates: ReconciliationCandidate[];
  now?: Date;
  staleAfterMs?: number;
  maxAttempts?: number;
}): ReconciliationPlan {
  const now = input.now ?? new Date();
  const staleBefore = new Date(now.getTime() - (input.staleAfterMs ?? DEFAULT_STALE_AFTER_MS));
  const maxAttempts = input.maxAttempts ?? MAX_RECONCILIATION_ATTEMPTS;
  const eligible: ReconciliationCandidate[] = [];
  const skipped: ReconciliationPlan["skipped"] = [];

  for (const candidate of input.candidates) {
    if (!isStale(candidate.createdAt, staleBefore)) {
      skipped.push({ candidate, reason: "too_recent" });
    } else if (candidate.attemptCount >= maxAttempts) {
      skipped.push({ candidate, reason: "retry_limit_reached" });
    } else if (candidate.kind !== "data") {
      skipped.push({ candidate, reason: "safe_audit_only" });
    } else if (candidate.paymentStatus !== "paid") {
      skipped.push({ candidate, reason: "payment_not_verified" });
    } else if (candidate.hasFulfillment || candidate.fulfillmentStatus !== "pending") {
      skipped.push({ candidate, reason: "uncertain_or_already_claimed" });
    } else {
      eligible.push(candidate);
    }
  }

  return { scanned: input.candidates.length, eligible, skipped };
}

async function collectCandidates(staleBefore: Date, limit = 50): Promise<ReconciliationCandidate[]> {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const paidPendingOrders = await db
    .select({ id: orders.id, reference: orders.reference, paymentStatus: orders.paymentStatus, fulfillmentStatus: orders.fulfillmentStatus, createdAt: orders.createdAt })
    .from(orders)
    .where(and(eq(orders.paymentStatus, "paid"), inArray(orders.fulfillmentStatus, ["pending", "processing", "accepted"]), lt(orders.createdAt, staleBefore)))
    .orderBy(orders.createdAt)
    .limit(limit);
  const orderCandidates: ReconciliationCandidate[] = [];
  for (const order of paidPendingOrders) {
    const [fulfillment] = await db.select({ status: fulfillmentRecords.status, attemptCount: fulfillmentRecords.attemptCount }).from(fulfillmentRecords).where(eq(fulfillmentRecords.orderId, order.id)).limit(1);
    orderCandidates.push({ kind: "data", id: order.id, reference: order.reference, paymentStatus: order.paymentStatus, fulfillmentStatus: order.fulfillmentStatus, hasFulfillment: Boolean(fulfillment), attemptCount: fulfillment?.attemptCount ?? 0, createdAt: order.createdAt });
  }

  const paidPendingBills = await db
    .select({ id: billOrders.id, reference: billOrders.reference, paymentStatus: billOrders.paymentStatus, fulfillmentStatus: billOrders.fulfillmentStatus, createdAt: billOrders.createdAt })
    .from(billOrders)
    .where(and(eq(billOrders.paymentStatus, "paid"), inArray(billOrders.fulfillmentStatus, ["pending", "processing"]), lt(billOrders.createdAt, staleBefore)))
    .orderBy(billOrders.createdAt)
    .limit(limit);
  const pendingRefunds = await db
    .select({ id: refunds.id, reference: refunds.reference, status: refunds.status, createdAt: refunds.createdAt })
    .from(refunds)
    .where(inArray(refunds.status, ["pending", "failed"]))
    .orderBy(refunds.createdAt)
    .limit(limit);

  return [
    ...orderCandidates,
    ...paidPendingBills.map(bill => ({ kind: "bill" as const, id: bill.id, reference: bill.reference, paymentStatus: bill.paymentStatus, fulfillmentStatus: bill.fulfillmentStatus, hasFulfillment: true, attemptCount: 0, createdAt: bill.createdAt })),
    ...pendingRefunds.map(refund => ({ kind: "refund" as const, id: refund.id, reference: refund.reference, paymentStatus: "verified", refundStatus: refund.status, hasFulfillment: true, attemptCount: 0, createdAt: refund.createdAt })),
  ];
}

/** Verify stale Paystack data payments after a browser/network disconnect. */
export async function reconcileInitializedPaystackDataPayments(input: { now?: Date; limit?: number } = {}) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const now = input.now ?? new Date();
  const staleBefore = new Date(now.getTime() - PAYSTACK_PAYMENT_RECOVERY_AFTER_MS);
  const candidates = await db
    .select({ userId: payments.userId, reference: payments.providerReference, createdAt: payments.createdAt })
    .from(payments)
    .where(and(eq(payments.provider, "paystack"), eq(payments.purpose, "data_order"), eq(payments.status, "initialized"), lt(payments.createdAt, staleBefore)))
    .orderBy(payments.createdAt)
    .limit(Math.min(Math.max(input.limit ?? 25, 1), 100));

  let verified = 0;
  let stillPending = 0;
  const errors: string[] = [];
  for (const candidate of candidates) {
    try {
      const result = await verifyAndPayPaystackDataOrder(candidate.userId, candidate.reference);
      if (result.paidNow || result.order.paymentStatus === "paid") verified += 1;
      else stillPending += 1;
    } catch (error) {
      stillPending += 1;
      errors.push(`${candidate.reference}: ${safeHistoryText(error instanceof Error ? error.message : "Paystack verification unavailable.")}`);
    }
  }
  return { scanned: candidates.length, verified, stillPending, errors };
}

export async function runReconciliation(input: { taskUid?: string | null; now?: Date } = {}) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const now = input.now ?? new Date();
  const startedAt = new Date(now);
  const staleBefore = new Date(now.getTime() - DEFAULT_STALE_AFTER_MS);
  const candidates = await collectCandidates(staleBefore);
  const plan = buildReconciliationPlan({ candidates, now });
  let retriedCount = 0;
  let resolvedCount = 0;
  const errors: string[] = [];

  // Provider retries stay disabled until CheapDataHub endpoints and activation are approved.

  const status = errors.length ? "failed" : "completed";
  const deferredEligibleCount = plan.eligible.length;
  const pendingCount = plan.skipped.length + deferredEligibleCount;
  const skippedReasonCounts = plan.skipped.reduce<Record<string, number>>((counts, entry) => { counts[entry.reason] = (counts[entry.reason] ?? 0) + 1; return counts; }, {});
  if (deferredEligibleCount > 0) skippedReasonCounts.retry_disabled = deferredEligibleCount;
  const outcome = candidates.length === 0 ? "no_action" : errors.length ? "failed" : resolvedCount > 0 && pendingCount > 0 ? "partial" : resolvedCount > 0 ? "clean" : "partial";
  const completedAt = new Date();
  await db.insert(reconciliationRuns).values({
    taskUid: input.taskUid ?? null,
    status,
    outcome,
    startedAt,
    completedAt,
    scannedCount: plan.scanned,
    eligibleCount: plan.eligible.length,
    retriedCount,
    resolvedCount,
    pendingCount,
    failedAttemptCount: errors.length,
    skippedCount: plan.skipped.length + deferredEligibleCount,
    errorCount: errors.length,
    skippedReasons: Object.keys(skippedReasonCounts).length ? JSON.stringify(skippedReasonCounts) : null,
    errorSummary: errors.length ? safeHistoryText(errors.slice(0, 20).join("\n")) : null,
  });
  return { status, outcome, scanned: plan.scanned, eligible: plan.eligible.length, retried: retriedCount, resolved: resolvedCount, pending: pendingCount, failedAttempts: errors.length, skipped: plan.skipped.length + deferredEligibleCount, errors, liveCalls: false };
}

export async function handleReconciliationHeartbeat(input: { taskUid: string }) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [schedule] = await db.select().from(reconciliationSchedules).where(and(eq(reconciliationSchedules.taskUid, input.taskUid), eq(reconciliationSchedules.enabled, true))).limit(1);
  if (!schedule) return { ok: true, skipped: "orphan_or_disabled_schedule" as const, liveCalls: false };
  const paystack = await reconcileInitializedPaystackDataPayments({ limit: 25 });
  const queue = await enqueueMissingPaidCheapDataOrders(100);
  const unknown = await reconcileUnknownCheapDataHubJobs(50);
  const processed = await processCheapDataHubQueue({ workerId: `heartbeat:${input.taskUid}`, maxJobs: 1 });
  return { ok: true, ...(await runReconciliation({ taskUid: input.taskUid })), paystack, queue, unknown, processed, scheduleId: schedule.id };
}
