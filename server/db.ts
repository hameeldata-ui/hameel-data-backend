import { insertedId, affectedRows } from "./postgresCompat";
import { and, asc, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import {
  adminUsers,
  dataPlans,
  planPriceAuditLogs,
  serviceChargeAuditLogs,
  serviceCharges,
  billOrders,
  fulfillmentProviderEvents,
  fulfillmentRecords,
  InsertUser,
  monnifyWebhookEvents,
  monnifyReservedAccounts,
  orders,
  payments,
  profiles,
  refundReviewLogs,
  users,
  walletBalanceBuckets,
  walletBucketTransactions,
  walletTransactions,
  wallets,
} from "../drizzle/schema";
import { createReference, normalizeNigerianPhone } from "./domain";
import { initializePaystackTransaction, verifyPaystackTransaction } from "./paystack";
import { initializeMonnifyTransaction, verifyMonnifyTransaction } from "./monnify";
import { canApplyWalletCredit, canCreateFulfillmentRecord, canMarkOrderPaid, canRestartPaystackOrder, canStartWalletPurchaseWithPendingPaystack, canVerifyInitializedPayment, isExactPaystackPayment, walletRefundIdempotencyKey, walletRefundReference } from "./safeguards";
import { calculateWalletReconciliation } from "./reconciliation";
import { filterFulfillmentEvidenceRows, type FulfillmentEvidenceRow } from "./fulfillmentEvidence";
import { mapTransactionExportRows, type TransactionExportFilters, type TransactionExportRow } from "./transactionExport";
import { ENV } from "./_core/env";
import { type ServiceChargeType } from "./serviceCharges";
import { calculatePaystackTotalKobo, calculateWalletTotalKobo } from "../shared/paymentFees";

let _db: ReturnType<typeof drizzle> | null = null;
let _sqlClient: ReturnType<typeof postgres> | null = null;

export class BusinessRuleError extends Error {}

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _sqlClient = postgres(process.env.DATABASE_URL, { max: 10, idle_timeout: 20, connect_timeout: 10, prepare: false });
      _db = drizzle(_sqlClient);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

function ensureDatabase<T>(db: T | null): T {
  if (!db) throw new BusinessRuleError("The database is not available.");
  return db;
}

async function ensureHameelDataWalletBucket(tx: any, userId: number) {
  const [existing] = await tx.select().from(walletBalanceBuckets).where(and(eq(walletBalanceBuckets.userId, userId), eq(walletBalanceBuckets.source, "user_transfer"))).limit(1);
  if (existing) return existing;
  await tx.insert(walletBalanceBuckets).values({ userId, source: "user_transfer", balanceKobo: 0, status: "active" });
  const [created] = await tx.select().from(walletBalanceBuckets).where(and(eq(walletBalanceBuckets.userId, userId), eq(walletBalanceBuckets.source, "user_transfer"))).limit(1);
  if (!created) throw new BusinessRuleError("The HAMEEL DATA admin wallet could not be initialized.");
  return created;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;

  const values: InsertUser = { openId: user.openId, lastSignedIn: new Date() };
  const updateSet: Record<string, unknown> = { lastSignedIn: new Date() };
  for (const field of ["name", "email", "loginMethod"] as const) {
    if (user[field] !== undefined) {
      values[field] = user[field] ?? null;
      updateSet[field] = user[field] ?? null;
    }
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }

  await db.insert(users).values(values).onConflictDoUpdate({ target: users.openId, set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}

export async function ensureCustomerAccount(user: {
  id: number;
  name?: string | null;
  email?: string | null;
}) {
  const db = ensureDatabase(await getDb());
  await db.transaction(async tx => {
    await tx
      .insert(profiles)
      .values({ userId: user.id, fullName: user.name ?? null, email: user.email ?? null })
      .onConflictDoUpdate({ target: profiles.userId, set: { userId: profiles.userId } });
    await tx
      .insert(wallets)
      .values({ userId: user.id })
      .onConflictDoUpdate({ target: wallets.userId, set: { userId: wallets.userId } });
  });
  return getCustomerAccount(user.id);
}

export async function getCustomerAccount(userId: number) {
  const db = ensureDatabase(await getDb());
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  const [wallet] = await db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1);
  return { profile, wallet };
}

export async function getMonnifyReservedAccount(userId: number) {
  const db = ensureDatabase(await getDb());
  const [account] = await db.select().from(monnifyReservedAccounts).where(eq(monnifyReservedAccounts.userId, userId)).limit(1);
  return account;
}

export async function createMonnifyReservedAccount(input: {
  userId: number;
  customerEmail: string;
  customerName: string;
  bvn?: string;
  nin?: string;
}) {
  const existing = await getMonnifyReservedAccount(input.userId);
  if (existing?.status === "active" || existing?.status === "pending") return existing;
  const accountReference = `HAMEEL-${input.userId}-${Date.now()}`;
  const db = ensureDatabase(await getDb());
  await db.insert(monnifyReservedAccounts).values({
    userId: input.userId,
    accountReference,
    customerEmail: input.customerEmail,
    customerName: input.customerName,
    status: "pending",
  });
  try {
    const { reserveMonnifyCustomerAccount } = await import("./monnify");
    const reserved = await reserveMonnifyCustomerAccount({ accountReference, accountName: input.customerName, ...input });
    await db.update(monnifyReservedAccounts).set({
      reservationReference: reserved.reservationReference,
      bankName: reserved.bankName,
      bankCode: reserved.bankCode,
      accountName: reserved.accountName,
      accountNumber: reserved.accountNumber,
      status: "active",
      failureReason: null,
      updatedAt: new Date(),
    }).where(and(eq(monnifyReservedAccounts.userId, input.userId), eq(monnifyReservedAccounts.accountReference, accountReference)));
  } catch (error) {
    await db.update(monnifyReservedAccounts).set({ status: "failed", failureReason: error instanceof Error ? error.message : "Monnify account creation failed.", updatedAt: new Date() }).where(and(eq(monnifyReservedAccounts.userId, input.userId), eq(monnifyReservedAccounts.accountReference, accountReference)));
    throw error;
  }
  return getMonnifyReservedAccount(input.userId);
}

export async function updateCustomerProfile(
  userId: number,
  input: { fullName: string; email: string; phoneNumber: string },
) {
  const phoneNumber = normalizeNigerianPhone(input.phoneNumber);
  if (!phoneNumber) throw new BusinessRuleError("Enter a valid Nigerian mobile number.");
  const db = ensureDatabase(await getDb());
  await db
    .update(profiles)
    .set({ fullName: input.fullName.trim(), email: input.email.trim().toLowerCase(), phoneNumber })
    .where(eq(profiles.userId, userId));
  return getCustomerAccount(userId);
}

/** Only expose plans with verified, currently usable provider evidence. */
export function isCustomerPurchasableDataPlan(plan: typeof dataPlans.$inferSelect) {
  const providerKey = `${plan.network}:${plan.providerBundleId ?? ""}`;
  const knownUnavailableBundles = new Set(["Glo:42"]);
  return plan.isActive
    && plan.country === "NG"
    && plan.provider === "cheapdatahub"
    && plan.providerCostVerified
    && Boolean(plan.providerBundleId && /^\d+$/.test(plan.providerBundleId))
    && plan.providerCostKobo > 0
    && plan.sellingPriceKobo >= plan.providerCostKobo
    && !knownUnavailableBundles.has(providerKey);
}

export async function listActivePlans(network?: "MTN" | "Airtel" | "Glo" | "9mobile") {
  const db = ensureDatabase(await getDb());
  const conditions = [eq(dataPlans.isActive, true), eq(dataPlans.country, "NG"), ...(network ? [eq(dataPlans.network, network)] : [])];
  const plans = await db.select().from(dataPlans).where(and(...conditions)).orderBy(asc(dataPlans.network), asc(dataPlans.sortOrder));
  return plans.filter(isCustomerPurchasableDataPlan);
}

export async function getActiveNigeriaDataPlan(dataPlanId: number) {
  const db = ensureDatabase(await getDb());
  const [plan] = await db
    .select()
    .from(dataPlans)
    .where(and(eq(dataPlans.id, dataPlanId), eq(dataPlans.isActive, true), eq(dataPlans.country, "NG")))
    .limit(1);
  return plan && isCustomerPurchasableDataPlan(plan) ? plan : undefined;
}

export async function listCustomerTransactions(userId: number) {
  const db = ensureDatabase(await getDb());
  return db
    .select()
    .from(walletTransactions)
    .where(eq(walletTransactions.userId, userId))
    .orderBy(desc(walletTransactions.createdAt))
    .limit(8);
}

export async function listFullCustomerTransactions(userId: number) {
  const db = ensureDatabase(await getDb());
  return db
    .select()
    .from(walletTransactions)
    .where(eq(walletTransactions.userId, userId))
    .orderBy(desc(walletTransactions.createdAt));
}

export async function listCustomerPaymentRecords(userId: number) {
  const db = ensureDatabase(await getDb());
  return db
    .select({
      id: payments.id,
      orderId: payments.orderId,
      billOrderId: payments.billOrderId,
      purpose: payments.purpose,
      provider: payments.provider,
      providerReference: payments.providerReference,
      amountKobo: payments.amountKobo,
      currency: payments.currency,
      status: payments.status,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(eq(payments.userId, userId))
    .orderBy(desc(payments.createdAt));
}

export async function listTransactionExportRows(filters?: TransactionExportFilters, userId?: number): Promise<TransactionExportRow[]> {
  const db = ensureDatabase(await getDb());
  const conditions = [
    ...(userId === undefined ? [] : [eq(walletTransactions.userId, userId)]),
    ...(filters?.status ? [eq(walletTransactions.status, filters.status)] : []),
    ...(filters?.type ? [eq(walletTransactions.type, filters.type)] : []),
    ...(filters?.references ? [inArray(walletTransactions.reference, filters.references)] : []),
    ...(filters?.startDate ? [gte(walletTransactions.createdAt, new Date(`${filters.startDate}T00:00:00.000Z`))] : []),
    ...(filters?.endDate ? [lte(walletTransactions.createdAt, new Date(`${filters.endDate}T23:59:59.999Z`))] : []),
  ];
  const [transactions, relatedOrders] = await Promise.all([
    db.select().from(walletTransactions).where(conditions.length ? and(...conditions) : undefined).orderBy(desc(walletTransactions.createdAt)),
    db.select({ reference: orders.reference, walletTransactionId: orders.walletTransactionId }).from(orders).where(userId === undefined ? undefined : eq(orders.userId, userId)),
  ]);
  return mapTransactionExportRows(transactions, relatedOrders);
}

export async function listCustomerOrders(userId: number) {
  const db = ensureDatabase(await getDb());
  return db.select().from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt)).limit(12);
}

export async function listFullCustomerOrders(userId: number) {
  const db = ensureDatabase(await getDb());
  return db.select().from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt));
}

export async function getCustomerOrder(userId: number, orderReference: string) {
  const db = ensureDatabase(await getDb());
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, userId), eq(orders.reference, orderReference)))
    .limit(1);
  if (!order) return undefined;
  const [fulfillment] = await db
    .select()
    .from(fulfillmentRecords)
    .where(eq(fulfillmentRecords.orderId, order.id))
    .limit(1);
  return { order, fulfillment };
}

