import { and, eq, sql } from "drizzle-orm";
import { billOrders, orders, payments, refunds, walletTransactions, wallets } from "../drizzle/schema";
import { BusinessRuleError, getDb } from "./db";
import { refundPaystackTransaction } from "./paystack";

export type RefundTarget = { orderId?: number; billOrderId?: number };

function walletRefundKey(reference: string) { return `wallet-refund:${reference}`; }

function refundMode(): "manual" | "live" {
  return process.env.PAYSTACK_REFUND_MODE?.trim().toLowerCase() === "live" ? "live" : "manual";
}

export async function processFailedPaystackRefund(target: RefundTarget, reason: string) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const paymentWhere = target.orderId
    ? and(eq(payments.orderId, target.orderId), eq(payments.purpose, "data_order"))
    : target.billOrderId
      ? and(eq(payments.billOrderId, target.billOrderId), eq(payments.purpose, "bill_order"))
      : undefined;
  if (!paymentWhere) throw new BusinessRuleError("A refund target is required.");
  const [payment] = await db.select().from(payments).where(paymentWhere).limit(1);
  if (!payment) throw new BusinessRuleError("The original payment record was not found.");
  if (payment.status !== "verified") return { method: "paystack" as const, status: "pending" as const, reason: "Payment is not in a verified state." };

  const targetReference = target.orderId ? (await db.select({ reference: orders.reference }).from(orders).where(eq(orders.id, target.orderId)).limit(1))[0]?.reference : (await db.select({ reference: billOrders.reference }).from(billOrders).where(eq(billOrders.id, target.billOrderId!)).limit(1))[0]?.reference;
  if (!targetReference) throw new BusinessRuleError("The failed transaction reference was not found.");

  if (payment.provider === "wallet") {
    const idempotencyKey = walletRefundKey(targetReference);
    const [existingLedger] = await db.select().from(walletTransactions).where(eq(walletTransactions.idempotencyKey, idempotencyKey)).limit(1);
    if (existingLedger) return { method: "wallet" as const, status: "completed" as const, alreadyHandled: true, reference: existingLedger.reference };
    const [debit] = await db.select().from(walletTransactions).where(and(eq(walletTransactions.id, payment.walletTransactionId!), eq(walletTransactions.direction, "debit"), eq(walletTransactions.status, "completed"))).limit(1);
    if (!debit) return { method: "wallet" as const, status: "pending" as const, reason: "Original Wallet debit is not available for safe refund." };
    const result = await db.transaction(async tx => {
      const [wallet] = await tx.select().from(wallets).where(and(eq(wallets.id, debit.walletId), eq(wallets.status, "active"))).limit(1);
      if (!wallet) throw new BusinessRuleError("The customer wallet is unavailable for refund.");
      await tx.execute(sql`UPDATE ${wallets} SET ${wallets.balanceKobo} = ${wallets.balanceKobo} + ${debit.amountKobo} WHERE ${wallets.id} = ${wallet.id}`);
      const [updatedWallet] = await tx.select().from(wallets).where(eq(wallets.id, wallet.id)).limit(1);
      if (!updatedWallet) throw new BusinessRuleError("The customer wallet could not be refreshed for refund.");
      const refundReference = `REFUND-${targetReference}`;
      await tx.insert(walletTransactions).values({ walletId: wallet.id, userId: payment.userId, type: "refund", direction: "credit", status: "completed", amountKobo: debit.amountKobo, balanceAfterKobo: updatedWallet.balanceKobo, reference: refundReference, idempotencyKey, narration: `Refund for failed transaction ${targetReference}` });
      await tx.insert(refunds).values({ userId: payment.userId, paymentId: payment.id, orderId: target.orderId ?? null, billOrderId: target.billOrderId ?? null, method: "wallet", status: "completed", amountKobo: debit.amountKobo, reference: refundReference, idempotencyKey: `refund-ledger:${idempotencyKey}`, auditNote: "Original Wallet payment refunded to the Customer Wallet." });
      await tx.update(payments).set({ status: "reversed" }).where(and(eq(payments.id, payment.id), eq(payments.status, "verified")));
      if (target.orderId) await tx.update(orders).set({ status: "refunded", paymentStatus: "reversed", fulfillmentStatus: "failed" }).where(eq(orders.id, target.orderId));
      if (target.billOrderId) await tx.update(billOrders).set({ paymentStatus: "reversed", fulfillmentStatus: "failed", failureReason: "Provider failed; original Wallet payment refunded." }).where(eq(billOrders.id, target.billOrderId));
      return refundReference;
    });
    return { method: "wallet" as const, status: "completed" as const, reference: result };
  }

  const idempotencyKey = `paystack-refund:${payment.providerReference}`;
  const reference = `REFUND-${payment.providerReference}`;
  const [existing] = await db.select().from(refunds).where(eq(refunds.idempotencyKey, idempotencyKey)).limit(1);
  if (existing?.status === "completed") return { method: "paystack" as const, status: "completed" as const, alreadyHandled: true, reference: existing.reference };
  if (!existing) {
    await db.insert(refunds).values({ userId: payment.userId, paymentId: payment.id, orderId: target.orderId ?? null, billOrderId: target.billOrderId ?? null, method: "paystack", status: "pending", amountKobo: payment.amountKobo, reference, idempotencyKey, failureReason: reason.slice(0, 1000), auditNote: "Permanent provider failure; awaiting Paystack refund authorization or execution." });
  }

  if (refundMode() !== "live") {
    return { method: "paystack" as const, status: "pending" as const, reference, reason: "Paystack refund is safely queued; PAYSTACK_REFUND_MODE is not live." };
  }

  await db.update(refunds).set({ status: "processing", failureReason: reason.slice(0, 1000) }).where(eq(refunds.idempotencyKey, idempotencyKey));
  try {
    const providerRefund = await refundPaystackTransaction(payment.providerReference, payment.amountKobo);
    await db.transaction(async tx => {
      await tx.update(refunds).set({ status: "completed", providerReference: providerRefund.reference, failureReason: null, auditNote: "Paystack refund confirmed." }).where(eq(refunds.idempotencyKey, idempotencyKey));
      await tx.update(payments).set({ status: "reversed" }).where(and(eq(payments.id, payment.id), eq(payments.status, "verified")));
      if (target.orderId) await tx.update(orders).set({ status: "refunded", paymentStatus: "reversed", fulfillmentStatus: "failed" }).where(eq(orders.id, target.orderId));
      if (target.billOrderId) await tx.update(billOrders).set({ paymentStatus: "reversed", fulfillmentStatus: "failed", failureReason: "Provider failed; Paystack refund confirmed." }).where(eq(billOrders.id, target.billOrderId));
    });
    return { method: "paystack" as const, status: "completed" as const, reference, providerRefund };
  } catch (error) {
    await db.update(refunds).set({ status: "pending", failureReason: error instanceof Error ? error.message.slice(0, 1000) : "Paystack refund attempt failed.", auditNote: "Refund remains pending for reconciliation; no Wallet credit was issued." }).where(eq(refunds.idempotencyKey, idempotencyKey));
    return { method: "paystack" as const, status: "pending" as const, reference, reason: "Paystack refund attempt failed and remains pending for reconciliation." };
  }
}
