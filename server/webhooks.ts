import crypto from "crypto";
import type { Express, Request, Response } from "express";
import express from "express";
import { claimMonnifyWebhookEvent, creditMonnifyReservedAccountTransfer, getMonnifyPaymentByReference, getPaystackPaymentByReference, markMonnifyWebhookEventProcessed, releaseMonnifyWebhookEvent, verifyAndCreditMonnifyTopup, verifyAndCreditPaystackTopup, verifyAndPayPaystackDataOrder } from "./db";
import { dispatchDataFulfillment } from "./fulfillment";
import { getPaystackSecret } from "./paystack";
import { authenticateCheapDataHubWebhook, parseCheapDataHubWebhook, reconcileCheapDataHubWebhook } from "./cheapdatahubWebhook";
import { processPaystackTransferWebhook } from "./withdrawals";
import { isValidMonnifySignature, parseMonnifyWebhook } from "./monnify";

export function isValidPaystackSignature(rawBody: Buffer, suppliedSignature: string | undefined, secret: string | undefined): boolean {
  if (!secret || !suppliedSignature) return false;
  const expected = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");
  if (expected.length !== suppliedSignature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(suppliedSignature, "utf8"));
}

export function isCheapDataHubWebhooksEnabled(flag = process.env.CHEAPDATAHUB_WEBHOOKS_ENABLED, secret = process.env.CHEAPDATAHUB_WEBHOOK_SECRET): boolean {
  return flag !== "false" && Boolean(secret?.trim());
}

export const CHEAPDATAHUB_WEBHOOKS_ENABLED = isCheapDataHubWebhooksEnabled();

const monnifyWebhookRateWindows = new Map<string, { startedAt: number; count: number }>();

function monnifyWebhookRateLimit(): number {
  const configured = Number(process.env.MONNIFY_WEBHOOK_RATE_LIMIT ?? 120);
  return Number.isInteger(configured) && configured > 0 ? configured : 120;
}

function allowMonnifyWebhookRequest(key: string, now = Date.now()): boolean {
  const window = monnifyWebhookRateWindows.get(key);
  if (!window || now - window.startedAt >= 60_000) {
    monnifyWebhookRateWindows.set(key, { startedAt: now, count: 1 });
    if (monnifyWebhookRateWindows.size > 10_000) {
      monnifyWebhookRateWindows.forEach((entry, entryKey) => {
        if (now - entry.startedAt >= 60_000) monnifyWebhookRateWindows.delete(entryKey);
      });
    }
    return true;
  }
  if (window.count >= monnifyWebhookRateLimit()) return false;
  window.count += 1;
  return true;
}

function setMonnifyWebhookSecurityHeaders(res: Response) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
}