export async function createWalletDataOrder(input: {
  userId: number;
  dataPlanId: number;
  recipientPhoneNumber: string;
  idempotencyKey: string;
}) {
  const recipientPhoneNumber = normalizeNigerianPhone(input.recipientPhoneNumber);
  if (!recipientPhoneNumber) throw new BusinessRuleError("Enter a valid Nigerian recipient number.");
  if (input.idempotencyKey.length < 12) throw new BusinessRuleError("The purchase request could not be secured. Please try again.");

  const db = ensureDatabase(await getDb());
  const existing = await db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, input.userId), eq(orders.idempotencyKey, input.idempotencyKey)))
    .limit(1);
  if (existing[0]) return { order: existing[0], created: false };

  try {
    let createdOrderId = 0;
    await db.transaction(async tx => {
      const [plan] = await tx
        .select()
        .from(dataPlans)
        .where(and(eq(dataPlans.id, input.dataPlanId), eq(dataPlans.isActive, true), eq(dataPlans.country, "NG")))
        .limit(1);
      if (!plan) throw new BusinessRuleError("That data plan is no longer available.");

      const [pendingPaystackOrder] = await tx
        .select()
        .from(orders)
        .where(and(
          eq(orders.userId, input.userId),
          eq(orders.dataPlanId, input.dataPlanId),
          eq(orders.recipientPhoneNumber, recipientPhoneNumber),
          eq(orders.paymentMethod, "paystack"),
          eq(orders.paymentStatus, "pending"),
          eq(orders.status, "pending_payment"),
        ))
        .limit(1);
      if (!canStartWalletPurchaseWithPendingPaystack(Boolean(pendingPaystackOrder))) {
        throw new BusinessRuleError("A Paystack payment is already pending for this plan and recipient. Complete it or wait for it to expire.");
      }

      const walletBaseKobo = plan.sellingPriceKobo;
      const walletTotalKobo = calculateWalletTotalKobo(walletBaseKobo);
      const transactionReference = createReference("WLT");
      let walletTransactionId: number | null = null;
      const activeBuckets = await tx.select().from(walletBalanceBuckets).where(and(eq(walletBalanceBuckets.userId, input.userId), eq(walletBalanceBuckets.status, "active")));
      if (activeBuckets.length > 0) {
        const monnifyWallet = activeBuckets.find(bucket => bucket.source === "monnify");
        const hameelWallet = activeBuckets.find(bucket => bucket.source === "user_transfer");
        const monnifyDebitKobo = Math.min(monnifyWallet?.balanceKobo ?? 0, walletTotalKobo);
        const hameelDebitKobo = walletTotalKobo - monnifyDebitKobo;
        if (hameelDebitKobo > (hameelWallet?.balanceKobo ?? 0)) throw new BusinessRuleError("Your combined wallet balance is not enough for this order. Add money first, then return here to pay with Wallet.");
        const debitSources = [{ bucket: monnifyWallet, source: "monnify" as const, amountKobo: monnifyDebitKobo }, { bucket: hameelWallet, source: "user_transfer" as const, amountKobo: hameelDebitKobo }].filter(item => item.bucket && item.amountKobo > 0) as Array<{ bucket: typeof walletBalanceBuckets.$inferSelect; source: "monnify" | "user_transfer"; amountKobo: number }>;
        if (!debitSources.length) throw new BusinessRuleError("Your combined wallet is unavailable.");
        for (const item of debitSources) {
          const debitResult = await tx.execute(sql`UPDATE ${walletBalanceBuckets} SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} - ${item.amountKobo} WHERE ${walletBalanceBuckets.id} = ${item.bucket.id} AND ${walletBalanceBuckets.status} = 'active' AND ${walletBalanceBuckets.balanceKobo} >= ${item.amountKobo}`) as unknown as [{ affectedRows?: number }];
          if (Number(affectedRows(debitResult) ?? 0) !== 1) throw new BusinessRuleError("Your combined wallet balance changed. Please try this order again.");
          const [updatedBucket] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, item.bucket.id)).limit(1);
          if (!updatedBucket) throw new BusinessRuleError("Wallet balance could not be refreshed.");
          await tx.insert(walletBucketTransactions).values({ bucketId: item.bucket.id, userId: input.userId, source: item.source, type: "purchase", direction: "debit", status: "completed", amountKobo: item.amountKobo, balanceAfterKobo: updatedBucket.balanceKobo, reference: item.source === "monnify" ? createReference("MNF") : transactionReference, idempotencyKey: `wallet:data:${input.idempotencyKey}:${item.source}`, narration: `${plan.network} ${plan.dataSize} data purchase from ${item.source === "monnify" ? "Monnify Wallet" : "HAMEEL DATA Wallet"}` });
        }
      } else {
        const [wallet] = await tx.select().from(wallets).where(eq(wallets.userId, input.userId)).limit(1);
        if (!wallet || wallet.status !== "active") throw new BusinessRuleError("Your wallet is unavailable. Please contact support.");
        const debitResult = await tx.execute(sql`UPDATE ${wallets} SET ${wallets.balanceKobo} = ${wallets.balanceKobo} - ${walletTotalKobo} WHERE ${wallets.id} = ${wallet.id} AND ${wallets.status} = 'active' AND ${wallets.balanceKobo} >= ${walletTotalKobo}`) as unknown as [{ affectedRows?: number }];
        if (Number(affectedRows(debitResult) ?? 0) !== 1) throw new BusinessRuleError("Insufficient wallet balance.");
        const [updatedWallet] = await tx.select().from(wallets).where(eq(wallets.id, wallet.id)).limit(1);
        if (!updatedWallet) throw new BusinessRuleError("Your wallet could not be refreshed.");
        const transactionResult = await tx.insert(walletTransactions).values({ walletId: wallet.id, userId: input.userId, type: "purchase", direction: "debit", status: "completed", amountKobo: walletTotalKobo, balanceAfterKobo: updatedWallet.balanceKobo, reference: transactionReference, idempotencyKey: `wallet:${input.idempotencyKey}`, narration: `${plan.network} ${plan.dataSize} data purchase` }).returning({ id: walletTransactions.id });
        walletTransactionId = Number(insertedId(transactionResult));
      }
      const [admin] = await tx.select({ id: users.id }).from(users).where(and(eq(users.openId, ENV.ownerOpenId), eq(users.role, "admin"))).limit(1);
      if (!admin) throw new BusinessRuleError("The HAMEEL DATA admin wallet is not configured.");
      const adminBucket = await ensureHameelDataWalletBucket(tx, admin.id);
      if (adminBucket.status !== "active") throw new BusinessRuleError("The HAMEEL DATA admin wallet is unavailable.");
      const merchantKey = `merchant:data:${input.idempotencyKey}`;
      const [existingMerchantCredit] = await tx.select({ id: walletBucketTransactions.id }).from(walletBucketTransactions).where(eq(walletBucketTransactions.idempotencyKey, merchantKey)).limit(1);
      if (!existingMerchantCredit) {
        await tx.execute(sql`UPDATE ${walletBalanceBuckets} SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} + ${walletTotalKobo} WHERE ${walletBalanceBuckets.id} = ${adminBucket.id} AND ${walletBalanceBuckets.status} = 'active'`);
        const [adminAfter] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, adminBucket.id)).limit(1);
        if (!adminAfter) throw new BusinessRuleError("The HAMEEL DATA admin wallet could not be refreshed.");
        await tx.insert(walletBucketTransactions).values({ bucketId: adminBucket.id, userId: admin.id, source: "user_transfer", type: "funding", direction: "credit", status: "completed", amountKobo: walletTotalKobo, balanceAfterKobo: adminAfter.balanceKobo, reference: createReference("MER"), idempotencyKey: merchantKey, narration: `${plan.network} ${plan.dataSize} sale received from customer`, relatedUserId: input.userId });
      }
      const orderReference = createReference("DVH");
      const orderResult = await tx.insert(orders).values({
        userId: input.userId,
        dataPlanId: plan.id,
        walletTransactionId: walletTransactionId ?? undefined,
        reference: orderReference,
        idempotencyKey: input.idempotencyKey,
        network: plan.network,
        planName: plan.name,
        dataSize: plan.dataSize,
        validity: plan.validity,
        providerBundleId: plan.providerBundleId,
        recipientPhoneNumber,
        provider: plan.country === "NG" ? "cheapdatahub" : plan.provider,
        sellingPriceKobo: plan.sellingPriceKobo,
        providerCostKobo: plan.providerCostKobo,
        providerCostVerified: plan.providerCostVerified,
        profitKobo: plan.sellingPriceKobo - plan.providerCostKobo,
        paymentMethod: "wallet",
        paymentStatus: "paid",
        fulfillmentStatus: "pending",
        status: "paid",
        paidAt: new Date(),
      }).returning({ id: orders.id });
      createdOrderId = Number(insertedId(orderResult));
      await tx.insert(payments).values({
        userId: input.userId,
        orderId: createdOrderId,
        walletTransactionId: walletTransactionId ?? undefined,
        purpose: "data_order",
        provider: "wallet",
        providerReference: transactionReference,
        idempotencyKey: `payment:${input.idempotencyKey}`,
        amountKobo: walletTotalKobo,
        status: "verified",
        verifiedAt: new Date(),
      });
    });

    const [order] = await db.select().from(orders).where(eq(orders.id, createdOrderId)).limit(1);
    if (!order) throw new BusinessRuleError("The order could not be located after payment.");
    return { order, created: true };
  } catch (error) {
    const duplicate = await db
      .select()
      .from(orders)
      .where(and(eq(orders.userId, input.userId), eq(orders.idempotencyKey, input.idempotencyKey)))
      .limit(1);
    if (duplicate[0]) return { order: duplicate[0], created: false };
    throw error;
  }
}

export async function claimFulfillment(orderId: number, mode: "mock" | "live", requestPayload?: Record<string, unknown>) {
  const db = ensureDatabase(await getDb());
  let claimed: { order: typeof orders.$inferSelect; fulfillmentId: number } | undefined;
  await db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) throw new BusinessRuleError("Order not found.");
    const [existing] = await tx.select().from(fulfillmentRecords).where(eq(fulfillmentRecords.orderId, order.id)).limit(1);
    if (!canCreateFulfillmentRecord(order.paymentStatus, Boolean(existing))) {
      if (existing) return;
      throw new BusinessRuleError("Payment verification is required before fulfillment.");
    }
    const recordResult = await tx.insert(fulfillmentRecords).values({
      orderId: order.id,
      mode,
      provider: mode === "mock" ? "mock-cheapdatahub" : "cheapdatahub",
      idempotencyKey: `fulfillment:${order.reference}`,
      status: "processing",
      requestPayload: JSON.stringify(requestPayload ?? { plan: order.providerBundleId, network: order.network, mobileNumber: order.recipientPhoneNumber }),
    }).returning({ id: fulfillmentRecords.id });
    const fulfillmentId = Number(insertedId(recordResult));
    await tx.update(orders).set({ status: "processing", fulfillmentStatus: "processing" }).where(eq(orders.id, order.id));
    claimed = { order, fulfillmentId };
  });
  return claimed;
}

