import { and, desc, eq, sql } from "drizzle-orm";
import { billOrders, payments, users, walletBalanceBuckets, walletBucketTransactions } from "../drizzle/schema";
import { BusinessRuleError, getDb, getServiceCharge } from "./db";
import { createReference, normalizeNigerianPhone } from "./domain";
import { initializePaystackTransaction, verifyPaystackTransaction } from "./paystack";
import { initializeMonnifyTransaction, verifyMonnifyTransaction } from "./monnify";
import { isExactPaystackPayment } from "./safeguards";
import { EducationUnsupportedError } from "./education";
import type { ServiceChargeType } from "./serviceCharges";
import { processFailedPaystackRefund } from "./refunds";
import { CHEAPDATAHUB_PROVIDER_SLUG } from "./cheapdatahubProvider";
import { calculatePaystackTotalKobo, calculateWalletFeeKobo, calculateWalletTotalKobo } from "../shared/paymentFees";
import { ENV } from "./_core/env";

export const CHEAPDATAHUB_BILL_FULFILLMENT_DISABLED_MESSAGE = "CheapDataHub bill fulfillment is prepared but disabled until the owner supplies credentials and explicitly approves activation.";

type BillService = "airtime" | "electricity" | "cable" | "waec" | "jamb" | "neco";
type BillInput = { userId: number; email: string; service: BillService; billAmountNaira: number; recipientPhoneNumber: string; idempotencyKey: string; callbackUrl: string; network?: string; accountReference?: string; provider?: string; meterType?: "PREPAID" | "POSTPAID"; disco?: string; serviceCode?: string; packageName?: string; validationToken?: string };

export function billFulfillmentMode(): "mock" | "live" { return process.env.BILL_FULFILLMENT_MODE?.trim().toLowerCase() === "live" ? "live" : "mock"; }
export function billRefundMode(): "manual" | "live" { return process.env.BILL_PAYSTACK_REFUND_MODE?.trim().toLowerCase() === "live" ? "live" : "manual"; }

export function validateBillInput(input: BillInput) {
  if (!Number.isInteger(input.billAmountNaira) || input.billAmountNaira < 50 || input.billAmountNaira > 1_000_000) throw new BusinessRuleError("Enter a valid bill amount.");
  if (input.service === "waec" || input.service === "jamb" || input.service === "neco") throw new BusinessRuleError("Education services are coming soon.");
  const phone = normalizeNigerianPhone(input.recipientPhoneNumber);
  if (!phone) throw new BusinessRuleError("Enter a valid Nigerian phone number.");
  if (input.service === "electricity" && !/^\d{11}$/.test((input.accountReference ?? "").trim())) throw new BusinessRuleError("Electricity meter number must be exactly 11 digits.");
  if (input.service === "cable" && !/^\d{10,20}$/.test((input.accountReference ?? "").trim())) throw new BusinessRuleError("Cable smartcard number must be at least 10 digits.");
  return phone;
}

async function ensureHameelDataWalletBucket(tx: any, userId: number) {
  const [existing] = await tx.select().from(walletBalanceBuckets).where(and(eq(walletBalanceBuckets.userId, userId), eq(walletBalanceBuckets.source, "user_transfer"))).limit(1);
  if (existing) return existing;
  await tx.insert(walletBalanceBuckets).values({ userId, source: "user_transfer", balanceKobo: 0, status: "active" });
  const [created] = await tx.select().from(walletBalanceBuckets).where(and(eq(walletBalanceBuckets.userId, userId), eq(walletBalanceBuckets.source, "user_transfer"))).limit(1);
  if (!created) throw new BusinessRuleError("The HAMEEL DATA admin wallet could not be initialized.");
  return created;
}

