import { and, asc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { billOrders, fulfillmentRecords, orders, providerLocks, providerQueueSettings, purchaseQueueJobs } from "../drizzle/schema";
import { BusinessRuleError, claimFulfillment, completeFulfillment, getDb } from "./db";
import { fetchCheapDataHubTransactions, purchaseCheapDataHubAirtime, purchaseCheapDataHubData, type CheapDataHubServiceResponse } from "./cheapdatahubProvider";
import { processFailedPaystackRefund } from "./refunds";

export const CHEAPDATAHUB_QUEUE_PROVIDER = "cheapdatahub";
export const DEFAULT_QUEUE_CONCURRENCY = 1;
export const DEFAULT_QUEUE_MAX_ATTEMPTS = 5;
export const DEFAULT_QUEUE_LEASE_MS = 5 * 60 * 1000;
export const QUEUE_RETRYABLE_HTTP_STATUSES = [429, 500, 502] as const;

type QueueStatus = "queued" | "processing" | "unknown" | "completed" | "failed";

function safeText(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? { message: "Provider response unavailable." });
  return text.replace(/authorization\s*:\s*bearer\s+[^\s,;}]+/gi, "authorization: [redacted]").replace(/(api[_-]?key|token|secret)\s*[:=]\s*[^\s,;}]+/gi, "$1: [redacted]").slice(0, 4000);
}

export function isRetryableCheapDataHubResponse(response: Pick<CheapDataHubServiceResponse, "httpStatus" | "success">) {
  return !response.success && (QUEUE_RETRYABLE_HTTP_STATUSES as readonly number[]).includes(response.httpStatus);
}

export function computeQueueBackoffMs(attempt: number, retryAfterMs: number | null = null, random = Math.random()) {
  const exponential = Math.min(60 * 60 * 1000, 30_000 * 2 ** Math.max(0, attempt - 1));
  const jitter = Math.floor(Math.max(0, Math.min(1, random)) * Math.min(10_000, exponential * 0.25));
  return Math.max(retryAfterMs ?? 0, exponential + jitter);
}

export function queueStatusForUncertainProvider() { return "unknown" as const; }

export function canSafelyRetryExistingFulfillment(input: { lastHttpStatus: number | null; providerReference: string | null; attemptCount: number }) {
  return input.providerReference === null && input.attemptCount <= DEFAULT_QUEUE_MAX_ATTEMPTS && QUEUE_RETRYABLE_HTTP_STATUSES.includes(input.lastHttpStatus as 429 | 500 | 502);
}

export const DEFAULT_AIRTIME_MAX_RETRY_ATTEMPTS = 5;

export function readAirtimeRetryState(providerResponse: string | null | undefined) {
  if (!providerResponse) return { attemptCount: 0, retryAt: null as Date | null };
  try {
    const parsed = JSON.parse(providerResponse) as { attemptCount?: unknown; retryAt?: unknown };
    const attemptCount = Number.isInteger(parsed.attemptCount) && Number(parsed.attemptCount) >= 0 ? Number(parsed.attemptCount) : 0;
    const retryAt = typeof parsed.retryAt === "string" && Number.isFinite(Date.parse(parsed.retryAt)) ? new Date(parsed.retryAt) : null;
    return { attemptCount, retryAt };
  } catch {
    return { attemptCount: 0, retryAt: null as Date | null };
  }
}

export function airtimeRetryAt(attemptCount: number, retryAfterMs: number | null, now = Date.now()) {
  return new Date(now + computeQueueBackoffMs(attemptCount, retryAfterMs));
}

function transactionRows(payload: Record<string, unknown>) {
  const candidates = [payload.transactions, payload.results, payload.data];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object"));
    if (candidate && typeof candidate === "object") {
      const nested = candidate as Record<string, unknown>;
      if (Array.isArray(nested.transactions)) return nested.transactions.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object"));
      if (Array.isArray(nested.results)) return nested.results.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object"));
    }
  }
  return [];
}

export function classifyProviderFinalStatus(value: unknown) {
  const status = String(value ?? "").trim().toLowerCase();
  if (["success", "successful", "completed", "delivered", "confirmed", "true"].includes(status)) return "confirmed" as const;
  if (["failed", "failure", "rejected", "cancelled", "canceled", "false"].includes(status)) return "failed" as const;
  return "unknown" as const;
}