export async function completeFulfillment(input: {
  orderId: number;
  fulfillmentId: number;
  providerReference: string | null;
  actualProviderReference: string | null;
  providerStatus: string | null;
  providerHttpStatus: number | null;
  responsePayload: string;
  deliveryStatus: "accepted" | "confirmed" | "failed" | "unknown";
}) {
  const db = ensureDatabase(await getDb());
  await db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
    if (!order) throw new BusinessRuleError("Order not found.");

    const fulfillmentUpdate = await tx
      .update(fulfillmentRecords)
      .set({
        providerReference: input.providerReference,
        actualProviderReference: input.actualProviderReference,
        providerStatus: input.providerStatus,
        providerHttpStatus: input.providerHttpStatus,
        deliveryStatus: input.deliveryStatus,
        responsePayload: input.responsePayload,
        status: input.deliveryStatus === "confirmed" ? "succeeded" : input.deliveryStatus === "accepted" ? "accepted" : input.deliveryStatus === "unknown" ? "unknown" : "failed",
        fulfilledAt: input.deliveryStatus === "confirmed" ? new Date() : null,
      })
      .where(and(eq(fulfillmentRecords.id, input.fulfillmentId), inArray(fulfillmentRecords.status, ["processing", "accepted"])));
    const fulfillmentChanged = Number(affectedRows(fulfillmentUpdate) ?? 0) === 1;
    if (!fulfillmentChanged) return;

    if (input.deliveryStatus === "confirmed") {
      await tx
        .update(orders)
        .set({ status: "fulfilled", fulfillmentStatus: "fulfilled", fulfilledAt: new Date() })
        .where(and(eq(orders.id, input.orderId), eq(orders.paymentStatus, "paid")));
      return;
    }

    if (input.deliveryStatus === "accepted") {
      await tx
        .update(orders)
        .set({ status: "accepted", fulfillmentStatus: "accepted", fulfilledAt: null })
        .where(and(eq(orders.id, input.orderId), eq(orders.paymentStatus, "paid")));
      return;
    }

    if (input.deliveryStatus === "unknown") {
      await tx
        .update(orders)
        .set({ status: "processing", fulfillmentStatus: "processing", fulfilledAt: null })
        .where(and(eq(orders.id, input.orderId), eq(orders.paymentStatus, "paid")));
      return;
    }

    let restoreWalletTransactionId: number | null = null;
    if (order.paymentMethod === "wallet" && order.walletTransactionId !== null && order.paymentStatus === "paid") {
      const [debit] = await tx
        .select()
        .from(walletTransactions)
        .where(and(eq(walletTransactions.id, order.walletTransactionId), eq(walletTransactions.direction, "debit"), eq(walletTransactions.status, "completed")))
        .limit(1);
      if (debit) {
        const refundKey = walletRefundIdempotencyKey(order.reference);
        const [existingRefund] = await tx
          .select()
          .from(walletTransactions)
          .where(eq(walletTransactions.idempotencyKey, refundKey))
          .limit(1);
        if (existingRefund) {
          restoreWalletTransactionId = existingRefund.id;
        } else {
          const [wallet] = await tx.select().from(wallets).where(eq(wallets.id, debit.walletId)).limit(1);
          if (!wallet || wallet.status !== "active") throw new BusinessRuleError("The customer wallet is unavailable for refund.");
          await tx.execute(sql`UPDATE ${wallets} SET ${wallets.balanceKobo} = ${wallets.balanceKobo} + ${debit.amountKobo} WHERE ${wallets.id} = ${wallet.id}`);
          const [updatedWallet] = await tx.select().from(wallets).where(eq(wallets.id, wallet.id)).limit(1);
          if (!updatedWallet) throw new BusinessRuleError("The customer wallet could not be refreshed for refund.");
          const refundResult = await tx.insert(walletTransactions).values({
            walletId: wallet.id,
            userId: order.userId,
            type: "refund",
            direction: "credit",
            status: "completed",
            amountKobo: debit.amountKobo,
            balanceAfterKobo: updatedWallet.balanceKobo,
            reference: walletRefundReference(order.reference),
            idempotencyKey: refundKey,
            narration: `Refund for failed data order ${order.reference}`,
          }).returning({ id: walletTransactions.id });
          restoreWalletTransactionId = Number(insertedId(refundResult));
        }
        await tx.update(payments).set({ status: "reversed" }).where(and(eq(payments.orderId, order.id), eq(payments.provider, "wallet"), eq(payments.purpose, "data_order"), eq(payments.status, "verified")));
      }
    }

    const walletRefunded = order.paymentMethod === "wallet" && restoreWalletTransactionId !== null;
    await tx
      .update(orders)
      .set({ status: walletRefunded ? "refunded" : "failed", paymentStatus: walletRefunded ? "reversed" : order.paymentStatus, fulfillmentStatus: "failed" })
      .where(and(eq(orders.id, input.orderId), eq(orders.paymentStatus, "paid")));
  });
}

export async function recoverFailedWalletOrderRefund(orderReference: string) {
  const db = ensureDatabase(await getDb());
  return db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.reference, orderReference)).limit(1);
    if (!order) throw new BusinessRuleError("Order not found.");
    if (order.paymentMethod !== "wallet" || order.paymentStatus !== "paid" || order.status !== "failed" || order.fulfillmentStatus !== "failed" || order.walletTransactionId === null) {
      throw new BusinessRuleError("Order is not eligible for legacy Wallet refund recovery.");
    }

    const refundKey = walletRefundIdempotencyKey(order.reference);
    const [existingRefund] = await tx.select().from(walletTransactions).where(eq(walletTransactions.idempotencyKey, refundKey)).limit(1);
    if (existingRefund) return { order, refund: existingRefund, alreadyApplied: true };

    const [debit] = await tx
      .select()
      .from(walletTransactions)
      .where(and(eq(walletTransactions.id, order.walletTransactionId), eq(walletTransactions.direction, "debit"), eq(walletTransactions.status, "completed")))
      .limit(1);
    if (!debit) throw new BusinessRuleError("The completed Wallet debit for this order was not found.");

    const [wallet] = await tx.select().from(wallets).where(and(eq(wallets.id, debit.walletId), eq(wallets.status, "active"))).limit(1);
    if (!wallet) throw new BusinessRuleError("The customer wallet is unavailable for refund recovery.");

    await tx.execute(sql`UPDATE ${wallets} SET ${wallets.balanceKobo} = ${wallets.balanceKobo} + ${debit.amountKobo} WHERE ${wallets.id} = ${wallet.id}`);
    const [updatedWallet] = await tx.select().from(wallets).where(eq(wallets.id, wallet.id)).limit(1);
    if (!updatedWallet) throw new BusinessRuleError("The customer wallet could not be refreshed for refund recovery.");

    const refundResult = await tx.insert(walletTransactions).values({
      walletId: wallet.id,
      userId: order.userId,
      type: "refund",
      direction: "credit",
      status: "completed",
      amountKobo: debit.amountKobo,
      balanceAfterKobo: updatedWallet.balanceKobo,
      reference: walletRefundReference(order.reference),
      idempotencyKey: refundKey,
      narration: `Refund for failed data order ${order.reference}`,
    }).returning({ id: walletTransactions.id });
    const refundId = Number(insertedId(refundResult));
    const [refund] = await tx.select().from(walletTransactions).where(eq(walletTransactions.id, refundId)).limit(1);
    if (!refund) throw new BusinessRuleError("The refund ledger entry could not be read after insertion.");

    await tx.update(payments).set({ status: "reversed" }).where(and(eq(payments.orderId, order.id), eq(payments.provider, "wallet"), eq(payments.purpose, "data_order"), eq(payments.status, "verified")));
    await tx.update(orders).set({ status: "refunded", paymentStatus: "reversed", fulfillmentStatus: "failed" }).where(and(eq(orders.id, order.id), eq(orders.status, "failed"), eq(orders.paymentStatus, "paid")));
    return { order, refund, alreadyApplied: false };
  });
}

export async function ensureAdminUser(userId: number) {
  const db = ensureDatabase(await getDb());
  await db
    .insert(adminUsers)
    .values({ userId, role: "owner", isActive: true })
    .onConflictDoUpdate({ target: adminUsers.userId, set: { isActive: true } });
}

export async function getAdminOverview() {
  const db = ensureDatabase(await getDb());
  const [metrics] = await db
    .select({
      totalSalesKobo: sql<number>`COALESCE(SUM(CASE WHEN ${orders.paymentStatus} = 'paid' THEN ${orders.sellingPriceKobo} ELSE 0 END), 0)`,
      verifiedProfitKobo: sql<number>`COALESCE(SUM(CASE WHEN ${orders.paymentStatus} = 'paid' AND ${orders.providerCostVerified} = true THEN ${orders.profitKobo} ELSE 0 END), 0)`,
      unverifiedCostOrderCount: sql<number>`COALESCE(SUM(CASE WHEN ${orders.paymentStatus} = 'paid' AND ${orders.providerCostVerified} = false THEN 1 ELSE 0 END), 0)`,
      paidOrders: sql<number>`COALESCE(SUM(CASE WHEN ${orders.paymentStatus} = 'paid' THEN 1 ELSE 0 END), 0)`,
      pendingOrders: sql<number>`COALESCE(SUM(CASE WHEN ${orders.status} IN ('pending_payment', 'paid', 'processing') THEN 1 ELSE 0 END), 0)`,
      failedOrders: sql<number>`COALESCE(SUM(CASE WHEN ${orders.status} = 'failed' THEN 1 ELSE 0 END), 0)`,
    })
    .from(orders);
  const planRows = await db
    .select()
    .from(dataPlans)
    .where(eq(dataPlans.country, "NG"))
    .orderBy(asc(dataPlans.network), asc(dataPlans.sortOrder));
  const latestOrders = await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(20);
  const latestFulfillments = latestOrders.length
    ? await db.select().from(fulfillmentRecords).where(inArray(fulfillmentRecords.orderId, latestOrders.map(order => order.id)))
    : [];
  const latestProviderEvents = latestOrders.length
    ? await db.select().from(fulfillmentProviderEvents).where(inArray(fulfillmentProviderEvents.orderReference, latestOrders.map(order => order.reference)))
    : [];
  const pendingRefundReviewsCount = await getPendingRefundReviewsCount();
  const latestTransactions = await db.select().from(walletTransactions).orderBy(desc(walletTransactions.createdAt)).limit(20);
  const customerRows = await db.select().from(users).orderBy(desc(users.createdAt)).limit(100);
  const profileRows = await db.select().from(profiles);
  const profilesByUser = new Map(profileRows.map(profile => [profile.userId, profile]));
  return {
    metrics: {
      totalSalesKobo: Number(metrics?.totalSalesKobo ?? 0),
      verifiedProfitKobo: Number(metrics?.verifiedProfitKobo ?? 0),
      unverifiedCostOrderCount: Number(metrics?.unverifiedCostOrderCount ?? 0),
      paidOrders: Number(metrics?.paidOrders ?? 0),
      pendingOrders: Number(metrics?.pendingOrders ?? 0),
      failedOrders: Number(metrics?.failedOrders ?? 0),
      pendingRefundReviewsCount,
      providerMode: "disabled" as const,
    },
    plans: planRows,
    orders: latestOrders,
    fulfillments: latestFulfillments,
    providerEvents: latestProviderEvents,
    transactions: latestTransactions,
    customers: customerRows.map(customer => ({ user: customer, profile: profilesByUser.get(customer.id) })),
  };
}