export async function createWalletBillOrder(input: {
  userId: number;
  service: "airtime" | "electricity" | "cable";
  billAmountNaira: number;
  recipientPhoneNumber: string;
  idempotencyKey: string;
  network?: string;
  accountReference?: string;
  provider?: string;
  meterType?: "PREPAID" | "POSTPAID";
  disco?: string;
  serviceCode?: string;
  packageName?: string;
}) {
  if (input.service === "airtime" && !(input.network ?? "").trim()) throw new BusinessRuleError("Select an airtime network.");
  const phone = validateBillInput({ ...input, email: "", callbackUrl: "" });
  const charge = await getServiceCharge(input.service as ServiceChargeType);
  const baseTotalKobo = (input.billAmountNaira + charge.amount) * 100;
  const walletFeeKobo = calculateWalletFeeKobo(baseTotalKobo);
  const totalAmountKobo = calculateWalletTotalKobo(baseTotalKobo);
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");

  try {
    let billOrderId = 0;
    await db.transaction(async tx => {
      const buckets = await tx.select().from(walletBalanceBuckets).where(and(eq(walletBalanceBuckets.userId, input.userId), eq(walletBalanceBuckets.status, "active")));
      const monnifyWallet = buckets.find(bucket => bucket.source === "monnify");
      const hameelWallet = buckets.find(bucket => bucket.source === "user_transfer");
      const monnifyDebitKobo = Math.min(monnifyWallet?.balanceKobo ?? 0, totalAmountKobo);
      const hameelDebitKobo = totalAmountKobo - monnifyDebitKobo;
      if (hameelDebitKobo > (hameelWallet?.balanceKobo ?? 0)) throw new BusinessRuleError("Your combined wallet balance is not enough for this order. Add money first, then return here to pay with Wallet.");
      const debitSources = [{ bucket: monnifyWallet, source: "monnify" as const, amountKobo: monnifyDebitKobo }, { bucket: hameelWallet, source: "user_transfer" as const, amountKobo: hameelDebitKobo }].filter(item => item.bucket && item.amountKobo > 0) as Array<{ bucket: typeof walletBalanceBuckets.$inferSelect; source: "monnify" | "user_transfer"; amountKobo: number }>;
      if (!debitSources.length) throw new BusinessRuleError("Your combined wallet is unavailable.");
      for (const item of debitSources) {
        const debitResult = await tx.execute(sql`UPDATE ${walletBalanceBuckets} SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} - ${item.amountKobo} WHERE ${walletBalanceBuckets.id} = ${item.bucket.id} AND ${walletBalanceBuckets.status} = 'active' AND ${walletBalanceBuckets.balanceKobo} >= ${item.amountKobo}`);
        if (Number((debitResult as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0) !== 1) throw new BusinessRuleError("Your combined wallet balance changed. Please try this order again.");
      }
      const walletReference = createReference("WLT");
      for (const item of debitSources) {
        const [updatedWallet] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, item.bucket.id)).limit(1);
        if (!updatedWallet) throw new BusinessRuleError("Wallet balance could not be refreshed.");
        await tx.insert(walletBucketTransactions).values({ bucketId: item.bucket.id, userId: input.userId, source: item.source, type: "purchase", direction: "debit", status: "completed", amountKobo: item.amountKobo, balanceAfterKobo: updatedWallet.balanceKobo, reference: item.source === "monnify" ? createReference("MNF") : walletReference, idempotencyKey: `wallet:bill:${input.idempotencyKey}:${item.source}`, narration: `${input.service} purchase from ${item.source === "monnify" ? "Monnify Wallet" : "HAMEEL DATA Wallet"}` });
      }
      const [admin] = await tx.select({ id: users.id }).from(users).where(and(eq(users.openId, ENV.ownerOpenId), eq(users.role, "admin"))).limit(1);
      if (!admin) throw new BusinessRuleError("The HAMEEL DATA admin wallet is not configured.");
      const adminBucket = await ensureHameelDataWalletBucket(tx, admin.id);
      if (adminBucket.status !== "active") throw new BusinessRuleError("The HAMEEL DATA admin wallet is unavailable.");
      const [existingMerchantCredit] = await tx.select({ id: walletBucketTransactions.id }).from(walletBucketTransactions).where(eq(walletBucketTransactions.idempotencyKey, `merchant:bill:${input.idempotencyKey}`)).limit(1);
      if (!existingMerchantCredit) {
        await tx.execute(sql`UPDATE ${walletBalanceBuckets} SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} + ${totalAmountKobo} WHERE ${walletBalanceBuckets.id} = ${adminBucket.id} AND ${walletBalanceBuckets.status} = 'active'`);
        const [adminAfter] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, adminBucket.id)).limit(1);
        if (!adminAfter) throw new BusinessRuleError("The HAMEEL DATA admin wallet could not be refreshed.");
        await tx.insert(walletBucketTransactions).values({ bucketId: adminBucket.id, userId: admin.id, source: "user_transfer", type: "funding", direction: "credit", status: "completed", amountKobo: totalAmountKobo, balanceAfterKobo: adminAfter.balanceKobo, reference: createReference("MER"), idempotencyKey: `merchant:bill:${input.idempotencyKey}`, narration: `${input.service} sale received from customer`, relatedUserId: input.userId });
      }
      const billReference = createReference("BILL");
      const billResult = await tx.insert(billOrders).values({ userId: input.userId, reference: billReference, idempotencyKey: input.idempotencyKey, service: input.service, network: input.network?.trim().toUpperCase() || null, provider: CHEAPDATAHUB_PROVIDER_SLUG, recipientPhoneNumber: phone, accountReference: input.accountReference?.trim() || null, billAmountKobo: input.billAmountNaira * 100, serviceChargeKobo: charge.amount * 100 + walletFeeKobo, totalAmountKobo, currency: "NGN", paymentStatus: "paid", fulfillmentStatus: "pending", providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_PROVIDER_SLUG, mode: billFulfillmentMode(), paymentMethod: "wallet", queued: false, walletFeeKobo }) });
      billOrderId = Number((billResult as unknown as [{ insertId: number }])[0]?.insertId);
      await tx.insert(payments).values({ userId: input.userId, billOrderId, purpose: "bill_order", provider: "wallet", providerReference: walletReference, idempotencyKey: `payment:bill:${input.idempotencyKey}`, amountKobo: totalAmountKobo, currency: "NGN", status: "verified", verifiedAt: new Date() });
    });
    const [billOrder] = await db.select().from(billOrders).where(eq(billOrders.id, billOrderId)).limit(1);
    if (!billOrder) throw new BusinessRuleError("The Wallet order could not be located after payment.");
    return { billOrder, alreadyExists: false as const };
  } catch (error) {
    const [existing] = await db.select().from(billOrders).where(and(eq(billOrders.userId, input.userId), eq(billOrders.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) return { billOrder: existing, alreadyExists: true as const };
    throw error;
  }
}

export async function createWalletAirtimeOrder(input: {
  userId: number;
  billAmountNaira: number;
  recipientPhoneNumber: string;
  network: string;
  idempotencyKey: string;
}) {
  return createWalletBillOrder({ ...input, service: "airtime" });
}

export async function initializePaystackBillOrder(input: BillInput) {
  if (input.service === "airtime") throw new BusinessRuleError("Airtime can only be paid from the customer wallet.");
  const phone = validateBillInput(input);
  const charge = await getServiceCharge(input.service as ServiceChargeType);
  const totalAmountKobo = (input.billAmountNaira + charge.amount) * 100;
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [existing] = await db.select().from(billOrders).where(and(eq(billOrders.userId, input.userId), eq(billOrders.idempotencyKey, input.idempotencyKey))).limit(1);
  if (existing) {
    const [payment] = await db.select().from(payments).where(eq(payments.billOrderId, existing.id)).limit(1);
    return { billOrder: existing, reference: payment?.providerReference, authorizationUrl: undefined, alreadyExists: true };
  }
  const billReference = createReference("BILL");
  const paymentReference = createReference("PAY");
  let billOrderId = 0;
  await db.transaction(async tx => {
    const result = await tx.insert(billOrders).values({ userId: input.userId, reference: billReference, idempotencyKey: input.idempotencyKey, service: input.service, network: input.network ?? null, provider: CHEAPDATAHUB_PROVIDER_SLUG, recipientPhoneNumber: phone, accountReference: input.accountReference?.trim() || null, billAmountKobo: input.billAmountNaira * 100, serviceChargeKobo: charge.amount * 100, totalAmountKobo, currency: "NGN", paymentStatus: "pending", fulfillmentStatus: "pending", providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_PROVIDER_SLUG, providerMode: "disabled", service: input.service, selectedProvider: input.provider, meterType: input.meterType, disco: input.disco, serviceCode: input.serviceCode, packageName: input.packageName, validationToken: input.validationToken }) });
    billOrderId = Number((result as unknown as [{ insertId: number }])[0]?.insertId);
    await tx.insert(payments).values({ userId: input.userId, billOrderId, purpose: "bill_order", provider: "paystack", providerReference: paymentReference, idempotencyKey: `payment:${input.idempotencyKey}`, amountKobo: calculatePaystackTotalKobo(totalAmountKobo), currency: "NGN", status: "initialized" });
  });
  try {
    const initialized = await initializePaystackTransaction({ email: input.email, amountKobo: (await db.select().from(payments).where(eq(payments.billOrderId, billOrderId)).limit(1))[0]?.amountKobo ?? 0, reference: paymentReference, callbackUrl: `${input.callbackUrl}${input.callbackUrl.includes("?") ? "&" : "?"}bill=${encodeURIComponent(billReference)}`, metadata: { userId: input.userId, billOrderId, purpose: "bill_order", service: input.service } });
    const [billOrder] = await db.select().from(billOrders).where(eq(billOrders.id, billOrderId)).limit(1);
    if (!billOrder) throw new BusinessRuleError("The bill order could not be reopened.");
    return { billOrder, reference: initialized.reference, authorizationUrl: initialized.authorizationUrl, alreadyExists: false };
  } catch (error) {
    await db.update(payments).set({ status: "failed" }).where(and(eq(payments.billOrderId, billOrderId), eq(payments.status, "initialized")));
    await db.update(billOrders).set({ paymentStatus: "failed", fulfillmentStatus: "failed", failureReason: error instanceof Error ? error.message.slice(0, 255) : "Paystack initialization failed." }).where(eq(billOrders.id, billOrderId));
    throw error;
  }
}