export async function reconcileUnknownCheapDataHubJobs(limit = 50) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const unknownJobs = await db.select().from(purchaseQueueJobs).where(and(eq(purchaseQueueJobs.provider, CHEAPDATAHUB_QUEUE_PROVIDER), eq(purchaseQueueJobs.status, "unknown"))).orderBy(asc(purchaseQueueJobs.updatedAt)).limit(limit);
  if (!unknownJobs.length) return { checked: 0, resolved: 0, requeued: 0, stillUnknown: 0, failed: 0 };
  let requeued = 0;
  for (const job of unknownJobs) {
    if (canSafelyRetryExistingFulfillment({ lastHttpStatus: job.lastHttpStatus, providerReference: job.providerReference, attemptCount: job.attemptCount })) {
      await markJob(db, job.id, "queued", { nextAttemptAt: new Date(), lastError: `Retrying confirmed retry-safe HTTP ${job.lastHttpStatus}; no provider reference was returned.` });
      requeued += 1;
    }
  }
  const history = await fetchCheapDataHubTransactions();
  if (history.httpStatus < 200 || history.httpStatus >= 300) return { checked: unknownJobs.length, resolved: 0, requeued, stillUnknown: unknownJobs.length - requeued, failed: 0, historyHttpStatus: history.httpStatus };
  const rows = transactionRows(history.payload);
  const counts = { checked: unknownJobs.length, resolved: 0, requeued, stillUnknown: 0, failed: 0 };
  for (const job of unknownJobs) {
    if (canSafelyRetryExistingFulfillment({ lastHttpStatus: job.lastHttpStatus, providerReference: job.providerReference, attemptCount: job.attemptCount })) continue;
    const match = rows.find(row => [row.order_reference, row.reference, row.client_reference, row.orderReference, row.external_reference].some(value => String(value ?? "") === job.orderReference) || (job.providerReference && [row.provider_reference, row.providerReference, row.transaction_id, row.id].some(value => String(value ?? "") === job.providerReference)));
    if (!match) { counts.stillUnknown += 1; continue; }
    const status = classifyProviderFinalStatus(match.status ?? match.state ?? match.delivery_status ?? match.transaction_status);
    const [order] = await db.select().from(orders).where(eq(orders.id, job.orderId)).limit(1);
    const [record] = await db.select().from(fulfillmentRecords).where(eq(fulfillmentRecords.orderId, job.orderId)).limit(1);
    if (!order || !record || status === "unknown") { counts.stillUnknown += 1; continue; }
    const providerReference = String(match.provider_reference ?? match.providerReference ?? match.transaction_id ?? match.id ?? "") || null;
    await completeFulfillment({ orderId: order.id, fulfillmentId: record.id, providerReference, actualProviderReference: providerReference, providerStatus: String(match.status ?? match.state ?? "unknown"), providerHttpStatus: history.httpStatus, responsePayload: safeText(match), deliveryStatus: status });
    if (status === "failed") {
      await processFailedPaystackRefund({ orderId: order.id }, "CheapDataHub transaction history confirmed permanent failure and non-delivery.").catch(() => undefined);
      await markJob(db, job.id, "failed", { lastHttpStatus: history.httpStatus, providerReference, lastError: safeText(match) });
      counts.failed += 1;
    } else {
      await markJob(db, job.id, "completed", { lastHttpStatus: history.httpStatus, providerReference });
      counts.resolved += 1;
    }
  }
  return counts;
}

async function ensureQueueSetting(db: Awaited<ReturnType<typeof getDb>>) {
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [existing] = await db.select().from(providerQueueSettings).where(eq(providerQueueSettings.provider, CHEAPDATAHUB_QUEUE_PROVIDER)).limit(1);
  if (existing) return existing;
  try {
    await db.insert(providerQueueSettings).values({ provider: CHEAPDATAHUB_QUEUE_PROVIDER, concurrency: DEFAULT_QUEUE_CONCURRENCY, rpmLimit: null, enabled: true });
  } catch {
    // Another instance may have created the singleton setting.
  }
  const [created] = await db.select().from(providerQueueSettings).where(eq(providerQueueSettings.provider, CHEAPDATAHUB_QUEUE_PROVIDER)).limit(1);
  if (!created) throw new BusinessRuleError("CheapDataHub queue settings are unavailable.");
  return created;
}