export async function getCheapDataHubFulfillmentEvidence(dateRange?: { startDate?: string; endDate?: string }): Promise<FulfillmentEvidenceRow[]> {
  const db = ensureDatabase(await getDb());
  const [orderRows, airtimeRows, paymentRows, fulfillmentRows, eventRows] = await Promise.all([
    db.select({ id: orders.id, reference: orders.reference, paymentStatus: orders.paymentStatus, createdAt: orders.createdAt, idempotencyKey: orders.idempotencyKey }).from(orders).where(eq(orders.provider, "cheapdatahub")).orderBy(desc(orders.createdAt)),
    db.select({ id: billOrders.id, reference: billOrders.reference, paymentStatus: billOrders.paymentStatus, fulfillmentStatus: billOrders.fulfillmentStatus, providerReference: billOrders.providerReference, providerResponse: billOrders.providerResponse, createdAt: billOrders.createdAt, fulfilledAt: billOrders.fulfilledAt, idempotencyKey: billOrders.idempotencyKey }).from(billOrders).where(and(eq(billOrders.provider, "cheapdatahub"), eq(billOrders.service, "airtime"))).orderBy(desc(billOrders.createdAt)),
    db.select({ orderId: payments.orderId, billOrderId: payments.billOrderId, status: payments.status }).from(payments),
    db.select({ orderId: fulfillmentRecords.orderId, actualProviderReference: fulfillmentRecords.actualProviderReference, providerHttpStatus: fulfillmentRecords.providerHttpStatus, providerStatus: fulfillmentRecords.providerStatus, responsePayload: fulfillmentRecords.responsePayload, deliveryStatus: fulfillmentRecords.deliveryStatus, status: fulfillmentRecords.status, createdAt: fulfillmentRecords.createdAt, fulfilledAt: fulfillmentRecords.fulfilledAt, idempotencyKey: fulfillmentRecords.idempotencyKey }).from(fulfillmentRecords),
    db.select({ orderReference: fulfillmentProviderEvents.orderReference, createdAt: fulfillmentProviderEvents.createdAt, processedAt: fulfillmentProviderEvents.processedAt }).from(fulfillmentProviderEvents),
  ]);
  const paymentByOrderId = new Map(paymentRows.map(payment => [payment.orderId, payment]));
  const paymentByBillOrderId = new Map(paymentRows.map(payment => [payment.billOrderId, payment]));
  const fulfillmentByOrderId = new Map(fulfillmentRows.map(fulfillment => [fulfillment.orderId, fulfillment]));
  const eventByReference = new Map(eventRows.map(event => [event.orderReference, event]));
  const rows = orderRows.map(order => {
    const fulfillment = fulfillmentByOrderId.get(order.id);
    const payment = paymentByOrderId.get(order.id);
    const event = eventByReference.get(order.reference);
    return {
      orderReference: order.reference,
      providerReference: fulfillment?.actualProviderReference ?? null,
      providerHttpStatus: fulfillment?.providerHttpStatus ?? null,
      providerStatus: fulfillment?.providerStatus ?? null,
      providerResponse: fulfillment?.responsePayload ?? null,
      reconciliationOutcome: fulfillment?.deliveryStatus ?? "unknown",
      fulfillmentStatus: fulfillment?.status ?? "unknown",
      paymentStatus: payment?.status ?? order.paymentStatus,
      orderCreatedAt: order.createdAt,
      fulfillmentCreatedAt: fulfillment?.createdAt ?? null,
      fulfilledAt: fulfillment?.fulfilledAt ?? null,
      eventCreatedAt: event?.createdAt ?? null,
      eventProcessedAt: event?.processedAt ?? null,
      idempotencyKey: fulfillment?.idempotencyKey ?? order.idempotencyKey,
    };
  });
  const airtimeEvidence = airtimeRows.map(order => {
    let response: Record<string, unknown> = {};
    try { response = order.providerResponse ? JSON.parse(order.providerResponse) as Record<string, unknown> : {}; } catch { response = {}; }
    const payment = paymentByBillOrderId.get(order.id);
    const outcome = order.fulfillmentStatus === "fulfilled" ? "confirmed" : order.fulfillmentStatus === "failed" ? "failed" : "unknown";
    return {
      orderReference: order.reference,
      providerReference: order.providerReference,
      providerHttpStatus: typeof response.httpStatus === "number" ? response.httpStatus : null,
      providerStatus: typeof response.status === "string" ? response.status : null,
      providerResponse: order.providerResponse,
      reconciliationOutcome: outcome,
      fulfillmentStatus: order.fulfillmentStatus,
      paymentStatus: payment?.status ?? order.paymentStatus,
      orderCreatedAt: order.createdAt,
      fulfillmentCreatedAt: order.providerResponse ? order.createdAt : null,
      fulfilledAt: order.fulfilledAt,
      eventCreatedAt: null,
      eventProcessedAt: null,
      idempotencyKey: order.idempotencyKey,
    } satisfies FulfillmentEvidenceRow;
  });
  return filterFulfillmentEvidenceRows([...rows, ...airtimeEvidence], dateRange);
}

export type CheapDataHubPendingOrderInspection = {
  orderReference: string;
  network: (typeof orders.$inferSelect)["network"];
  providerBundleId: string | null;
  recipientPhoneMasked: string;
  amountKobo: number;
  paymentStatus: string;
  orderStatus: string;
  fulfillmentStatus: string;
  fulfillmentRecordStatus: string | null;
  deliveryStatus: string | null;
  providerHttpStatus: number | null;
  providerStatus: string | null;
  providerReference: string | null;
  safeProviderResponse: string | null;
  updatedAt: Date;
};

function maskInspectionPhone(phone: string): string {
  if (phone.length <= 5) return "***";
  return `${phone.slice(0, 4)}******${phone.slice(-2)}`;
}

function isPendingOrUnknownCheapDataHubOrder(order: { fulfillmentStatus: string; status: string }, fulfillment: { status: string; deliveryStatus: string } | undefined): boolean {
  return ["pending", "processing", "accepted"].includes(order.fulfillmentStatus)
    || ["processing", "unknown", "accepted"].includes(fulfillment?.status ?? "")
    || fulfillment?.deliveryStatus === "unknown";
}

export async function listCheapDataHubPendingOrders(input?: { limit?: number; orderReference?: string }): Promise<CheapDataHubPendingOrderInspection[]> {
  const db = ensureDatabase(await getDb());
  const limit = Math.min(Math.max(input?.limit ?? 50, 1), 100);
  const orderReference = input?.orderReference?.trim();
  const orderRows = orderReference
    ? await db.select({ id: orders.id, reference: orders.reference, network: orders.network, providerBundleId: orders.providerBundleId, recipientPhoneNumber: orders.recipientPhoneNumber, sellingPriceKobo: orders.sellingPriceKobo, paymentStatus: orders.paymentStatus, status: orders.status, fulfillmentStatus: orders.fulfillmentStatus, createdAt: orders.createdAt, updatedAt: orders.updatedAt }).from(orders).where(and(eq(orders.provider, "cheapdatahub"), eq(orders.reference, orderReference))).orderBy(desc(orders.updatedAt)).limit(1)
    : await db.select({ id: orders.id, reference: orders.reference, network: orders.network, providerBundleId: orders.providerBundleId, recipientPhoneNumber: orders.recipientPhoneNumber, sellingPriceKobo: orders.sellingPriceKobo, paymentStatus: orders.paymentStatus, status: orders.status, fulfillmentStatus: orders.fulfillmentStatus, createdAt: orders.createdAt, updatedAt: orders.updatedAt }).from(orders).where(eq(orders.provider, "cheapdatahub")).orderBy(desc(orders.updatedAt)).limit(100);
  if (!orderRows.length) return [];
  const fulfillmentRows = await db.select({ orderId: fulfillmentRecords.orderId, status: fulfillmentRecords.status, deliveryStatus: fulfillmentRecords.deliveryStatus, actualProviderReference: fulfillmentRecords.actualProviderReference, providerReference: fulfillmentRecords.providerReference, providerStatus: fulfillmentRecords.providerStatus, providerHttpStatus: fulfillmentRecords.providerHttpStatus, responsePayload: fulfillmentRecords.responsePayload }).from(fulfillmentRecords).where(inArray(fulfillmentRecords.orderId, orderRows.map(order => order.id)));
  const fulfillmentByOrderId = new Map(fulfillmentRows.map(row => [row.orderId, row]));
  const pendingOrders: CheapDataHubPendingOrderInspection[] = [];
  for (const order of orderRows) {
    const fulfillment = fulfillmentByOrderId.get(order.id);
    if (!isPendingOrUnknownCheapDataHubOrder(order, fulfillment)) continue;
    pendingOrders.push({
        orderReference: order.reference,
        network: order.network,
        providerBundleId: order.providerBundleId,
        recipientPhoneMasked: maskInspectionPhone(order.recipientPhoneNumber),
        amountKobo: order.sellingPriceKobo,
        paymentStatus: order.paymentStatus,
        orderStatus: order.status,
        fulfillmentStatus: order.fulfillmentStatus,
        fulfillmentRecordStatus: fulfillment?.status ?? null,
        deliveryStatus: fulfillment?.deliveryStatus ?? null,
        providerHttpStatus: fulfillment?.providerHttpStatus ?? null,
        providerStatus: fulfillment?.providerStatus ?? null,
        providerReference: fulfillment?.actualProviderReference ?? fulfillment?.providerReference ?? null,
        safeProviderResponse: fulfillment?.responsePayload?.slice(0, 1000) ?? null,
        updatedAt: order.updatedAt,
      });
  }
  return pendingOrders.slice(0, limit);
}

export type RefundReviewOrderType = "data" | "bill";

type RefundReviewInput = {
  orderId?: number;
  billOrderId?: number;
  orderType: RefundReviewOrderType;
  orderReference: string;
  paymentMethod: "paystack";
  failureReason: string;
  providerReference?: string | null;
  amountKobo: number;
};

export async function createRefundReviewLogIfNotExists(input: RefundReviewInput) {
  if (input.paymentMethod !== "paystack") return null;
  const db = ensureDatabase(await getDb());
  const id = `review:${input.orderReference}`;
  const [existing] = await db.select().from(refundReviewLogs).where(eq(refundReviewLogs.id, id)).limit(1);
  if (existing) return existing;
  await db.insert(refundReviewLogs).values({
    id,
    orderId: input.orderId ?? null,
    billOrderId: input.billOrderId ?? null,
    orderType: input.orderType,
    orderReference: input.orderReference,
    paymentMethod: "paystack",
    failureReason: input.failureReason.slice(0, 10000),
    providerReference: input.providerReference ?? null,
    amountKobo: input.amountKobo,
    status: "pending_review",
    createdBySystem: true,
  }).onConflictDoNothing({ target: refundReviewLogs.id });
  await db.insert(fulfillmentProviderEvents).values({
    eventId: id,
    provider: "refund-review",
    orderReference: input.orderReference,
    providerReference: input.providerReference ?? null,
    providerStatus: "pending_review",
    outcome: "failed",
    payload: JSON.stringify({ action: "created", orderType: input.orderType, amountKobo: input.amountKobo }),
    processedAt: new Date(),
  }).onConflictDoNothing({ target: fulfillmentProviderEvents.eventId });
  const [created] = await db.select().from(refundReviewLogs).where(eq(refundReviewLogs.id, id)).limit(1);
  return created;
}