export async function initializeMonnifyBillOrder(input: BillInput) {
  if (input.service === "airtime") throw new BusinessRuleError("Airtime can only be paid from the customer wallet.");
  const phone = validateBillInput(input);
  const charge = await getServiceCharge(input.service as ServiceChargeType);
  const totalAmountKobo = (input.billAmountNaira + charge.amount) * 100;
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [existing] = await db.select().from(billOrders).where(and(eq(billOrders.userId, input.userId), eq(billOrders.idempotencyKey, input.idempotencyKey))).limit(1);
  if (existing) {
    const [payment] = await db.select().from(payments).where(eq(payments.billOrderId, existing.id)).limit(1);
    return { billOrder: existing, reference: payment?.providerReference, authorizationUrl: undefined, alreadyExists: true };
  }
  const billReference = createReference("BILL");
  const paymentReference = createReference("PAY");
  let billOrderId = 0;
  await db.transaction(async tx => {
    const result = await tx.insert(billOrders).values({ userId: input.userId, reference: billReference, idempotencyKey: input.idempotencyKey, service: input.service, network: input.network ?? null, provider: CHEAPDATAHUB_PROVIDER_SLUG, recipientPhoneNumber: phone, accountReference: input.accountReference?.trim() || null, billAmountKobo: input.billAmountNaira * 100, serviceChargeKobo: charge.amount * 100, totalAmountKobo, currency: "NGN", paymentStatus: "pending", fulfillmentStatus: "pending", providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_PROVIDER_SLUG, providerMode: "disabled", service: input.service, selectedProvider: input.provider, meterType: input.meterType, disco: input.disco, serviceCode: input.serviceCode, packageName: input.packageName, validationToken: input.validationToken }) });
    billOrderId = Number((result as unknown as [{ insertId: number }])[0]?.insertId);
    await tx.insert(payments).values({ userId: input.userId, billOrderId, purpose: "bill_order", provider: "monnify", providerReference: paymentReference, idempotencyKey: `monnify-payment:${input.idempotencyKey}`, amountKobo: totalAmountKobo, currency: "NGN", status: "initialized" });
  });
  try {
    const initialized = await initializeMonnifyTransaction({ email: input.email, amountKobo: totalAmountKobo, paymentReference, redirectUrl: `${input.callbackUrl}${input.callbackUrl.includes("?") ? "&" : "?"}bill=${encodeURIComponent(billReference)}`, metadata: { userId: input.userId, billOrderId, purpose: "bill_order", service: input.service }, paymentDescription: `HAMEEL DATA ${input.service} payment` });
    await db.update(payments).set({ providerReference: initialized.paymentReference, providerTransactionId: initialized.transactionReference }).where(and(eq(payments.providerReference, paymentReference), eq(payments.status, "initialized")));
    const [billOrder] = await db.select().from(billOrders).where(eq(billOrders.id, billOrderId)).limit(1);
    if (!billOrder) throw new BusinessRuleError("The bill order could not be reopened.");
    return { billOrder, reference: initialized.paymentReference, checkoutUrl: initialized.checkoutUrl, alreadyExists: false };
  } catch (error) {
    await db.update(payments).set({ status: "failed" }).where(and(eq(payments.billOrderId, billOrderId), eq(payments.status, "initialized")));
    await db.update(billOrders).set({ paymentStatus: "failed", fulfillmentStatus: "failed", failureReason: error instanceof Error ? error.message.slice(0, 255) : "Paystack initialization failed." }).where(eq(billOrders.id, billOrderId));
    throw error;
  }
}

