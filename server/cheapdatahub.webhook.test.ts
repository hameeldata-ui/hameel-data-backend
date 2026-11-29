import crypto from "crypto";
import { describe, expect, it } from "vitest";
import { authenticateCheapDataHubWebhook, buildCheapDataHubManualImportDryRun, mapCheapDataHubWebhookOutcome, parseCheapDataHubWebhook, shouldApplyCheapDataHubEvent, validateCheapDataHubManualImport } from "./cheapdatahubWebhook";
import { CHEAPDATAHUB_WEBHOOKS_ENABLED, isCheapDataHubWebhooksEnabled } from "./webhooks";

describe("CheapDataHub webhook secret validation", () => {
  it("enables the signed route when the server secret is configured, with an explicit off switch", () => {
    expect(CHEAPDATAHUB_WEBHOOKS_ENABLED).toBe(true);
    expect(isCheapDataHubWebhooksEnabled(undefined, "server-secret")).toBe(true);
    expect(isCheapDataHubWebhooksEnabled("false", "server-secret")).toBe(false);
    expect(isCheapDataHubWebhooksEnabled("true", "")).toBe(false);
  });
  it("authenticates a lightweight signed event using the configured server secret", () => {
    const secret = process.env.CHEAPDATAHUB_WEBHOOK_SECRET;
    expect(secret).toBeTruthy();
    const rawBody = Buffer.from(JSON.stringify({ event: "processing", reference: "CDH-TEST" }));
    const signature = crypto.createHmac("sha256", secret!).update(rawBody).digest("hex");
    expect(authenticateCheapDataHubWebhook(rawBody, signature, secret)).toBe(true);
  });

  it("parses a valid event with an actual provider reference", () => {
    const rawBody = Buffer.from(JSON.stringify({ event_id: "evt-1", order_reference: "DVH-1", event: "successful", status: "true", reference: "CDH-1" }));
    expect(parseCheapDataHubWebhook(rawBody, 200)).toMatchObject({ eventId: "evt-1", orderReference: "DVH-1", providerReference: "CDH-1", providerStatus: "true", outcome: "confirmed", httpStatus: 200 });
  });

  it("maps accepted, failed, and unknown provider events without treating status=true as confirmation", () => {
    expect(mapCheapDataHubWebhookOutcome("true", "processing", undefined)).toBe("accepted");
    expect(mapCheapDataHubWebhookOutcome("false", "failed", undefined)).toBe("failed");
    expect(mapCheapDataHubWebhookOutcome("true", undefined, undefined)).toBe("accepted");
    expect(mapCheapDataHubWebhookOutcome(undefined, undefined, undefined)).toBe("unknown");
  });

  it("does not reapply a processed event, while allowing an unprocessed event", () => {
    expect(shouldApplyCheapDataHubEvent(null)).toBe(true);
    expect(shouldApplyCheapDataHubEvent(new Date())).toBe(false);
  });

  it("rejects a valid-looking payload with no event or order identity", () => {
    expect(parseCheapDataHubWebhook(Buffer.from(JSON.stringify({ status: "true", reference: "CDH-1" })), 200)).toBeNull();
  });

  it("requires explicit authorization and an actual provider reference for manual imports", () => {
    const base = { idempotencyKey: "manual-1", orderReference: "DVH-1", providerReference: "CDH-1", providerStatus: "processing", outcome: "accepted" as const, httpStatus: 200, responsePayload: "{}", authorized: true as const, reason: "Provider dashboard review" };
    expect(() => validateCheapDataHubManualImport({ ...base, authorized: false as true })).toThrow("explicit authorization");
    expect(() => validateCheapDataHubManualImport({ ...base, providerReference: "" })).toThrow("actual provider reference");
    expect(() => validateCheapDataHubManualImport({ ...base, outcome: "confirmed", confirmationEvidence: undefined })).toThrow("explicit provider evidence");
    expect(() => validateCheapDataHubManualImport(base)).not.toThrow();
  });

  it("returns a no-write dry-run plan for every explicit outcome and duplicate state", () => {
    const outcomes = ["accepted", "confirmed", "failed", "unknown"] as const;
    for (const outcome of outcomes) {
      const input = { idempotencyKey: `manual-${outcome}`, orderReference: "DVH-1", providerReference: "CDH-1", providerStatus: outcome, outcome, httpStatus: 200, responsePayload: "{}", authorized: true as const, reason: "Provider dashboard review", ...(outcome === "confirmed" ? { confirmationEvidence: "Provider dashboard delivered" } : {}) };
      const plan = buildCheapDataHubManualImportDryRun(input, { orderExists: true, fulfillmentExists: true, existingActualProviderReference: null, duplicateEvent: false });
      expect(plan.valid).toBe(true);
      expect(plan.wouldWrite).toBe(true);
      expect(plan.outcome).toBe(outcome);
      expect(plan.changes.fulfillmentEvidence.actualProviderReference).toBe("CDH-1");
      if (outcome !== "confirmed") expect(plan.warnings.length).toBe(1);
    }
    const duplicate = buildCheapDataHubManualImportDryRun({ idempotencyKey: "manual-dup", orderReference: "DVH-1", providerReference: "CDH-1", providerStatus: "processing", outcome: "accepted", httpStatus: 200, responsePayload: "{}", authorized: true, reason: "Provider dashboard review" }, { orderExists: true, fulfillmentExists: true, existingActualProviderReference: null, duplicateEvent: true });
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.wouldWrite).toBe(false);
  });

  it("rejects dry-run inputs for missing orders, fulfillments, and mismatched references", () => {
    const input = { idempotencyKey: "manual-invalid", orderReference: "DVH-1", providerReference: "CDH-1", providerStatus: "processing", outcome: "accepted" as const, httpStatus: 200, responsePayload: "{}", authorized: true as const, reason: "Provider dashboard review" };
    expect(() => buildCheapDataHubManualImportDryRun(input, { orderExists: false, fulfillmentExists: false, existingActualProviderReference: null, duplicateEvent: false })).toThrow("Order not found");
    expect(() => buildCheapDataHubManualImportDryRun(input, { orderExists: true, fulfillmentExists: false, existingActualProviderReference: null, duplicateEvent: false })).toThrow("Fulfillment record not found");
    expect(() => buildCheapDataHubManualImportDryRun(input, { orderExists: true, fulfillmentExists: true, existingActualProviderReference: "CDH-OTHER", duplicateEvent: false })).toThrow("does not match");
  });

  it("rejects status=true as a confirmed delivery claim without evidence", () => {
    expect(() => buildCheapDataHubManualImportDryRun({ idempotencyKey: "manual-true", orderReference: "DVH-1", providerReference: "CDH-1", providerStatus: "true", outcome: "confirmed", httpStatus: 200, responsePayload: '{"status":"true"}', authorized: true, reason: "Provider dashboard review" }, { orderExists: true, fulfillmentExists: true, existingActualProviderReference: null, duplicateEvent: false })).toThrow("explicit provider evidence");
  });

  it("rejects a wrong secret without revealing the configured value", () => {
    const rawBody = Buffer.from("{}");
    const signature = crypto.createHmac("sha256", "wrong-secret").update(rawBody).digest("hex");
    expect(authenticateCheapDataHubWebhook(rawBody, signature, process.env.CHEAPDATAHUB_WEBHOOK_SECRET)).toBe(false);
  });
});