export async function listFailedOrdersForRefundReview(input: { page: number; limit: number; orderType?: RefundReviewOrderType }) {
  const db = ensureDatabase(await getDb());
  const page = Math.max(1, input.page);
  const limit = Math.min(Math.max(1, input.limit), 100);
  const dataRows = input.orderType === "bill" ? [] : await db
    .select({ order: orders, fulfillment: fulfillmentRecords, review: refundReviewLogs, customer: profiles })
    .from(orders)
    .innerJoin(fulfillmentRecords, eq(fulfillmentRecords.orderId, orders.id))
    .leftJoin(refundReviewLogs, eq(refundReviewLogs.orderReference, orders.reference))
    .leftJoin(profiles, eq(profiles.userId, orders.userId))
    .where(and(eq(orders.fulfillmentStatus, "failed"), eq(orders.paymentStatus, "paid"), eq(orders.paymentMethod, "paystack"), eq(orders.status, "failed")))
    .orderBy(desc(orders.updatedAt));
  const billRows = input.orderType === "data" ? [] : await db
    .select({ billOrder: billOrders, payment: payments, review: refundReviewLogs, customer: profiles })
    .from(billOrders)
    .innerJoin(payments, eq(payments.billOrderId, billOrders.id))
    .leftJoin(refundReviewLogs, eq(refundReviewLogs.orderReference, billOrders.reference))
    .leftJoin(profiles, eq(profiles.userId, billOrders.userId))
    .where(and(eq(billOrders.fulfillmentStatus, "failed"), eq(billOrders.paymentStatus, "paid"), eq(payments.provider, "paystack")))
    .orderBy(desc(billOrders.updatedAt));
  const rows = [
    ...dataRows.map(row => ({ orderType: "data" as const, order: row.order, fulfillment: row.fulfillment, review: row.review, customer: row.customer, amountKobo: row.order.sellingPriceKobo, providerReference: row.fulfillment.providerReference, failureReason: row.fulfillment.responsePayload ?? "Provider fulfillment failed." })),
    ...billRows.map(row => ({ orderType: "bill" as const, order: row.billOrder, fulfillment: null, review: row.review, customer: row.customer, amountKobo: row.billOrder.totalAmountKobo, providerReference: row.billOrder.providerReference, failureReason: row.billOrder.failureReason ?? "Provider bill fulfillment failed." })),
  ].sort((a, b) => new Date(b.order.updatedAt).getTime() - new Date(a.order.updatedAt).getTime());
  return { rows: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit };
}

export async function markRefundForManualReview(input: { orderReference: string; orderType: RefundReviewOrderType; reason: string }) {
  const db = ensureDatabase(await getDb());
  const [existing] = await db.select().from(refundReviewLogs).where(eq(refundReviewLogs.id, `review:${input.orderReference}`)).limit(1);
  if (existing) return existing;
  if (input.orderType === "data") {
    const [row] = await db.select({ order: orders, fulfillment: fulfillmentRecords }).from(orders).innerJoin(fulfillmentRecords, eq(fulfillmentRecords.orderId, orders.id)).where(and(eq(orders.reference, input.orderReference), eq(orders.fulfillmentStatus, "failed"), eq(orders.paymentStatus, "paid"), eq(orders.paymentMethod, "paystack"), eq(orders.status, "failed"))).limit(1);
    if (!row) throw new BusinessRuleError("This data order is not eligible for refund review.");
    return createRefundReviewLogIfNotExists({ orderId: row.order.id, orderType: "data", orderReference: row.order.reference, paymentMethod: "paystack", failureReason: input.reason, providerReference: row.fulfillment.providerReference, amountKobo: row.order.sellingPriceKobo });
  }
  const [row] = await db.select({ billOrder: billOrders, payment: payments }).from(billOrders).innerJoin(payments, eq(payments.billOrderId, billOrders.id)).where(and(eq(billOrders.reference, input.orderReference), eq(billOrders.fulfillmentStatus, "failed"), eq(billOrders.paymentStatus, "paid"), eq(payments.provider, "paystack"))).limit(1);
  if (!row) throw new BusinessRuleError("This bill order is not eligible for refund review.");
  return createRefundReviewLogIfNotExists({ billOrderId: row.billOrder.id, orderType: "bill", orderReference: row.billOrder.reference, paymentMethod: "paystack", failureReason: input.reason, providerReference: row.billOrder.providerReference, amountKobo: row.billOrder.totalAmountKobo });
}

export async function resolveRefundReview(input: { logId: string; decision: "approved_for_manual_refund" | "rejected" | "resolved_manually"; adminNotes: string }) {
  const db = ensureDatabase(await getDb());
  const [existing] = await db.select().from(refundReviewLogs).where(eq(refundReviewLogs.id, input.logId)).limit(1);
  if (!existing) throw new BusinessRuleError("Refund review log not found.");
  await db.update(refundReviewLogs).set({ status: input.decision, adminNotes: input.adminNotes }).where(eq(refundReviewLogs.id, input.logId));
  await db.insert(fulfillmentProviderEvents).values({
    eventId: `refund-review:update:${input.logId}:${input.decision}`,
    provider: "refund-review",
    orderReference: existing.orderReference,
    providerReference: existing.providerReference,
    providerStatus: input.decision,
    outcome: "unknown",
    payload: JSON.stringify({ action: "updated", decision: input.decision, adminNotes: input.adminNotes }),
    processedAt: new Date(),
  }).onConflictDoNothing({ target: fulfillmentProviderEvents.eventId });
  const [updated] = await db.select().from(refundReviewLogs).where(eq(refundReviewLogs.id, input.logId)).limit(1);
  return updated;
}

export async function getPendingRefundReviewsCount() {
  const db = ensureDatabase(await getDb());
  const [result] = await db.select({ count: sql<number>`COUNT(*)` }).from(refundReviewLogs).where(eq(refundReviewLogs.status, "pending_review"));
  return Number(result?.count ?? 0);
}

export async function getWalletReconciliation(dateRange?: { startDate?: string; endDate?: string }) {
  const db = ensureDatabase(await getDb());
  const [walletRows, orderRows, ledgerRows, paymentRows, fulfillmentRows] = await Promise.all([
    db.select({ id: wallets.id, balanceKobo: wallets.balanceKobo, status: wallets.status }).from(wallets),
    db.select({ id: orders.id, walletTransactionId: orders.walletTransactionId, idempotencyKey: orders.idempotencyKey, paymentMethod: orders.paymentMethod, paymentStatus: orders.paymentStatus, status: orders.status, fulfillmentStatus: orders.fulfillmentStatus, sellingPriceKobo: orders.sellingPriceKobo, createdAt: orders.createdAt }).from(orders),
    db.select({ id: walletTransactions.id, idempotencyKey: walletTransactions.idempotencyKey, direction: walletTransactions.direction, status: walletTransactions.status, amountKobo: walletTransactions.amountKobo, createdAt: walletTransactions.createdAt }).from(walletTransactions),
    db.select({ id: payments.id, orderId: payments.orderId, walletTransactionId: payments.walletTransactionId, purpose: payments.purpose, provider: payments.provider, status: payments.status, amountKobo: payments.amountKobo, createdAt: payments.createdAt }).from(payments),
    db.select({ id: fulfillmentRecords.id, orderId: fulfillmentRecords.orderId, mode: fulfillmentRecords.mode, status: fulfillmentRecords.status, deliveryStatus: fulfillmentRecords.deliveryStatus, providerHttpStatus: fulfillmentRecords.providerHttpStatus, actualProviderReference: fulfillmentRecords.actualProviderReference, createdAt: fulfillmentRecords.createdAt }).from(fulfillmentRecords),
  ]);

  return calculateWalletReconciliation({
    wallets: walletRows.map(wallet => ({ ...wallet, balanceKobo: Number(wallet.balanceKobo) })),
    orders: orderRows.map(order => ({ ...order, sellingPriceKobo: Number(order.sellingPriceKobo) })),
    ledger: ledgerRows.map(entry => ({ ...entry, amountKobo: Number(entry.amountKobo) })),
    payments: paymentRows.map(payment => ({ ...payment, amountKobo: Number(payment.amountKobo) })),
    fulfillments: fulfillmentRows,
    dateRange,
  });
}

export async function setPlanAvailability(planId: number, isActive: boolean) {
  const db = ensureDatabase(await getDb());
  await db.update(dataPlans).set({ isActive }).where(eq(dataPlans.id, planId));
  const [plan] = await db.select().from(dataPlans).where(eq(dataPlans.id, planId)).limit(1);
  return plan;
}

export async function createDataPlan(input: {
  network: "MTN" | "Airtel" | "Glo" | "9mobile";
  name: string;
  dataSize: string;
  validity: string;
  providerBundleId?: string;
  sellingPriceNaira: number;
  providerCostNaira: number;
  isActive: boolean;
}) {
  if (!input.name.trim() || !input.dataSize.trim() || !input.validity.trim()) {
    throw new BusinessRuleError("Plan name, data size, and validity are required.");
  }
  if (!Number.isInteger(input.sellingPriceNaira) || input.sellingPriceNaira < 1 || input.sellingPriceNaira > 10_000_000) {
    throw new BusinessRuleError("Selling price must be a whole Naira amount between ₦1 and ₦10,000,000.");
  }
  if (!Number.isInteger(input.providerCostNaira) || input.providerCostNaira < 0 || input.providerCostNaira > 10_000_000) {
    throw new BusinessRuleError("Provider cost must be a whole Naira amount between ₦0 and ₦10,000,000.");
  }
  const db = ensureDatabase(await getDb());
  const providerBundleId = input.providerBundleId?.trim() || null;
  if (providerBundleId) {
    const [existing] = await db.select({ id: dataPlans.id }).from(dataPlans).where(eq(dataPlans.providerBundleId, providerBundleId)).limit(1);
    if (existing) throw new BusinessRuleError("That provider bundle ID already exists.");
  }
  const result = await db.insert(dataPlans).values({
    network: input.network,
    country: "NG",
    provider: "cheapdatahub",
    currency: "NGN",
    providerBundleId,
    name: input.name.trim(),
    dataSize: input.dataSize.trim(),
    validity: input.validity.trim(),
    sellingPriceKobo: input.sellingPriceNaira * 100,
    providerCostKobo: input.providerCostNaira * 100,
    providerCostVerified: false,
    isActive: input.isActive,
  }).returning({ id: dataPlans.id });
  const [plan] = await db.select().from(dataPlans).where(eq(dataPlans.id, Number(insertedId(result)))).limit(1);
  if (!plan) throw new BusinessRuleError("Data plan was created but could not be refreshed.");
  return plan;
}

export async function updatePlanSellingPrice(input: { planId: number; sellingPriceNaira: number; actorUserId: number }) {
  if (!Number.isInteger(input.sellingPriceNaira) || input.sellingPriceNaira < 1 || input.sellingPriceNaira > 10_000_000) {
    throw new BusinessRuleError("Selling price must be a whole Naira amount between ₦1 and ₦10,000,000.");
  }
  const db = ensureDatabase(await getDb());
  const newSellingPriceKobo = input.sellingPriceNaira * 100;
  await db.transaction(async tx => {
    const [plan] = await tx.select().from(dataPlans).where(eq(dataPlans.id, input.planId)).limit(1);
    if (!plan) throw new BusinessRuleError("Data plan not found.");
    if (plan.sellingPriceKobo === newSellingPriceKobo) return;
    await tx.update(dataPlans).set({ sellingPriceKobo: newSellingPriceKobo }).where(eq(dataPlans.id, input.planId));
    await tx.insert(planPriceAuditLogs).values({
      planId: plan.id,
      actorUserId: input.actorUserId,
      previousSellingPriceKobo: plan.sellingPriceKobo,
      newSellingPriceKobo,
    });
  });
  const [updated] = await db.select().from(dataPlans).where(eq(dataPlans.id, input.planId)).limit(1);
  if (!updated) throw new BusinessRuleError("Data plan could not be refreshed after the price update.");
  return updated;
}