async function recordBillFulfillmentFailure(billOrderId: number, reason: string) {
  const result = await processFailedPaystackRefund({ billOrderId }, reason);
  return { refunded: result.status === "completed", refundMode: result.method, refundStatus: result.status, message: result.status === "completed" ? "Original payment method refunded." : "Refund is pending reconciliation." };
}

export async function verifyPaystackBillOrder(userId: number, reference: string) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [payment] = await db.select().from(payments).where(and(eq(payments.providerReference, reference), eq(payments.userId, userId), eq(payments.purpose, "bill_order"))).limit(1);
  if (!payment?.billOrderId) throw new BusinessRuleError("Bill payment reference not found.");
  const [billOrder] = await db.select().from(billOrders).where(and(eq(billOrders.id, payment.billOrderId), eq(billOrders.userId, userId))).limit(1);
  if (!billOrder) throw new BusinessRuleError("Bill order not found.");
  if (payment.status === "verified" && billOrder.paymentStatus === "paid") return { billOrder, payment, fulfillment: { mode: billFulfillmentMode(), status: billOrder.fulfillmentStatus, providerCalled: false, message: "Payment already verified; no duplicate fulfillment was attempted." } };
  const verified = await verifyPaystackTransaction(reference);
  if (!isExactPaystackPayment({ reference: payment.providerReference, amountKobo: payment.amountKobo, currency: payment.currency }, verified)) {
    await db.update(payments).set({ status: "failed", verificationPayload: verified.payload }).where(and(eq(payments.id, payment.id), eq(payments.status, "initialized")));
    await db.update(billOrders).set({ paymentStatus: "failed", fulfillmentStatus: "failed", failureReason: "Paystack verification did not match the bill amount, currency, reference, or success status." }).where(eq(billOrders.id, billOrder.id));
    throw new BusinessRuleError("Paystack verification did not match this bill payment.");
  }
  await db.transaction(async tx => {
    const [currentPayment] = await tx.select().from(payments).where(eq(payments.id, payment.id)).limit(1);
    if (!currentPayment || (currentPayment.status !== "initialized" && currentPayment.status !== "verified")) throw new BusinessRuleError("This bill payment is no longer verifiable.");
    await tx.update(payments).set({ status: "verified", providerTransactionId: verified.transactionId, verificationPayload: verified.payload, verifiedAt: new Date() }).where(eq(payments.id, payment.id));
    await tx.update(billOrders).set({ paymentStatus: "paid", paidAt: new Date(), fulfillmentStatus: "processing" }).where(and(eq(billOrders.id, billOrder.id), eq(billOrders.paymentStatus, "pending")));
  });
  let fulfillment;
  try { fulfillment = await dispatchBillFulfillment(billOrder.id); }
  catch (error) { fulfillment = await recordBillFulfillmentFailure(billOrder.id, error instanceof Error ? error.message : "Provider fulfillment failed."); }
  const [updated] = await db.select().from(billOrders).where(eq(billOrders.id, billOrder.id)).limit(1);
  return { billOrder: updated, payment: verified, fulfillment };
}