export async function enqueueCheapDataHubPurchase(orderId: number) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [order] = await db.select({ id: orders.id, reference: orders.reference, paymentStatus: orders.paymentStatus, country: orders.country, provider: orders.provider }).from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) throw new BusinessRuleError("Order not found.");
  if (order.paymentStatus !== "paid") throw new BusinessRuleError("Only verified paid orders can enter the purchase queue.");
  if (order.country !== "NG" || order.provider !== CHEAPDATAHUB_QUEUE_PROVIDER) return { queued: false as const, duplicate: false as const, reason: "provider_not_active" as const };
  const setting = await ensureQueueSetting(db);
  if (!setting.enabled) return { queued: false as const, duplicate: false as const, reason: "queue_disabled" as const };
  const idempotencyKey = `cheapdatahub:purchase:${order.reference}`;
  const [existing] = await db.select({ id: purchaseQueueJobs.id, status: purchaseQueueJobs.status }).from(purchaseQueueJobs).where(eq(purchaseQueueJobs.orderId, order.id)).limit(1);
  if (existing) return { queued: true as const, duplicate: true as const, jobId: existing.id, status: existing.status };
  try {
    const inserted = await db.insert(purchaseQueueJobs).values({ provider: CHEAPDATAHUB_QUEUE_PROVIDER, orderId: order.id, orderReference: order.reference, idempotencyKey, status: "queued", nextAttemptAt: new Date() });
    const jobId = Number((inserted as unknown as [{ insertId: number }])[0]?.insertId);
    return { queued: true as const, duplicate: false as const, jobId, status: "queued" as const };
  } catch {
    const [raceWinner] = await db.select({ id: purchaseQueueJobs.id, status: purchaseQueueJobs.status }).from(purchaseQueueJobs).where(eq(purchaseQueueJobs.orderId, order.id)).limit(1);
    if (!raceWinner) throw new BusinessRuleError("The purchase could not be queued safely.");
    return { queued: true as const, duplicate: true as const, jobId: raceWinner.id, status: raceWinner.status };
  }
}

async function ensureProviderLock(db: NonNullable<Awaited<ReturnType<typeof getDb>>>) {
  try { await db.insert(providerLocks).values({ provider: CHEAPDATAHUB_QUEUE_PROVIDER, lockToken: null, lockedUntil: null }); } catch { /* singleton already exists */ }
}

async function acquireProviderLock(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, token: string) {
  await ensureProviderLock(db);
  const result = await db.execute(sql`UPDATE ${providerLocks} SET ${providerLocks.lockToken} = ${token}, ${providerLocks.lockedUntil} = DATE_ADD(NOW(), INTERVAL 5 MINUTE) WHERE ${providerLocks.provider} = ${CHEAPDATAHUB_QUEUE_PROVIDER} AND (${providerLocks.lockedUntil} IS NULL OR ${providerLocks.lockedUntil} < NOW())`);
  return Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0) === 1;
}

async function releaseProviderLock(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, token: string) {
  await db.update(providerLocks).set({ lockToken: null, lockedUntil: null }).where(and(eq(providerLocks.provider, CHEAPDATAHUB_QUEUE_PROVIDER), eq(providerLocks.lockToken, token)));
}

async function claimJob(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, now: Date, workerId: string) {
  const [candidate] = await db.select().from(purchaseQueueJobs).where(and(eq(purchaseQueueJobs.provider, CHEAPDATAHUB_QUEUE_PROVIDER), eq(purchaseQueueJobs.status, "queued"), lte(purchaseQueueJobs.nextAttemptAt, now))).orderBy(asc(purchaseQueueJobs.nextAttemptAt), asc(purchaseQueueJobs.id)).limit(1);
  if (!candidate) return null;
  const result = await db.update(purchaseQueueJobs).set({ status: "processing", lockedBy: workerId, lockedAt: now, attemptCount: sql`${purchaseQueueJobs.attemptCount} + 1` }).where(and(eq(purchaseQueueJobs.id, candidate.id), eq(purchaseQueueJobs.status, "queued")));
  if (Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0) !== 1) return null;
  return { ...candidate, attemptCount: candidate.attemptCount + 1 };
}

async function markJob(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, id: number, status: QueueStatus, values: { nextAttemptAt?: Date; lastHttpStatus?: number | null; lastError?: string | null; providerReference?: string | null } = {}) {
  await db.update(purchaseQueueJobs).set({ status, lockedBy: null, lockedAt: null, ...values }).where(eq(purchaseQueueJobs.id, id));
}