export async function listPlanPriceAuditLogs(limit = 100) {
  const db = ensureDatabase(await getDb());
  return db
    .select({
      audit: planPriceAuditLogs,
      plan: { id: dataPlans.id, network: dataPlans.network, name: dataPlans.name, dataSize: dataPlans.dataSize },
      actor: { id: users.id, name: users.name, email: users.email },
    })
    .from(planPriceAuditLogs)
    .innerJoin(dataPlans, eq(planPriceAuditLogs.planId, dataPlans.id))
    .innerJoin(users, eq(planPriceAuditLogs.actorUserId, users.id))
    .orderBy(desc(planPriceAuditLogs.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200));
}

export async function listServiceCharges() {
  const db = ensureDatabase(await getDb());
  const [charges, audit] = await Promise.all([
    db.select().from(serviceCharges).orderBy(asc(serviceCharges.id)),
    db
      .select({
        audit: serviceChargeAuditLogs,
        charge: { type: serviceCharges.type },
        actor: { id: users.id, name: users.name, email: users.email },
      })
      .from(serviceChargeAuditLogs)
      .innerJoin(serviceCharges, eq(serviceChargeAuditLogs.serviceChargeId, serviceCharges.id))
      .innerJoin(users, eq(serviceChargeAuditLogs.actorUserId, users.id))
      .orderBy(desc(serviceChargeAuditLogs.createdAt))
      .limit(200),
  ]);
  return { charges, audit };
}

export async function getServiceCharge(type: ServiceChargeType) {
  const db = ensureDatabase(await getDb());
  const [charge] = await db.select().from(serviceCharges).where(eq(serviceCharges.type, type)).limit(1);
  if (!charge) throw new BusinessRuleError("Service charge setting not found.");
  return charge;
}

export async function updateServiceCharge(input: { type: ServiceChargeType; amountNaira: number; actorUserId: number }) {
  if (!Number.isInteger(input.amountNaira) || input.amountNaira < 0 || input.amountNaira > 1_000_000) {
    throw new BusinessRuleError("Service charge must be a whole Naira amount between ₦0 and ₦1,000,000.");
  }
  const db = ensureDatabase(await getDb());
  await db.transaction(async tx => {
    const [charge] = await tx.select().from(serviceCharges).where(eq(serviceCharges.type, input.type)).limit(1);
    if (!charge) throw new BusinessRuleError("Service charge setting not found.");
    if (charge.amount === input.amountNaira) return;
    await tx.update(serviceCharges).set({ amount: input.amountNaira, updatedBy: input.actorUserId }).where(eq(serviceCharges.id, charge.id));
    await tx.insert(serviceChargeAuditLogs).values({
      serviceChargeId: charge.id,
      actorUserId: input.actorUserId,
      previousAmount: charge.amount,
      newAmount: input.amountNaira,
    });
  });
  const [updated] = await db.select().from(serviceCharges).where(eq(serviceCharges.type, input.type)).limit(1);
  if (!updated) throw new BusinessRuleError("Service charge could not be refreshed after the update.");
  return updated;
}

export async function initiatePaystackWalletTopup(input: {
  userId: number;
  email: string;
  amountKobo: number;
  idempotencyKey: string;
  callbackUrl: string;
}) {
  const db = ensureDatabase(await getDb());
  const paymentKey = `paystack-topup:${input.idempotencyKey}`;
  const [existing] = await db.select().from(payments).where(eq(payments.idempotencyKey, paymentKey)).limit(1);
  if (existing) {
    if (existing.status === "verified") return { reference: existing.providerReference, alreadyVerified: true };
    return { reference: existing.providerReference, alreadyVerified: false };
  }

  const reference = createReference("TOPUP");
  await db.insert(payments).values({
    userId: input.userId,
    purpose: "wallet_topup",
    provider: "paystack",
    providerReference: reference,
    idempotencyKey: paymentKey,
    amountKobo: input.amountKobo,
    status: "initialized",
  });
  try {
    const initialized = await initializePaystackTransaction({
      email: input.email,
      amountKobo: input.amountKobo,
      reference,
      callbackUrl: input.callbackUrl,
      metadata: { userId: input.userId, purpose: "wallet_topup" },
    });
    return { reference: initialized.reference, authorizationUrl: initialized.authorizationUrl, alreadyVerified: false };
  } catch (error) {
    await db.update(payments).set({ status: "failed" }).where(and(eq(payments.providerReference, reference), eq(payments.status, "initialized")));
    throw error;
  }
}

export async function initiateMonnifyWalletTopup(input: {
  userId: number;
  email: string;
  amountKobo: number;
  idempotencyKey: string;
  callbackUrl: string;
}) {
  const db = ensureDatabase(await getDb());
  const paymentKey = `monnify-topup:${input.idempotencyKey}`;
  const [existing] = await db.select().from(payments).where(eq(payments.idempotencyKey, paymentKey)).limit(1);
  if (existing) {
    if (existing.status === "verified") return { reference: existing.providerReference, checkoutUrl: undefined, alreadyVerified: true };
    return { reference: existing.providerReference, checkoutUrl: undefined, alreadyVerified: false };
  }

  const reference = createReference("TOPUP");
  await db.insert(payments).values({
    userId: input.userId,
    purpose: "wallet_topup",
    provider: "monnify",
    providerReference: reference,
    idempotencyKey: paymentKey,
    amountKobo: input.amountKobo,
    status: "initialized",
  });
  try {
    const initialized = await initializeMonnifyTransaction({
      email: input.email,
      amountKobo: input.amountKobo,
      paymentReference: reference,
      redirectUrl: input.callbackUrl,
      metadata: { userId: input.userId, purpose: "wallet_topup", provider: "monnify" },
    });
    await db.update(payments).set({
      providerReference: initialized.paymentReference,
      providerTransactionId: initialized.transactionReference,
    }).where(and(eq(payments.providerReference, reference), eq(payments.status, "initialized")));
    return { reference: initialized.paymentReference, checkoutUrl: initialized.checkoutUrl, alreadyVerified: false };
  } catch (error) {
    await db.update(payments).set({ status: "failed" }).where(and(eq(payments.providerReference, reference), eq(payments.status, "initialized")));
    throw error;
  }
}