export async function verifyMonnifyBillOrder(userId: number, reference: string) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [payment] = await db.select().from(payments).where(and(eq(payments.providerReference, reference), eq(payments.userId, userId), eq(payments.purpose, "bill_order"))).limit(1);
  if (!payment?.billOrderId) throw new BusinessRuleError("Bill payment reference not found.");
  const [billOrder] = await db.select().from(billOrders).where(and(eq(billOrders.id, payment.billOrderId), eq(billOrders.userId, userId))).limit(1);
  if (!billOrder) throw new BusinessRuleError("Bill order not found.");
  if (payment.status === "verified" && billOrder.paymentStatus === "paid") return { billOrder, payment, fulfillment: { mode: billFulfillmentMode(), status: billOrder.fulfillmentStatus, providerCalled: false, message: "Payment already verified; no duplicate fulfillment was attempted." } };
  const verified = await verifyMonnifyTransaction(reference);
  if (!(verified.paymentReference === payment.providerReference && verified.amountKobo === payment.amountKobo && verified.currency === payment.currency && verified.status.toUpperCase() === "PAID")) {
    await db.update(payments).set({ status: "failed", verificationPayload: verified.payload }).where(and(eq(payments.id, payment.id), eq(payments.status, "initialized")));
    await db.update(billOrders).set({ paymentStatus: "failed", fulfillmentStatus: "failed", failureReason: "Monnify verification did not match the bill amount, currency, reference, or success status." }).where(eq(billOrders.id, billOrder.id));
    throw new BusinessRuleError("Monnify verification did not match this bill payment.");
  }
  await db.transaction(async tx => {
    const [currentPayment] = await tx.select().from(payments).where(eq(payments.id, payment.id)).limit(1);
    if (!currentPayment || (currentPayment.status !== "initialized" && currentPayment.status !== "verified")) throw new BusinessRuleError("This bill payment is no longer verifiable.");
    await tx.update(payments).set({ status: "verified", providerTransactionId: verified.transactionId, verificationPayload: verified.payload, verifiedAt: new Date() }).where(eq(payments.id, payment.id));
    await tx.update(billOrders).set({ paymentStatus: "paid", paidAt: new Date(), fulfillmentStatus: "processing" }).where(and(eq(billOrders.id, billOrder.id), eq(billOrders.paymentStatus, "pending")));
  });
  let fulfillment;
  try { fulfillment = await dispatchBillFulfillment(billOrder.id); }
  catch (error) { fulfillment = { refunded: false, refundMode: "manual", refundStatus: "pending", message: error instanceof Error ? error.message : "Provider fulfillment is pending reconciliation." }; }
  const [updated] = await db.select().from(billOrders).where(eq(billOrders.id, billOrder.id)).limit(1);
  return { billOrder: updated, payment: verified, fulfillment };
}