export function registerPaymentWebhooks(app: Express) {
  app.post("/api/cheapdatahub/reconciliation", express.raw({ type: "application/json" }), async (req: Request, res: Response) => {
    if (!CHEAPDATAHUB_WEBHOOKS_ENABLED) {
      res.status(503).json({ accepted: false, message: "CheapDataHub webhook handling is disabled because the signing secret is missing or the feature was explicitly disabled." });
      return;
    }
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
    const secret = process.env.CHEAPDATAHUB_WEBHOOK_SECRET;
    const signature = req.header("x-cheapdatahub-signature");
    if (!secret) {
      res.status(503).json({ accepted: false, message: "CheapDataHub reconciliation is not configured." });
      return;
    }
    if (!authenticateCheapDataHubWebhook(rawBody, signature, secret)) {
      res.status(401).json({ accepted: false, message: "Invalid CheapDataHub webhook signature." });
      return;
    }
    const event = parseCheapDataHubWebhook(rawBody, null);
    if (!event) {
      res.status(400).json({ accepted: false, message: "Invalid CheapDataHub reconciliation payload." });
      return;
    }
    try {
      const result = await reconcileCheapDataHubWebhook(event);
      res.status(200).json({ accepted: true, duplicate: result.duplicate, outcome: result.outcome });
    } catch (error) {
      console.error("[CheapDataHub] Reconciliation processing failed", error);
      res.status(500).json({ accepted: false });
    }
  });

  app.get("/api/paystack/callback", async (req: Request, res: Response) => {
    const reference = typeof req.query.reference === "string" ? req.query.reference : typeof req.query.trxref === "string" ? req.query.trxref : "";
    if (!reference) {
      res.redirect(303, "/wallet/add-money/complete");
      return;
    }

    const payment = await getPaystackPaymentByReference(reference);
    const returnPath = payment?.purpose === "data_order" ? "/buy/complete" : "/wallet/add-money/complete";
    if (!payment) {
      res.redirect(303, `${returnPath}?reference=${encodeURIComponent(reference)}&verification=missing`);
      return;
    }

    try {
      if (payment.purpose === "wallet_topup") await verifyAndCreditPaystackTopup(payment.userId, reference);
      if (payment.purpose === "data_order") {
        const result = await verifyAndPayPaystackDataOrder(payment.userId, reference);
        if (result.paidNow) await dispatchDataFulfillment(result.order.id);
      }
      res.redirect(303, `${returnPath}?reference=${encodeURIComponent(reference)}`);
    } catch {
      res.redirect(303, `${returnPath}?reference=${encodeURIComponent(reference)}&verification=failed`);
    }
  });

  app.get("/api/monnify/callback", async (req: Request, res: Response) => {
    const reference = typeof req.query.paymentReference === "string"
      ? req.query.paymentReference
      : typeof req.query.reference === "string"
        ? req.query.reference
        : "";
    if (!reference) {
      res.redirect(303, "/wallet/add-money/complete?provider=monnify&verification=missing");
      return;
    }

    const payment = await getMonnifyPaymentByReference(reference);
    const returnPath = "/wallet/add-money/complete?provider=monnify";
    if (!payment) {
      res.redirect(303, `${returnPath}&reference=${encodeURIComponent(reference)}&verification=missing`);
      return;
    }

    try {
      await verifyAndCreditMonnifyTopup(payment.userId, reference);
      res.redirect(303, `${returnPath}&reference=${encodeURIComponent(reference)}`);
    } catch {
      res.redirect(303, `${returnPath}&reference=${encodeURIComponent(reference)}&verification=failed`);
    }
  });

  app.post("/api/monnify/webhook", express.raw({ type: "application/json", limit: process.env.MONNIFY_WEBHOOK_BODY_LIMIT ?? "256kb" }), async (req: Request, res: Response) => {
    setMonnifyWebhookSecurityHeaders(res);
    if (!allowMonnifyWebhookRequest(req.ip || "unknown")) {
      res.setHeader("Retry-After", "60");
      res.status(429).json({ accepted: false, message: "Monnify webhook rate limit exceeded." });
      return;
    }
    if (req.is("application/json") !== "application/json") {
      res.status(415).json({ accepted: false, message: "Monnify webhook requires application/json." });
      return;
    }
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
    const signature = req.header("monnify-signature");
    if (!process.env.MONNIFY_SECRET_KEY?.trim()) {
      res.status(503).json({ accepted: false, message: "Monnify webhook is not configured." });
      return;
    }
    if (!isValidMonnifySignature(rawBody, signature)) {
      res.status(401).json({ accepted: false, message: "Invalid Monnify webhook signature." });
      return;
    }

    const event = parseMonnifyWebhook(rawBody);
    if (!event) {
      res.status(400).json({ accepted: false, message: "Invalid Monnify webhook payload." });
      return;
    }

    const eventFingerprint = crypto.createHash("sha256").update(rawBody).digest("hex");
    const reference = event.eventData?.paymentReference ?? event.eventData?.transactionReference;
    const safeEventSummary = JSON.stringify({
      eventType: event.eventType,
      paymentReference: event.eventData?.paymentReference ?? null,
      transactionReference: event.eventData?.transactionReference ?? null,
      paymentStatus: event.eventData?.paymentStatus ?? null,
      amountPaid: event.eventData?.amountPaid ?? null,
      currency: event.eventData?.currency ?? null,
      accountNumber: event.eventData?.accountNumber ?? null,
    });

    // Only a successful collection can credit a wallet. Other Monnify events are
    // acknowledged but never treated as proof of payment.
    let eventId: number | undefined;
    try {
      const claim = await claimMonnifyWebhookEvent({ eventFingerprint, eventType: event.eventType ?? "UNKNOWN", providerReference: reference, payload: safeEventSummary });
      if (!claim.claimed) {
        res.status(200).json({ accepted: true, duplicate: true });
        return;
      }
      eventId = claim.eventId;
      if (event.eventType !== "SUCCESSFUL_TRANSACTION") {
        await markMonnifyWebhookEventProcessed(eventId);
        res.status(200).json({ accepted: true, ignored: true });
        return;
      }
      if (!reference) {
        await markMonnifyWebhookEventProcessed(eventId);
        res.status(400).json({ accepted: false, message: "Monnify payment reference is missing." });
        return;
      }
      const payment = await getMonnifyPaymentByReference(reference);
      if (!payment) {
        const accountNumber = event.eventData?.accountNumber?.trim();
        const transactionReference = event.eventData?.transactionReference?.trim();
        if (accountNumber && transactionReference && event.eventData?.amountPaid !== undefined) {
          const reservedResult = await creditMonnifyReservedAccountTransfer({
            accountNumber,
            transactionReference,
            paymentReference: event.eventData.paymentReference,
            amountPaid: event.eventData.amountPaid,
            currency: event.eventData.currency ?? event.eventData.currencyCode,
            status: event.eventData.paymentStatus,
            payload: rawBody.toString("utf8"),
          });
          await markMonnifyWebhookEventProcessed(eventId);
          res.status(200).json({ accepted: true, credited: reservedResult.credited, reservedAccount: true });
          return;
        }
        // Acknowledge unknown references without creating a wallet credit. The
        // transaction can be investigated from the Monnify dashboard later.
        await markMonnifyWebhookEventProcessed(eventId);
        res.status(200).json({ accepted: true, ignored: true });
        return;
      }
      const result = await verifyAndCreditMonnifyTopup(payment.userId, reference);
      await markMonnifyWebhookEventProcessed(eventId);
      // verifyAndCreditMonnifyTopup atomically changes initialized -> verified;
      // duplicate webhook deliveries therefore return credited=false safely.
      res.status(200).json({ accepted: true, credited: result.credited });
    } catch (error) {
      if (eventId !== undefined) {
        try { await releaseMonnifyWebhookEvent(eventId); } catch { /* preserve the original safe failure */ }
      }
      console.error("[Monnify] Webhook processing failed", error instanceof Error ? error.message : "unknown error");
      res.status(500).json({ accepted: false });
    }
  });

  app.post("/api/paystack/webhook", express.raw({ type: "application/json" }), async (req: Request, res: Response) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
    const secret = getPaystackSecret();
    const signature = req.header("x-paystack-signature");
    if (!secret) {
      res.status(503).json({ accepted: false, message: "Paystack webhook is not configured." });
      return;
    }
    if (!isValidPaystackSignature(rawBody, signature, secret)) {
      res.status(401).json({ accepted: false, message: "Invalid webhook signature." });
      return;
    }

    try {
      const event = JSON.parse(rawBody.toString("utf8")) as { event?: string; data?: { reference?: string } };
      if (["transfer.success", "transfer.failed", "transfer.reversed"].includes(event.event ?? "")) {
        await processPaystackTransferWebhook({ rawBody, eventFingerprint: crypto.createHash("sha256").update(rawBody).digest("hex") });
      }
      if (event.event === "charge.success" && event.data?.reference) {
        const payment = await getPaystackPaymentByReference(event.data.reference);
        if (payment?.purpose === "wallet_topup") await verifyAndCreditPaystackTopup(payment.userId, event.data.reference);
        if (payment?.purpose === "data_order") {
          const result = await verifyAndPayPaystackDataOrder(payment.userId, event.data.reference);
          if (result.paidNow) await dispatchDataFulfillment(result.order.id);
        }
      }
      res.status(200).json({ accepted: true });
    } catch (error) {
      console.error("[Paystack] Webhook processing failed", error);
      res.status(500).json({ accepted: false });
    }
  });
}