async function executeJob(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, job: Awaited<ReturnType<typeof claimJob>>) {
  if (!job) return { processed: false as const };
  const [order] = await db.select().from(orders).where(eq(orders.id, job.orderId)).limit(1);
  if (!order || order.paymentStatus !== "paid") { await markJob(db, job.id, "failed", { lastError: "Payment is not verified or the order no longer exists." }); return { processed: true as const, status: "failed" as const }; }
  if (order.fulfillmentStatus === "fulfilled" || order.fulfillmentStatus === "failed") { await markJob(db, job.id, order.fulfillmentStatus === "fulfilled" ? "completed" : "failed"); return { processed: true as const, status: "completed" as const }; }
  const bundleId = Number(order.providerBundleId);
  let fulfillmentId: number;
  const [existing] = await db.select({ id: fulfillmentRecords.id, status: fulfillmentRecords.status }).from(fulfillmentRecords).where(eq(fulfillmentRecords.orderId, order.id)).limit(1);
  if (existing) {
    if (["succeeded", "confirmed", "accepted"].includes(existing.status)) { await markJob(db, job.id, "completed"); return { processed: true as const, status: "completed" as const }; }
    if (canSafelyRetryExistingFulfillment({ lastHttpStatus: job.lastHttpStatus, providerReference: job.providerReference, attemptCount: job.attemptCount })) {
      fulfillmentId = existing.id;
    } else {
      await markJob(db, job.id, "unknown", { lastError: "A prior fulfillment record exists; provider status reconciliation is required before any retry." });
      return { processed: true as const, status: "unknown" as const };
    }
  } else {
    const claim = await claimFulfillment(order.id, "live", { bundle_id: bundleId, phone_number: order.recipientPhoneNumber });
    if (!claim) { await markJob(db, job.id, "unknown", { lastError: "Fulfillment claim was already taken; status reconciliation is required." }); return { processed: true as const, status: "unknown" as const }; }
    fulfillmentId = claim.fulfillmentId;
  }
  try {
    const provider = await purchaseCheapDataHubData({ bundleId, phoneNumber: order.recipientPhoneNumber });
    if (isRetryableCheapDataHubResponse(provider) && job.attemptCount < DEFAULT_QUEUE_MAX_ATTEMPTS) {
      await markJob(db, job.id, "queued", { nextAttemptAt: new Date(Date.now() + computeQueueBackoffMs(job.attemptCount, provider.retryAfterMs)), lastHttpStatus: provider.httpStatus, lastError: safeText(provider.payload) });
      return { processed: true as const, status: "queued" as const };
    }
    const deliveryStatus = provider.success ? "accepted" : isPermanentProviderFailure(provider.httpStatus) ? "failed" : "unknown";
    await completeFulfillment({ orderId: order.id, fulfillmentId, providerReference: provider.providerReference, actualProviderReference: provider.providerReference, providerStatus: provider.providerStatus, providerHttpStatus: provider.httpStatus, responsePayload: safeText(provider.payload), deliveryStatus });
    if (deliveryStatus === "failed") {
      await processFailedPaystackRefund({ orderId: order.id }, `CheapDataHub permanent failure HTTP ${provider.httpStatus}.`).catch(() => undefined);
      await markJob(db, job.id, "failed", { lastHttpStatus: provider.httpStatus, providerReference: provider.providerReference, lastError: safeText(provider.payload) });
      return { processed: true as const, status: "failed" as const };
    }
    if (deliveryStatus === "unknown") { await markJob(db, job.id, "unknown", { lastHttpStatus: provider.httpStatus, providerReference: provider.providerReference, lastError: safeText(provider.payload) }); return { processed: true as const, status: "unknown" as const }; }
    await markJob(db, job.id, "completed", { lastHttpStatus: provider.httpStatus, providerReference: provider.providerReference });
    return { processed: true as const, status: "completed" as const };
  } catch (error) {
    // A timeout/network error has no provider outcome. It must become unknown, never an automatic retry.
    await completeFulfillment({ orderId: order.id, fulfillmentId, providerReference: null, actualProviderReference: null, providerStatus: "unknown", providerHttpStatus: null, responsePayload: safeText({ message: error instanceof Error ? error.message : "Provider outcome is unknown." }), deliveryStatus: "unknown" });
    await markJob(db, job.id, "unknown", { lastError: "Provider outcome is unknown; status reconciliation is required before any retry." });
    return { processed: true as const, status: "unknown" as const };
  }
}