export async function dispatchBillFulfillment(billOrderId: number) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [billOrder] = await db.select().from(billOrders).where(eq(billOrders.id, billOrderId)).limit(1);
  if (!billOrder) throw new BusinessRuleError("Bill order not found.");
  if (billOrder.paymentStatus !== "paid") throw new BusinessRuleError("Verified Paystack payment is required before bill fulfillment.");
  if (billOrder.service === "waec" || billOrder.service === "jamb" || billOrder.service === "neco") { await db.update(billOrders).set({ fulfillmentStatus: "unsupported", failureReason: "Education services are coming soon and have no approved provider endpoint." }).where(eq(billOrders.id, billOrder.id)); throw new EducationUnsupportedError(); }
  if (billOrder.service === "airtime" && billFulfillmentMode() === "live") {
    await db.update(billOrders).set({ fulfillmentStatus: "pending", providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_PROVIDER_SLUG, mode: "live", providerCalled: false, queued: true, message: "Airtime queued for the CheapDataHub worker." }) }).where(and(eq(billOrders.id, billOrder.id), eq(billOrders.paymentStatus, "paid")));
    return { mode: "live" as const, status: "pending" as const, providerCalled: false, queued: true as const, message: "Airtime queued for the CheapDataHub worker." };
  }
  await db.update(billOrders).set({ fulfillmentStatus: "pending", providerResponse: JSON.stringify({ provider: CHEAPDATAHUB_PROVIDER_SLUG, mode: "disabled", providerCalled: false, message: CHEAPDATAHUB_BILL_FULFILLMENT_DISABLED_MESSAGE }) }).where(and(eq(billOrders.id, billOrder.id), eq(billOrders.paymentStatus, "paid")));
  return { mode: "disabled" as const, status: "pending" as const, providerCalled: false, message: CHEAPDATAHUB_BILL_FULFILLMENT_DISABLED_MESSAGE };
}

