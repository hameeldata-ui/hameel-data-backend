import crypto from "crypto";
import { and, eq, inArray } from "drizzle-orm";
import { fulfillmentProviderEvents, fulfillmentRecords, orders } from "../drizzle/schema";
import { completeFulfillment, getDb, recoverFailedWalletOrderRefund } from "./db";

export type CheapDataHubWebhookOutcome = "accepted" | "confirmed" | "failed" | "unknown";

export type CheapDataHubManualImport = {
  idempotencyKey: string;
  orderReference: string;
  providerReference: string;
  providerStatus: string;
  outcome: CheapDataHubWebhookOutcome;
  httpStatus: number | null;
  responsePayload: string;
  confirmationEvidence?: string;
  authorized: true;
  reason: string;
};

export type CheapDataHubManualImportSnapshot = {
  orderExists: boolean;
  fulfillmentExists: boolean;
  existingActualProviderReference: string | null;
  duplicateEvent: boolean;
};

export type CheapDataHubManualImportDryRun = {
  valid: true;
  duplicate: boolean;
  wouldWrite: boolean;
  eventId: string;
  outcome: CheapDataHubWebhookOutcome;
  warnings: string[];
  changes: {
    fulfillmentEvidence: Record<string, string | number | null>;
    providerEvent: Record<string, string | number | null>;
  };
};

export type CheapDataHubWebhookEvent = {
  eventId: string;
  orderReference: string;
  providerReference: string | null;
  providerStatus: string | null;
  outcome: CheapDataHubWebhookOutcome;
  payload: string;
  httpStatus: number | null;
};