function isPermanentProviderFailure(httpStatus: number) { return [400, 402, 404, 422].includes(httpStatus); }

function airtimeProviderId(network: string | null) {
  const normalized = (network ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!normalized) return null;
  const value = process.env[`CHEAPDATAHUB_AIRTIME_PROVIDER_ID_${normalized}`]?.trim();
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function processOneCheapDataHubAirtime(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, workerId: string) {
  const [bill] = await db.select().from(billOrders).where(and(eq(billOrders.service, "airtime"), eq(billOrders.provider, CHEAPDATAHUB_QUEUE_PROVIDER), eq(billOrders.paymentStatus, "paid"), eq(billOrders.fulfillmentStatus, "pending"))).orderBy(asc(billOrders.createdAt), asc(billOrders.id)).limit(1);
  if (!bill) return { processed: false as const };
  const retryState = readAirtimeRetryState(bill.providerResponse);
  if (retryState.retryAt && retryState.retryAt.getTime() > Date.now()) return { processed: false as const };
  const attemptCount = retryState.attemptCount + 1;
  const claimed = await db.update(billOrders).set({ fulfillmentStatus: "processing", providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_QUEUE_PROVIDER, mode: "live", providerCalled: false, workerId, attemptCount, message: "Airtime queued for provider submission." }) }).where(and(eq(billOrders.id, bill.id), eq(billOrders.paymentStatus, "paid"), eq(billOrders.fulfillmentStatus, "pending")));
  if (Number((claimed as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0) !== 1) return { processed: false as const };
  const providerId = airtimeProviderId(bill.network);
  if (!providerId) {
    await db.update(billOrders).set({ fulfillmentStatus: "failed", failureReason: "CheapDataHub Airtime provider ID is not configured for this network.", providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_QUEUE_PROVIDER, mode: "live", providerCalled: false, outcome: "configuration_blocked" }) }).where(eq(billOrders.id, bill.id));
    await processFailedPaystackRefund({ billOrderId: bill.id }, "CheapDataHub Airtime provider mapping is missing; no provider request was made.").catch(() => undefined);
    return { processed: true as const, status: "failed" as const };
  }
  try {
    const provider = await purchaseCheapDataHubAirtime({ providerId, amountNaira: Math.round(Number(bill.billAmountKobo) / 100), phoneNumber: bill.recipientPhoneNumber });
    const evidence = safeText(provider.payload);
    if (provider.success) {
      await db.update(billOrders).set({ fulfillmentStatus: "fulfilled", providerReference: provider.providerReference, providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_QUEUE_PROVIDER, mode: "live", providerCalled: true, attemptCount, httpStatus: provider.httpStatus, status: provider.providerStatus, response: evidence }), fulfilledAt: new Date(), failureReason: null }).where(eq(billOrders.id, bill.id));
      return { processed: true as const, status: "completed" as const };
    }
    if (isRetryableCheapDataHubResponse(provider) && attemptCount < DEFAULT_AIRTIME_MAX_RETRY_ATTEMPTS) {
      const nextRetryAt = airtimeRetryAt(attemptCount, provider.retryAfterMs);
      await db.update(billOrders).set({ fulfillmentStatus: "pending", providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_QUEUE_PROVIDER, mode: "live", providerCalled: true, attemptCount, httpStatus: provider.httpStatus, status: provider.providerStatus, outcome: "retry_scheduled", retryAt: nextRetryAt.toISOString(), retryAfterMs: provider.retryAfterMs, response: evidence }), failureReason: `CheapDataHub rate limit/retryable response HTTP ${provider.httpStatus}; retry scheduled safely.` }).where(eq(billOrders.id, bill.id));
      return { processed: true as const, status: "queued" as const };
    }
    if (!isPermanentProviderFailure(provider.httpStatus)) {
      await db.update(billOrders).set({ fulfillmentStatus: "processing", providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_QUEUE_PROVIDER, mode: "live", providerCalled: true, attemptCount, httpStatus: provider.httpStatus, status: provider.providerStatus, outcome: "unknown", response: evidence }), failureReason: "Airtime provider outcome is not final; reconciliation is required before retry." }).where(eq(billOrders.id, bill.id));
      return { processed: true as const, status: "unknown" as const };
    }
    await db.update(billOrders).set({ fulfillmentStatus: "failed", providerReference: provider.providerReference, providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_QUEUE_PROVIDER, mode: "live", providerCalled: true, attemptCount, httpStatus: provider.httpStatus, status: provider.providerStatus, response: evidence }), failureReason: `CheapDataHub Airtime permanently failed with HTTP ${provider.httpStatus}.` }).where(eq(billOrders.id, bill.id));
    await processFailedPaystackRefund({ billOrderId: bill.id }, `CheapDataHub Airtime permanently failed with HTTP ${provider.httpStatus}.`).catch(() => undefined);
    return { processed: true as const, status: "failed" as const };
  } catch (error) {
    await db.update(billOrders).set({ fulfillmentStatus: "processing", providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_QUEUE_PROVIDER, mode: "live", providerCalled: true, outcome: "unknown" }), failureReason: "Airtime provider outcome is unknown; status reconciliation is required before retry." }).where(eq(billOrders.id, bill.id));
    return { processed: true as const, status: "unknown" as const };
  }
}