export async function initiatePaystackDataOrder(input: {
  userId: number;
  email: string;
  dataPlanId: number;
  recipientPhoneNumber: string;
  idempotencyKey: string;
  callbackUrl: string;
  country?: "NG";
}) {
  const country = "NG" as const;
  const recipientPhoneNumber = normalizeNigerianPhone(input.recipientPhoneNumber);
  if (!recipientPhoneNumber) throw new BusinessRuleError("Enter a valid Nigerian recipient number.");
  const db = ensureDatabase(await getDb());
  const [existingOrder] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, input.userId), eq(orders.idempotencyKey, input.idempotencyKey)))
    .limit(1);
  if (existingOrder) {
    const [existingPayment] = await db.select().from(payments).where(eq(payments.orderId, existingOrder.id)).limit(1);
    if (existingPayment && canRestartPaystackOrder(existingOrder.status, existingPayment.status)) {
      const retryReference = createReference("ORDER");
      await db.transaction(async tx => {
        await tx
          .update(payments)
          .set({ providerReference: retryReference, status: "initialized", providerTransactionId: null, verificationPayload: null, verifiedAt: null })
          .where(eq(payments.id, existingPayment.id));
        await tx.update(orders).set({ status: "pending_payment", paymentStatus: "pending" }).where(eq(orders.id, existingOrder.id));
      });
      try {
        const initialized = await initializePaystackTransaction({
          email: input.email,
          amountKobo: existingPayment.amountKobo,
          reference: retryReference,
          callbackUrl: `${input.callbackUrl}${input.callbackUrl.includes("?") ? "&" : "?"}order=${encodeURIComponent(existingOrder.reference)}`,
          metadata: { userId: input.userId, orderId: existingOrder.id, purpose: "data_order" },
        });
        const [reopenedOrder] = await db.select().from(orders).where(eq(orders.id, existingOrder.id)).limit(1);
        if (!reopenedOrder) throw new BusinessRuleError("The order could not be reopened.");
        return { order: reopenedOrder, reference: initialized.reference, authorizationUrl: initialized.authorizationUrl, alreadyExists: true };
      } catch (error) {
        await db.update(payments).set({ status: "failed" }).where(and(eq(payments.providerReference, retryReference), eq(payments.status, "initialized")));
        await db.update(orders).set({ status: "failed", paymentStatus: "failed" }).where(eq(orders.id, existingOrder.id));
        throw error;
      }
    }
    return { order: existingOrder, reference: existingPayment?.providerReference, authorizationUrl: undefined, alreadyExists: true };
  }

  let orderId = 0;
  let orderReference = "";
  let paymentReference = "";
  try {
    await db.transaction(async tx => {
      const [plan] = await tx
        .select()
        .from(dataPlans)
        .where(and(eq(dataPlans.id, input.dataPlanId), eq(dataPlans.isActive, true), eq(dataPlans.country, country)))
        .limit(1);
      if (!plan) throw new BusinessRuleError("That data plan is no longer available.");
      orderReference = createReference("DVH");
      paymentReference = createReference("ORDER");
      const orderResult = await tx.insert(orders).values({
        userId: input.userId,
        dataPlanId: plan.id,
        reference: orderReference,
        idempotencyKey: input.idempotencyKey,
        network: plan.network,
        country: plan.country,
        provider: plan.country === "NG" ? "cheapdatahub" : plan.provider,
        currency: plan.currency,
        planName: plan.name,
        dataSize: plan.dataSize,
        validity: plan.validity,
        providerBundleId: plan.providerBundleId,
        recipientPhoneNumber,
        sellingPriceKobo: plan.sellingPriceKobo,
        providerCostKobo: plan.providerCostKobo,
        providerCostVerified: plan.providerCostVerified,
        profitKobo: plan.sellingPriceKobo - plan.providerCostKobo,
        paymentMethod: "paystack",
        paymentStatus: "pending",
        fulfillmentStatus: "pending",
        status: "pending_payment",
      }).returning({ id: orders.id });
      orderId = Number(insertedId(orderResult));
      await tx.insert(payments).values({
        userId: input.userId,
        orderId,
        purpose: "data_order",
        provider: "paystack",
        providerReference: paymentReference,
        idempotencyKey: `paystack-order:${input.idempotencyKey}`,
        amountKobo: calculatePaystackTotalKobo(plan.sellingPriceKobo),
        currency: plan.currency,
        status: "initialized",
      });
    });

    const initialized = await initializePaystackTransaction({
      email: input.email,
      amountKobo: (await db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1))[0]?.amountKobo ?? 0,
      reference: paymentReference,
      callbackUrl: `${input.callbackUrl}${input.callbackUrl.includes("?") ? "&" : "?"}order=${encodeURIComponent(orderReference)}`,
      metadata: { userId: input.userId, orderId, purpose: "data_order", country },
      currency: "NGN",
    });
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) throw new BusinessRuleError("The order could not be located after initialization.");
    return { order, reference: initialized.reference, authorizationUrl: initialized.authorizationUrl, alreadyExists: false };
  } catch (error) {
    if (paymentReference) await db.update(payments).set({ status: "failed" }).where(and(eq(payments.providerReference, paymentReference), eq(payments.status, "initialized")));
    if (orderId) await db.update(orders).set({ status: "failed" }).where(eq(orders.id, orderId));
    throw error;
  }
}
export async function initiateMonnifyDataOrder(input: {
  userId: number;
  email: string;
  dataPlanId: number;
  recipientPhoneNumber: string;
  idempotencyKey: string;
  callbackUrl: string;
  country?: "NG";
}) {
  const country = "NG" as const;
  const recipientPhoneNumber = normalizeNigerianPhone(input.recipientPhoneNumber);
  if (!recipientPhoneNumber) throw new BusinessRuleError("Enter a valid Nigerian recipient number.");
  const db = ensureDatabase(await getDb());
  const [existingOrder] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, input.userId), eq(orders.idempotencyKey, input.idempotencyKey)))
    .limit(1);
  if (existingOrder) {
    const [existingPayment] = await db.select().from(payments).where(eq(payments.orderId, existingOrder.id)).limit(1);
    if (existingPayment && canRestartPaystackOrder(existingOrder.status, existingPayment.status)) {
      const retryReference = createReference("ORDER");
      await db.transaction(async tx => {
        await tx
          .update(payments)
          .set({ providerReference: retryReference, status: "initialized", providerTransactionId: null, verificationPayload: null, verifiedAt: null })
          .where(eq(payments.id, existingPayment.id));
        await tx.update(orders).set({ status: "pending_payment", paymentStatus: "pending" }).where(eq(orders.id, existingOrder.id));
      });
      try {
        const initialized = await initializeMonnifyTransaction({
          email: input.email,
          amountKobo: existingPayment.amountKobo,
          paymentReference: retryReference,
          redirectUrl: `${input.callbackUrl}${input.callbackUrl.includes("?") ? "&" : "?"}order=${encodeURIComponent(existingOrder.reference)}`,
          metadata: { userId: input.userId, orderId: existingOrder.id, purpose: "data_order" },
          paymentDescription: "HAMEEL DATA Data purchase",
        });
        await db.update(payments).set({ providerReference: initialized.paymentReference, providerTransactionId: initialized.transactionReference }).where(and(eq(payments.providerReference, retryReference), eq(payments.status, "initialized")));
        await db.update(payments).set({ providerReference: initialized.paymentReference, providerTransactionId: initialized.transactionReference }).where(and(eq(payments.providerReference, retryReference), eq(payments.status, "initialized")));
        const [reopenedOrder] = await db.select().from(orders).where(eq(orders.id, existingOrder.id)).limit(1);
        if (!reopenedOrder) throw new BusinessRuleError("The order could not be reopened.");
        return { order: reopenedOrder, reference: initialized.paymentReference, checkoutUrl: initialized.checkoutUrl, alreadyExists: true };
      } catch (error) {
        await db.update(payments).set({ status: "failed" }).where(and(eq(payments.providerReference, retryReference), eq(payments.status, "initialized")));
        await db.update(orders).set({ status: "failed", paymentStatus: "failed" }).where(eq(orders.id, existingOrder.id));
        throw error;
      }
    }
    return { order: existingOrder, reference: existingPayment?.providerReference, checkoutUrl: undefined, alreadyExists: true };
  }

  let orderId = 0;
  let orderReference = "";
  let paymentReference = "";
  try {
    await db.transaction(async tx => {
      const [plan] = await tx
        .select()
        .from(dataPlans)
        .where(and(eq(dataPlans.id, input.dataPlanId), eq(dataPlans.isActive, true), eq(dataPlans.country, country)))
        .limit(1);
      if (!plan) throw new BusinessRuleError("That data plan is no longer available.");
      orderReference = createReference("DVH");
      paymentReference = createReference("ORDER");
      const orderResult = await tx.insert(orders).values({
        userId: input.userId,
        dataPlanId: plan.id,
        reference: orderReference,
        idempotencyKey: input.idempotencyKey,
        network: plan.network,
        country: plan.country,
        provider: plan.country === "NG" ? "cheapdatahub" : plan.provider,
        currency: plan.currency,
        planName: plan.name,
        dataSize: plan.dataSize,
        validity: plan.validity,
        providerBundleId: plan.providerBundleId,
        recipientPhoneNumber,
        sellingPriceKobo: plan.sellingPriceKobo,
        providerCostKobo: plan.providerCostKobo,
        providerCostVerified: plan.providerCostVerified,
        profitKobo: plan.sellingPriceKobo - plan.providerCostKobo,
        paymentMethod: "monnify",
        paymentStatus: "pending",
        fulfillmentStatus: "pending",
        status: "pending_payment",
      }).returning({ id: orders.id });
      orderId = Number(insertedId(orderResult));
      await tx.insert(payments).values({
        userId: input.userId,
        orderId,
        purpose: "data_order",
        provider: "monnify",
        providerReference: paymentReference,
        idempotencyKey: `monnify-order:${input.idempotencyKey}`,
        amountKobo: plan.sellingPriceKobo,
        currency: plan.currency,
        status: "initialized",
      });
    });

    const initialized = await initializeMonnifyTransaction({
      email: input.email,
      amountKobo: (await db.select().from(orders).where(eq(orders.id, orderId)).limit(1))[0]?.sellingPriceKobo ?? 0,
      paymentReference: paymentReference,
      redirectUrl: `${input.callbackUrl}${input.callbackUrl.includes("?") ? "&" : "?"}order=${encodeURIComponent(orderReference)}`,
      metadata: { userId: input.userId, orderId, purpose: "data_order", country },
      paymentDescription: "HAMEEL DATA Data purchase",
    });
    await db.update(payments).set({ providerReference: initialized.paymentReference, providerTransactionId: initialized.transactionReference }).where(and(eq(payments.providerReference, paymentReference), eq(payments.status, "initialized")));
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) throw new BusinessRuleError("The order could not be located after initialization.");
    return { order, reference: initialized.paymentReference, checkoutUrl: initialized.checkoutUrl, alreadyExists: false };
  } catch (error) {
    if (paymentReference) await db.update(payments).set({ status: "failed" }).where(and(eq(payments.providerReference, paymentReference), eq(payments.status, "initialized")));
    if (orderId) await db.update(orders).set({ status: "failed", paymentStatus: "failed" }).where(eq(orders.id, orderId));
    throw error;
  }
}


export async function verifyAndCreditPaystackTopup(userId: number, reference: string) {
  const db = ensureDatabase(await getDb());
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.userId, userId), eq(payments.providerReference, reference), eq(payments.provider, "paystack"), eq(payments.purpose, "wallet_topup")))
    .limit(1);
  if (!payment) throw new BusinessRuleError("This top-up reference does not belong to your account.");
  if (payment.status === "verified") return { payment, credited: false };
  if (!canVerifyInitializedPayment(payment.status)) throw new BusinessRuleError("This top-up cannot be verified in its current state.");

  const verified = await verifyPaystackTransaction(reference);
  if (!isExactPaystackPayment({ reference: payment.providerReference, amountKobo: payment.amountKobo, currency: "NGN" }, verified)) {
    throw new BusinessRuleError("Paystack verification did not match the expected reference, currency, or amount.");
  }

  let credited = false;
  await db.transaction(async tx => {
    const verificationResult = (await tx.execute(sql`
      UPDATE ${payments}
      SET ${payments.status} = 'verified',
          ${payments.providerTransactionId} = ${verified.transactionId},
          ${payments.verificationPayload} = ${verified.payload},
          ${payments.verifiedAt} = NOW()
      WHERE ${payments.id} = ${payment.id}
        AND ${payments.status} = 'initialized'
    `)) as unknown as [{ affectedRows?: number }];
    if ((affectedRows(verificationResult) ?? 0) !== 1) return;

    if (!canApplyWalletCredit("verified", false)) throw new BusinessRuleError("This wallet credit cannot be applied in its current state.");
    const [wallet] = await tx.select().from(wallets).where(eq(wallets.userId, userId)).limit(1);
    if (!wallet || wallet.status !== "active") throw new BusinessRuleError("Your wallet is unavailable. Please contact support.");
    await tx.execute(sql`UPDATE ${wallets} SET ${wallets.balanceKobo} = ${wallets.balanceKobo} + ${payment.amountKobo} WHERE ${wallets.id} = ${wallet.id}`);
    const [updatedWallet] = await tx.select().from(wallets).where(eq(wallets.id, wallet.id)).limit(1);
    if (!updatedWallet) throw new BusinessRuleError("Your wallet could not be refreshed.");
    const ledgerResult = await tx.insert(walletTransactions).values({
      walletId: wallet.id,
      userId,
      type: "topup",
      direction: "credit",
      status: "completed",
      amountKobo: payment.amountKobo,
      balanceAfterKobo: updatedWallet.balanceKobo,
      reference: `WALLET-${payment.providerReference}`,
      idempotencyKey: `wallet-credit:${payment.idempotencyKey}`,
      narration: "Paystack TEST wallet top-up",
    }).returning({ id: walletTransactions.id });
    const walletTransactionId = Number(insertedId(ledgerResult));
    await tx.update(payments).set({ walletTransactionId }).where(eq(payments.id, payment.id));
    credited = true;
  });
  const [updatedPayment] = await db.select().from(payments).where(eq(payments.id, payment.id)).limit(1);
  return { payment: updatedPayment, credited };
}

export async function verifyAndCreditMonnifyTopup(userId: number, reference: string) {
  const db = ensureDatabase(await getDb());
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(
      eq(payments.userId, userId),
      or(eq(payments.providerReference, reference), eq(payments.providerTransactionId, reference)),
      eq(payments.provider, "monnify"),
      eq(payments.purpose, "wallet_topup"),
    ))
    .limit(1);
  if (!payment) throw new BusinessRuleError("This Monnify top-up reference does not belong to your account.");
  if (payment.status === "verified") return { payment, credited: false };
  if (!canVerifyInitializedPayment(payment.status)) throw new BusinessRuleError("This Monnify top-up cannot be verified in its current state.");
  const isTransactionReference = reference === payment.providerTransactionId || reference.startsWith("MNFY|");
  const verified = await verifyMonnifyTransaction(
    isTransactionReference ? reference : payment.providerReference,
    isTransactionReference ? "transactionReference" : "paymentReference",
  );
  if (verified.paymentReference !== payment.providerReference || verified.amountKobo !== payment.amountKobo || verified.currency !== payment.currency || verified.status.toUpperCase() !== "PAID") {
    throw new BusinessRuleError("Monnify verification did not match the expected reference, NGN currency, amount, or PAID status.");
  }

  let credited = false;
  await db.transaction(async tx => {
    const verificationResult = (await tx.execute(sql`
      UPDATE ${payments}
      SET ${payments.status} = 'verified',
          ${payments.providerTransactionId} = ${verified.transactionId},
          ${payments.verificationPayload} = ${verified.payload},
          ${payments.verifiedAt} = NOW()
      WHERE ${payments.id} = ${payment.id}
        AND ${payments.status} = 'initialized'
    `)) as unknown as [{ affectedRows?: number }];
    if ((affectedRows(verificationResult) ?? 0) !== 1) return;

    if (!canApplyWalletCredit("verified", false)) throw new BusinessRuleError("This wallet credit cannot be applied in its current state.");
    const [wallet] = await tx.select().from(wallets).where(eq(wallets.userId, userId)).limit(1);
    if (!wallet || wallet.status !== "active") throw new BusinessRuleError("Your wallet is unavailable. Please contact support.");
    await tx.execute(sql`UPDATE ${wallets} SET ${wallets.balanceKobo} = ${wallets.balanceKobo} + ${payment.amountKobo} WHERE ${wallets.id} = ${wallet.id}`);
    const [updatedWallet] = await tx.select().from(wallets).where(eq(wallets.id, wallet.id)).limit(1);
    if (!updatedWallet) throw new BusinessRuleError("Your wallet could not be refreshed.");
    const ledgerResult = await tx.insert(walletTransactions).values({
      walletId: wallet.id,
      userId,
      type: "topup",
      direction: "credit",
      status: "completed",
      amountKobo: payment.amountKobo,
      balanceAfterKobo: updatedWallet.balanceKobo,
      reference: `WALLET-${payment.providerReference}`,
      idempotencyKey: `wallet-credit:${payment.idempotencyKey}`,
      narration: "Monnify wallet top-up",
    }).returning({ id: walletTransactions.id });
    const walletTransactionId = Number(insertedId(ledgerResult));
    await tx.update(payments).set({ walletTransactionId }).where(eq(payments.id, payment.id));
    credited = true;
  });
  const [updatedPayment] = await db.select().from(payments).where(eq(payments.id, payment.id)).limit(1);
  return { payment: updatedPayment, credited };
}