export function authenticateCheapDataHubWebhook(rawBody: Buffer, suppliedSignature: string | undefined, secret: string | undefined): boolean {
  if (!secret || !suppliedSignature) return false;
  const normalized = suppliedSignature.replace(/^sha256=/i, "").trim();
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  if (expected.length !== normalized.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(normalized, "utf8"));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function stringValue(...values: unknown[]): string | null {
  for (const value of values) if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}

export function validateCheapDataHubManualImport(input: CheapDataHubManualImport): void {
  if (!input.authorized) throw new Error("Manual provider import requires explicit authorization.");
  if (!input.idempotencyKey.trim()) throw new Error("Manual provider import requires an idempotency key.");
  if (!input.orderReference.trim()) throw new Error("Manual provider import requires an order reference.");
  if (!input.providerReference.trim()) throw new Error("Manual provider import requires the actual provider reference.");
  if (!input.providerStatus.trim()) throw new Error("Manual provider import requires the provider status.");
  if (input.reason.trim().length < 10) throw new Error("Manual provider import requires a reason of at least 10 characters.");
  if (input.outcome === "confirmed" && !input.confirmationEvidence?.trim()) throw new Error("Confirmed delivery requires explicit provider evidence.");
}

export function buildCheapDataHubManualImportDryRun(input: CheapDataHubManualImport, snapshot: CheapDataHubManualImportSnapshot): CheapDataHubManualImportDryRun {
  validateCheapDataHubManualImport(input);
  if (!snapshot.orderExists) throw new Error("Order not found.");
  if (!snapshot.fulfillmentExists) throw new Error("Fulfillment record not found.");
  if (snapshot.existingActualProviderReference && snapshot.existingActualProviderReference !== input.providerReference.trim()) throw new Error("Provider reference does not match the existing fulfillment record.");
  const eventId = `manual:${input.idempotencyKey.trim()}`;
  const duplicate = snapshot.duplicateEvent;
  return {
    valid: true,
    duplicate,
    wouldWrite: !duplicate,
    eventId,
    outcome: input.outcome,
    warnings: input.outcome === "confirmed" ? [] : ["This outcome does not confirm final delivery; no delivery confirmation will be inferred."],
    changes: {
      fulfillmentEvidence: { actualProviderReference: input.providerReference.trim(), providerStatus: input.providerStatus.trim(), providerHttpStatus: input.httpStatus, deliveryStatus: input.outcome, responsePayload: input.responsePayload },
      providerEvent: { eventId, providerReference: input.providerReference.trim(), providerStatus: input.providerStatus.trim(), outcome: input.outcome },
    },
  };
}

export function shouldApplyCheapDataHubEvent(processedAt: Date | null): boolean {
  return processedAt === null;
}

export function mapCheapDataHubWebhookOutcome(status: unknown, event: unknown, deliveryStatus: unknown): CheapDataHubWebhookOutcome {
  const normalizedEvent = stringValue(event)?.toLowerCase();
  const normalizedDelivery = stringValue(deliveryStatus)?.toLowerCase();
  const normalizedStatus = stringValue(status)?.toLowerCase();
  if (["successful", "success", "delivered", "confirmed", "completed"].includes(normalizedEvent ?? "") || ["delivered", "confirmed", "completed"].includes(normalizedDelivery ?? "")) return "confirmed";
  if (["failed", "failure", "refunded", "reversed"].includes(normalizedEvent ?? "") || ["failed", "refunded", "reversed"].includes(normalizedDelivery ?? "") || normalizedStatus === "false") return "failed";
  if (["initiated", "processing", "accepted", "pending"].includes(normalizedEvent ?? "") || ["processing", "accepted", "pending"].includes(normalizedDelivery ?? "")) return "accepted";
  if (status === true || normalizedStatus === "true") return "accepted";
  return "unknown";
}

export function parseCheapDataHubWebhook(rawBody: Buffer, httpStatus: number | null): CheapDataHubWebhookEvent | null {
  let parsed: unknown;
  try { parsed = JSON.parse(rawBody.toString("utf8")); } catch { return null; }
  const body = asRecord(parsed);
  if (!body) return null;
  const nested = asRecord(body.data) ?? asRecord(body.result);
  const eventId = stringValue(body.event_id, body.eventId, body.id, nested?.event_id, nested?.eventId, nested?.id);
  const orderReference = stringValue(body.order_reference, body.orderReference, body.order_ref, nested?.order_reference, nested?.orderReference, nested?.order_ref);
  if (!eventId || !orderReference) return null;
  const providerReference = stringValue(body.reference, body.provider_reference, body.providerReference, body.transaction_id, nested?.reference, nested?.provider_reference, nested?.providerReference, nested?.transaction_id);
  const providerStatus = stringValue(body.status, nested?.status);
  const outcome = mapCheapDataHubWebhookOutcome(body.status ?? nested?.status, body.event ?? body.type, body.delivery_status ?? body.deliveryStatus ?? nested?.delivery_status ?? nested?.deliveryStatus);
  return { eventId, orderReference, providerReference, providerStatus, outcome, payload: rawBody.toString("utf8"), httpStatus };
}

export async function dryRunCheapDataHubManualStatus(input: CheapDataHubManualImport): Promise<CheapDataHubManualImportDryRun> {
  validateCheapDataHubManualImport(input);
  const db = await getDb();
  if (!db) throw new Error("Database is not configured.");
  const [order] = await db.select({ id: orders.id }).from(orders).where(eq(orders.reference, input.orderReference.trim())).limit(1);
  const [record] = order ? await db.select({ actualProviderReference: fulfillmentRecords.actualProviderReference }).from(fulfillmentRecords).where(eq(fulfillmentRecords.orderId, order.id)).limit(1) : [];
  const eventId = `manual:${input.idempotencyKey.trim()}`;
  const [existing] = await db.select({ processedAt: fulfillmentProviderEvents.processedAt }).from(fulfillmentProviderEvents).where(eq(fulfillmentProviderEvents.eventId, eventId)).limit(1);
  return buildCheapDataHubManualImportDryRun(input, { orderExists: Boolean(order), fulfillmentExists: Boolean(record), existingActualProviderReference: record?.actualProviderReference ?? null, duplicateEvent: Boolean(existing?.processedAt) });
}

export async function reconcileCheapDataHubManualStatus(input: CheapDataHubManualImport, adminUserId: number) {
  validateCheapDataHubManualImport(input);
  const db = await getDb();
  if (!db) throw new Error("Database is not configured.");
  const eventId = `manual:${input.idempotencyKey.trim()}`;
  const [order] = await db.select().from(orders).where(eq(orders.reference, input.orderReference.trim())).limit(1);
  if (!order) throw new Error("Order not found.");
  const [record] = await db.select().from(fulfillmentRecords).where(eq(fulfillmentRecords.orderId, order.id)).limit(1);
  if (!record) throw new Error("Fulfillment record not found.");
  if (record.actualProviderReference && record.actualProviderReference !== input.providerReference.trim()) throw new Error("Provider reference does not match the existing fulfillment record.");
  const [existing] = await db.select().from(fulfillmentProviderEvents).where(eq(fulfillmentProviderEvents.eventId, eventId)).limit(1);
  if (existing?.processedAt) return { duplicate: true, outcome: existing.outcome };
  const payload = JSON.stringify({ source: "provider-dashboard-manual-import", adminUserId, reason: input.reason.trim(), confirmationEvidence: input.confirmationEvidence?.trim() || null, response: input.responsePayload });
  if (!existing) await db.insert(fulfillmentProviderEvents).values({ eventId, provider: "cheapdatahub", orderReference: order.reference, providerReference: input.providerReference.trim(), providerStatus: input.providerStatus.trim(), outcome: input.outcome, payload });
  const completion = await completeFulfillment({ orderId: order.id, fulfillmentId: record.id, providerReference: input.providerReference.trim(), actualProviderReference: input.providerReference.trim(), providerStatus: input.providerStatus.trim(), providerHttpStatus: input.httpStatus, responsePayload: input.responsePayload, deliveryStatus: input.outcome });
  await db.update(fulfillmentProviderEvents).set({ processedAt: new Date() }).where(eq(fulfillmentProviderEvents.eventId, eventId));
  return { duplicate: false, outcome: input.outcome, completion };
}

export async function reconcileCheapDataHubWebhook(event: CheapDataHubWebhookEvent) {
  const db = await getDb();
  if (!db) throw new Error("Database is not configured.");
  const [existing] = await db.select().from(fulfillmentProviderEvents).where(eq(fulfillmentProviderEvents.eventId, event.eventId)).limit(1);
  if (existing?.processedAt) return { duplicate: true, outcome: existing.outcome };
  if (!existing) {
    await db.insert(fulfillmentProviderEvents).values({ eventId: event.eventId, provider: "cheapdatahub", orderReference: event.orderReference, providerReference: event.providerReference, providerStatus: event.providerStatus, outcome: event.outcome, payload: event.payload });
  }
  const [order] = await db.select().from(orders).where(eq(orders.reference, event.orderReference)).limit(1);
  if (!order) throw new Error("Order not found.");
  const [record] = await db.select().from(fulfillmentRecords).where(eq(fulfillmentRecords.orderId, order.id)).limit(1);
  if (!record) throw new Error("Fulfillment record not found.");
  if (event.outcome === "confirmed" && !event.providerReference) throw new Error("Confirmed CheapDataHub delivery requires an actual provider reference.");
  const completion = await completeFulfillment({
    orderId: order.id,
    fulfillmentId: record.id,
    providerReference: event.providerReference ?? record.providerReference ?? null,
    actualProviderReference: event.providerReference,
    providerStatus: event.providerStatus,
    providerHttpStatus: event.httpStatus,
    responsePayload: event.payload,
    deliveryStatus: event.outcome,
  });
  if (event.outcome === "failed") await recoverFailedWalletOrderRefund(order.reference).catch(() => undefined);
  await db.update(fulfillmentProviderEvents).set({ processedAt: new Date() }).where(eq(fulfillmentProviderEvents.eventId, event.eventId));
  return { duplicate: false, outcome: event.outcome, completion };
}