export async function listCustomerBillOrders(userId: number) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  return db.select({ id: billOrders.id, userId: billOrders.userId, reference: billOrders.reference, service: billOrders.service, network: billOrders.network, recipientPhoneNumber: billOrders.recipientPhoneNumber, accountReference: billOrders.accountReference, billAmountKobo: billOrders.billAmountKobo, serviceChargeKobo: billOrders.serviceChargeKobo, totalAmountKobo: billOrders.totalAmountKobo, currency: billOrders.currency, paymentStatus: billOrders.paymentStatus, fulfillmentStatus: billOrders.fulfillmentStatus, providerReference: billOrders.providerReference, failureReason: billOrders.failureReason, paidAt: billOrders.paidAt, fulfilledAt: billOrders.fulfilledAt, createdAt: billOrders.createdAt, updatedAt: billOrders.updatedAt }).from(billOrders).where(eq(billOrders.userId, userId)).orderBy(desc(billOrders.createdAt));
}

/** Read-only Admin service view; deliberately excludes data orders and wallet ledgers. */
export async function listAdminBillOrders(service: "airtime" | "electricity" | "cable" = "airtime") {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  return db.select({
    id: billOrders.id,
    reference: billOrders.reference,
    service: billOrders.service,
    network: billOrders.network,
    recipientPhoneNumber: billOrders.recipientPhoneNumber,
    billAmountKobo: billOrders.billAmountKobo,
    serviceChargeKobo: billOrders.serviceChargeKobo,
    totalAmountKobo: billOrders.totalAmountKobo,
    paymentStatus: billOrders.paymentStatus,
    fulfillmentStatus: billOrders.fulfillmentStatus,
    providerReference: billOrders.providerReference,
    failureReason: billOrders.failureReason,
    paidAt: billOrders.paidAt,
    fulfilledAt: billOrders.fulfilledAt,
    createdAt: billOrders.createdAt,
    updatedAt: billOrders.updatedAt,
  }).from(billOrders).where(eq(billOrders.service, service)).orderBy(desc(billOrders.createdAt));
}