export async function processCheapDataHubQueue(input: { workerId?: string; maxJobs?: number } = {}) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const settings = await ensureQueueSetting(db);
  if (!settings.enabled) return { processed: 0, queued: 0, completed: 0, failed: 0, unknown: 0, locked: false };
  const token = input.workerId ?? `queue:${nanoid(16)}`;
  if (!(await acquireProviderLock(db, token))) return { processed: 0, queued: 0, completed: 0, failed: 0, unknown: 0, locked: true };
  const counts = { processed: 0, queued: 0, completed: 0, failed: 0, unknown: 0 };
  try {
    const maxJobs = Math.max(1, Math.min(settings.concurrency || DEFAULT_QUEUE_CONCURRENCY, input.maxJobs ?? DEFAULT_QUEUE_CONCURRENCY));
    for (let index = 0; index < maxJobs; index += 1) {
      const job = await claimJob(db, new Date(), token);
      if (!job) {
        const airtime = await processOneCheapDataHubAirtime(db, token);
        if (airtime.processed) { counts.processed += 1; counts[airtime.status] += 1; }
        break;
      }
      const result = await executeJob(db, job);
      if (!result.processed) break;
      counts.processed += 1;
      counts[result.status] += 1;
    }
  } finally { await releaseProviderLock(db, token); }
  return counts;
}

export async function getCheapDataHubQueueMetrics() {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const rows = await db.select({ status: purchaseQueueJobs.status, count: sql<number>`COUNT(*)` }).from(purchaseQueueJobs).where(eq(purchaseQueueJobs.provider, CHEAPDATAHUB_QUEUE_PROVIDER)).groupBy(purchaseQueueJobs.status);
  const metrics = { queued: 0, processing: 0, unknown: 0, completed: 0, failed: 0, total429: 0 };
  for (const row of rows) metrics[row.status] = Number(row.count);
  const [rateLimits] = await db.select({ count: sql<number>`COUNT(*)` }).from(purchaseQueueJobs).where(and(eq(purchaseQueueJobs.provider, CHEAPDATAHUB_QUEUE_PROVIDER), eq(purchaseQueueJobs.lastHttpStatus, 429)));
  metrics.total429 = Number(rateLimits?.count ?? 0);
  const [settings] = await db.select({ concurrency: providerQueueSettings.concurrency, rpmLimit: providerQueueSettings.rpmLimit, enabled: providerQueueSettings.enabled }).from(providerQueueSettings).where(eq(providerQueueSettings.provider, CHEAPDATAHUB_QUEUE_PROVIDER)).limit(1);
  return { ...metrics, concurrency: settings?.concurrency ?? DEFAULT_QUEUE_CONCURRENCY, rpmLimit: settings?.rpmLimit ?? null, enabled: settings?.enabled ?? true };
}

export async function enqueueMissingPaidCheapDataOrders(limit = 100) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const rows = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.provider, CHEAPDATAHUB_QUEUE_PROVIDER), eq(orders.country, "NG"), eq(orders.paymentStatus, "paid"), inArray(orders.fulfillmentStatus, ["pending", "processing"]))).limit(limit);
  let queued = 0;
  for (const row of rows) { const result = await enqueueCheapDataHubPurchase(row.id); if (result.queued && !result.duplicate) queued += 1; }
  return { scanned: rows.length, queued };
}