export async function creditMonnifyReservedAccountTransfer(input: {
  accountNumber: string;
  transactionReference: string;
  paymentReference?: string | null;
  amountPaid: number | string;
  currency?: string | null;
  status?: string | null;
  payload: string;
}) {
  const db = ensureDatabase(await getDb());
  const amountKobo = Math.round(Number(input.amountPaid) * 100);
  if (!Number.isInteger(amountKobo) || amountKobo <= 0) throw new BusinessRuleError("Monnify reserved-account amount is invalid.");
  if ((input.currency ?? "NGN").toUpperCase() !== "NGN" || (input.status ?? "PAID").toUpperCase() !== "PAID") throw new BusinessRuleError("Only paid NGN reserved-account transfers can be credited.");
  const [reserved] = await db.select().from(monnifyReservedAccounts).where(and(eq(monnifyReservedAccounts.accountNumber, input.accountNumber), eq(monnifyReservedAccounts.status, "active"))).limit(1);
  if (!reserved) throw new BusinessRuleError("The Monnify reserved account is not linked to an active customer.");
  const reference = `MNFY-RA-${input.transactionReference}`;
  const idempotencyKey = `monnify-reserved:${input.transactionReference}`;
  let credited = false;
  await db.transaction(async tx => {
    const [existing] = await tx.select().from(walletTransactions).where(eq(walletTransactions.idempotencyKey, idempotencyKey)).limit(1);
    if (existing) return;
    const [wallet] = await tx.select().from(wallets).where(and(eq(wallets.userId, reserved.userId), eq(wallets.status, "active"))).limit(1);
    if (!wallet) throw new BusinessRuleError("The customer wallet is unavailable.");
    await tx.execute(sql`UPDATE ${wallets} SET ${wallets.balanceKobo} = ${wallets.balanceKobo} + ${amountKobo}, ${wallets.updatedAt} = NOW() WHERE ${wallets.id} = ${wallet.id} AND ${wallets.status} = 'active'`);
    const [updatedWallet] = await tx.select().from(wallets).where(eq(wallets.id, wallet.id)).limit(1);
    if (!updatedWallet) throw new BusinessRuleError("The customer wallet could not be refreshed.");
    await tx.insert(walletTransactions).values({ walletId: wallet.id, userId: reserved.userId, type: "topup", direction: "credit", status: "completed", amountKobo, balanceAfterKobo: updatedWallet.balanceKobo, reference, idempotencyKey, narration: "Monnify reserved-account wallet funding" });
    credited = true;
  });
  return { userId: reserved.userId, amountKobo, credited };
}

export async function verifyAndPayPaystackDataOrder(userId: number, reference: string) {
  const db = ensureDatabase(await getDb());
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.userId, userId), eq(payments.providerReference, reference), eq(payments.provider, "paystack"), eq(payments.purpose, "data_order")))
    .limit(1);
  if (!payment?.orderId) throw new BusinessRuleError("This data-payment reference does not belong to your account.");
  const [order] = await db.select().from(orders).where(eq(orders.id, payment.orderId)).limit(1);
  if (!order) throw new BusinessRuleError("The associated order could not be found.");
  if (payment.status === "verified") return { order, paidNow: false };
  if (!canVerifyInitializedPayment(payment.status)) throw new BusinessRuleError("This data payment cannot be verified in its current state.");

  const verified = await verifyPaystackTransaction(reference);
  if (!isExactPaystackPayment({ reference: payment.providerReference, amountKobo: payment.amountKobo, currency: order.currency }, verified)) {
    throw new BusinessRuleError("Paystack verification did not match the expected reference, currency, or amount.");
  }

  let paidNow = false;
  await db.transaction(async tx => {
    const verificationResult = (await tx.execute(sql`
      UPDATE ${payments}
      SET ${payments.status} = 'verified',
          ${payments.providerTransactionId} = ${verified.transactionId},
          ${payments.verificationPayload} = ${verified.payload},
          ${payments.verifiedAt} = NOW()
      WHERE ${payments.id} = ${payment.id}
        AND ${payments.status} = 'initialized'
    `)) as unknown as [{ affectedRows?: number }];
    if ((affectedRows(verificationResult) ?? 0) !== 1) return;
    if (canMarkOrderPaid("verified", order.paymentStatus)) {
      await tx
        .update(orders)
        .set({ paymentStatus: "paid", status: "paid", paidAt: new Date() })
        .where(and(eq(orders.id, order.id), eq(orders.paymentStatus, "pending")));
    }
    paidNow = true;
  });
  const [updatedOrder] = await db.select().from(orders).where(eq(orders.id, order.id)).limit(1);
  if (!updatedOrder) throw new BusinessRuleError("The paid order could not be refreshed.");
  return { order: updatedOrder, paidNow };
}

export async function verifyAndPayMonnifyDataOrder(userId: number, reference: string) {
  const db = ensureDatabase(await getDb());
  const [payment] = await db.select().from(payments).where(and(eq(payments.userId, userId), eq(payments.providerReference, reference), eq(payments.provider, "monnify"), eq(payments.purpose, "data_order"))).limit(1);
  if (!payment?.orderId) throw new BusinessRuleError("This Monnify data-payment reference does not belong to your account.");
  const [order] = await db.select().from(orders).where(eq(orders.id, payment.orderId)).limit(1);
  if (!order) throw new BusinessRuleError("The associated order could not be found.");
  if (payment.status === "verified") return { order, paidNow: false };
  if (!canVerifyInitializedPayment(payment.status)) throw new BusinessRuleError("This Monnify data payment cannot be verified in its current state.");
  const verified = await verifyMonnifyTransaction(reference);
  if (verified.paymentReference !== payment.providerReference || verified.amountKobo !== payment.amountKobo || verified.currency !== payment.currency || verified.status.toUpperCase() !== "PAID") throw new BusinessRuleError("Monnify verification did not match the expected reference, NGN currency, amount, or PAID status.");
  let paidNow = false;
  await db.transaction(async tx => {
    const result = (await tx.execute(sql`UPDATE ${payments} SET ${payments.status} = 'verified', ${payments.providerTransactionId} = ${verified.transactionId}, ${payments.verificationPayload} = ${verified.payload}, ${payments.verifiedAt} = NOW() WHERE ${payments.id} = ${payment.id} AND ${payments.status} = 'initialized'`)) as unknown as [{ affectedRows?: number }];
    if ((affectedRows(result) ?? 0) !== 1) return;
    if (canMarkOrderPaid("verified", order.paymentStatus)) await tx.update(orders).set({ paymentStatus: "paid", status: "paid", paidAt: new Date() }).where(and(eq(orders.id, order.id), eq(orders.paymentStatus, "pending")));
    paidNow = true;
  });
  const [updatedOrder] = await db.select().from(orders).where(eq(orders.id, order.id)).limit(1);
  if (!updatedOrder) throw new BusinessRuleError("The paid order could not be refreshed.");
  return { order: updatedOrder, paidNow };
}
export async function getPaystackTopupByReference(reference: string) {
  const db = ensureDatabase(await getDb());
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.providerReference, reference), eq(payments.provider, "paystack"), eq(payments.purpose, "wallet_topup")))
    .limit(1);
  return payment;
}

export async function getMonnifyPaymentByReference(reference: string) {
  const db = ensureDatabase(await getDb());
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(
      or(eq(payments.providerReference, reference), eq(payments.providerTransactionId, reference)),
      eq(payments.provider, "monnify"),
      eq(payments.purpose, "wallet_topup"),
    ))
    .limit(1);
  return payment;
}

export async function claimMonnifyWebhookEvent(input: {
  eventFingerprint: string;
  eventType: string;
  providerReference?: string | null;
  payload: string;
}) {
  const db = ensureDatabase(await getDb());
  const now = new Date();
  try {
    const result = await db.insert(monnifyWebhookEvents).values({
      eventFingerprint: input.eventFingerprint,
      eventType: input.eventType,
      providerReference: input.providerReference ?? null,
      payload: input.payload,
      claimedAt: now,
    }).returning({ id: monnifyWebhookEvents.id });
    return { claimed: true, eventId: Number(insertedId(result) ?? 0) };
  } catch {
    const [existing] = await db.select().from(monnifyWebhookEvents).where(eq(monnifyWebhookEvents.eventFingerprint, input.eventFingerprint)).limit(1);
    if (!existing) throw new BusinessRuleError("The Monnify webhook event could not be claimed.");
    if (existing.processed) return { claimed: false, duplicate: true, eventId: existing.id };

    const staleBefore = new Date(Date.now() - 10 * 60 * 1000);
    const reclaimed = (await db.execute(sql`
      UPDATE ${monnifyWebhookEvents}
      SET ${monnifyWebhookEvents.claimedAt} = ${now},
          ${monnifyWebhookEvents.payload} = ${input.payload}
      WHERE ${monnifyWebhookEvents.id} = ${existing.id}
        AND ${monnifyWebhookEvents.processed} = false
        AND (${monnifyWebhookEvents.claimedAt} IS NULL OR ${monnifyWebhookEvents.claimedAt} < ${staleBefore})
    `)) as unknown as [{ affectedRows?: number }];
    if ((affectedRows(reclaimed) ?? 0) === 1) return { claimed: true, eventId: existing.id };
    return { claimed: false, duplicate: true, eventId: existing.id };
  }
}

export async function markMonnifyWebhookEventProcessed(eventId: number) {
  const db = ensureDatabase(await getDb());
  await db.update(monnifyWebhookEvents).set({ processed: true, processedAt: new Date() }).where(and(eq(monnifyWebhookEvents.id, eventId), eq(monnifyWebhookEvents.processed, false)));
}

export async function releaseMonnifyWebhookEvent(eventId: number) {
  const db = ensureDatabase(await getDb());
  await db.update(monnifyWebhookEvents).set({ claimedAt: null }).where(and(eq(monnifyWebhookEvents.id, eventId), eq(monnifyWebhookEvents.processed, false)));
}

export async function getPaystackPaymentByReference(reference: string) {
  const db = ensureDatabase(await getDb());
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.providerReference, reference), eq(payments.provider, "paystack")))
    .limit(1);
  return payment;
}
