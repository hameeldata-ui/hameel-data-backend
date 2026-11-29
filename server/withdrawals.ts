import { insertedId, affectedRows } from "./postgresCompat";
import crypto from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  users,
  wallets,
  walletTransactions,
  withdrawalAuditLogs,
  withdrawalProviderEvents,
  withdrawalRecipients,
  withdrawals,
} from "../drizzle/schema";
import {
  calculateWithdrawalAmounts,
  canRestoreWithdrawal,
  isValidTransferReference,
  normalizeAccountName,
  normalizeBankAccount,
  withdrawalDebitIdempotencyKey,
  withdrawalIdempotencyKey,
  withdrawalRestoreIdempotencyKey,
} from "../shared/withdrawal";
import {
  createPaystackTransferRecipient,
  initiatePaystackTransfer,
  resolvePaystackAccount,
  verifyPaystackTransfer,
  type PaystackTransfer,
} from "./paystack";
import { BusinessRuleError, getDb } from "./db";

function requireDb<T>(db: T | null): T {
  if (!db) throw new BusinessRuleError("The database is not available.");
  return db;
}

function createTransferReference() {
  return `dvh_${crypto.randomUUID().replace(/-/g, "")}`;
}

function fingerprintAccount(bankCode: string, accountNumber: string) {
  return crypto.createHash("sha256").update(`${bankCode}:${accountNumber}`).digest("hex");
}

function asInsertId(result: unknown): number {
  return Number(insertedId(result) ?? 0);
}

function assertTransferMatches(input: { reference: string; amountKobo: number; recipientCode: string }, transfer: PaystackTransfer) {
  if (
    transfer.reference !== input.reference ||
    transfer.amountKobo !== input.amountKobo ||
    transfer.currency !== "NGN" ||
    (transfer.recipientCode && transfer.recipientCode !== input.recipientCode)
  ) {
    throw new BusinessRuleError("Paystack transfer did not match the expected reference, amount, currency, or recipient.");
  }
}

export async function verifyAndCreateWithdrawalRecipient(input: {
  userId: number;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountNameConfirmation: string;
  email?: string | null;
}) {
  const accountNumber = normalizeBankAccount(input.accountNumber);
  if (!/^\d{10}$/.test(accountNumber)) throw new BusinessRuleError("Enter a valid 10-digit Nigerian bank account number.");
  if (!input.bankCode.trim() || !input.bankName.trim()) throw new BusinessRuleError("Select a Nigerian bank before verification.");

  const resolved = await resolvePaystackAccount({ accountNumber, bankCode: input.bankCode.trim() });
  if (normalizeAccountName(resolved.accountName) !== normalizeAccountName(input.accountNameConfirmation)) {
    throw new BusinessRuleError("The account-name confirmation does not match the verified bank account.");
  }
  const fingerprint = fingerprintAccount(input.bankCode.trim(), accountNumber);
  const db = requireDb(await getDb());
  const [existing] = await db.select().from(withdrawalRecipients).where(and(eq(withdrawalRecipients.userId, input.userId), eq(withdrawalRecipients.accountFingerprint, fingerprint))).limit(1);
  if (existing && existing.status === "verified") return { recipient: existing, created: false };

  const recipient = await createPaystackTransferRecipient({ accountNumber, bankCode: input.bankCode.trim(), accountName: resolved.accountName, email: input.email ?? undefined });
  const result = await db.insert(withdrawalRecipients).values({
    userId: input.userId,
    bankCode: input.bankCode.trim(),
    bankName: input.bankName.trim(),
    accountName: resolved.accountName,
    accountNumberLast4: accountNumber.slice(-4),
    accountFingerprint: fingerprint,
    paystackRecipientCode: recipient.recipientCode,
    status: "verified",
    verifiedAt: new Date(),
  }).returning({ id: withdrawalRecipients.id });
  const id = asInsertId(result);
  const [created] = await db.select().from(withdrawalRecipients).where(eq(withdrawalRecipients.id, id)).limit(1);
  if (!created) throw new BusinessRuleError("The verified recipient could not be saved.");
  return { recipient: created, created: true };
}

export async function listCustomerWithdrawalRecipients(userId: number) {
  const db = requireDb(await getDb());
  return db.select({ id: withdrawalRecipients.id, bankCode: withdrawalRecipients.bankCode, bankName: withdrawalRecipients.bankName, accountName: withdrawalRecipients.accountName, accountNumberLast4: withdrawalRecipients.accountNumberLast4, status: withdrawalRecipients.status, verifiedAt: withdrawalRecipients.verifiedAt }).from(withdrawalRecipients).where(and(eq(withdrawalRecipients.userId, userId), eq(withdrawalRecipients.status, "verified"))).orderBy(desc(withdrawalRecipients.updatedAt));
}

export async function createWithdrawal(input: { userId: number; recipientId: number; amountKobo: number; idempotencyKey: string }) {
  const amounts = calculateWithdrawalAmounts(input.amountKobo);
  if (input.idempotencyKey.trim().length < 12) throw new BusinessRuleError("The withdrawal request could not be secured. Please try again.");
  const db = requireDb(await getDb());
  const scopedKey = withdrawalIdempotencyKey(input.userId, input.idempotencyKey.trim());
  const [existing] = await db.select().from(withdrawals).where(and(eq(withdrawals.userId, input.userId), eq(withdrawals.idempotencyKey, scopedKey))).limit(1);
  if (existing) return { withdrawal: existing, created: false };
  let id = 0;
  try {
    await db.transaction(async tx => {
      const [recipient] = await tx.select().from(withdrawalRecipients).where(and(eq(withdrawalRecipients.id, input.recipientId), eq(withdrawalRecipients.status, "verified"))).limit(1);
      if (!recipient || recipient.userId !== input.userId) throw new BusinessRuleError("Verify a Nigerian bank account before requesting a withdrawal.");
      const reference = createTransferReference();
      if (!isValidTransferReference(reference)) throw new BusinessRuleError("Could not create a secure transfer reference.");
      const result = await tx.insert(withdrawals).values({ userId: input.userId, recipientId: recipient.id, reference, idempotencyKey: scopedKey, ...amounts, status: "pending" }).returning({ id: withdrawals.id });
      id = asInsertId(result);
      await tx.insert(withdrawalAuditLogs).values({ withdrawalId: id, actorUserId: input.userId, action: "created", fromStatus: null, toStatus: "pending", details: JSON.stringify({ amountKobo: amounts.amountKobo, feeKobo: amounts.feeKobo }) });
    });
  } catch (error) {
    const [duplicate] = await db.select().from(withdrawals).where(and(eq(withdrawals.userId, input.userId), eq(withdrawals.idempotencyKey, scopedKey))).limit(1);
    if (duplicate) return { withdrawal: duplicate, created: false };
    throw error;
  }
  const [withdrawal] = await db.select().from(withdrawals).where(eq(withdrawals.id, id)).limit(1);
  if (!withdrawal) throw new BusinessRuleError("The withdrawal request could not be loaded.");
  return { withdrawal, created: true };
}

export async function approveWithdrawal(reference: string, adminUserId: number) {
  const db = requireDb(await getDb());
  let withdrawalId = 0;
  let recipientCode = "";
  let amountKobo = 0;
  await db.transaction(async tx => {
    const [withdrawal] = await tx.select().from(withdrawals).where(eq(withdrawals.reference, reference)).limit(1);
    if (!withdrawal) throw new BusinessRuleError("Withdrawal not found.");
    if (withdrawal.status !== "pending") return;
    const [recipient] = await tx.select().from(withdrawalRecipients).where(and(eq(withdrawalRecipients.id, withdrawal.recipientId), eq(withdrawalRecipients.status, "verified"))).limit(1);
    if (!recipient || recipient.userId !== withdrawal.userId) throw new BusinessRuleError("The withdrawal recipient is no longer verified.");
    const [wallet] = await tx.select().from(wallets).where(eq(wallets.userId, withdrawal.userId)).limit(1);
    if (!wallet || wallet.status !== "active") throw new BusinessRuleError("The customer wallet is unavailable.");
    const debitResult = (await tx.execute(sql`UPDATE ${wallets} SET ${wallets.balanceKobo} = ${wallets.balanceKobo} - ${withdrawal.totalDebitKobo} WHERE ${wallets.userId} = ${withdrawal.userId} AND ${wallets.status} = 'active' AND ${wallets.balanceKobo} >= ${withdrawal.totalDebitKobo}`)) as unknown as [{ affectedRows?: number }];
    if ((affectedRows(debitResult) ?? 0) !== 1) throw new BusinessRuleError("Insufficient wallet balance for withdrawal plus fee.");
    const [updatedWallet] = await tx.select().from(wallets).where(eq(wallets.userId, withdrawal.userId)).limit(1);
    if (!updatedWallet) throw new BusinessRuleError("The wallet could not be refreshed.");
    const ledgerResult = await tx.insert(walletTransactions).values({ walletId: updatedWallet.id, userId: withdrawal.userId, type: "adjustment", direction: "debit", status: "completed", amountKobo: withdrawal.totalDebitKobo, balanceAfterKobo: updatedWallet.balanceKobo, reference: `WDR-${withdrawal.reference}`, idempotencyKey: withdrawalDebitIdempotencyKey(withdrawal.reference), narration: "Wallet withdrawal principal and fee" }).returning({ id: walletTransactions.id });
    const ledgerId = asInsertId(ledgerResult);
    await tx.update(withdrawals).set({ status: "processing", approvedByUserId: adminUserId, approvedAt: new Date(), debitWalletTransactionId: ledgerId, providerStatus: "pending" }).where(and(eq(withdrawals.id, withdrawal.id), eq(withdrawals.status, "pending")));
    await tx.insert(withdrawalAuditLogs).values({ withdrawalId: withdrawal.id, actorUserId: adminUserId, action: "approved", fromStatus: "pending", toStatus: "processing", details: JSON.stringify({ debitWalletTransactionId: ledgerId }) });
    withdrawalId = withdrawal.id;
    recipientCode = recipient.paystackRecipientCode;
    amountKobo = withdrawal.amountKobo;
  });

  const [afterApproval] = await db.select().from(withdrawals).where(eq(withdrawals.reference, reference)).limit(1);
  if (!afterApproval) throw new BusinessRuleError("The approved withdrawal could not be loaded.");
  if (afterApproval.status !== "processing" || !recipientCode) return afterApproval;
  try {
    const transfer = await initiatePaystackTransfer({ amountKobo, recipientCode, reference, reason: `Data Vendor Hub withdrawal ${reference}` });
    await persistTransferMetadata(reference, transfer);
    await applyPaystackTransferStatus(transfer);
  } catch {
    // A timeout or inconclusive provider response remains processing and is recoverable by the same reference.
  }
  const [result] = await db.select().from(withdrawals).where(eq(withdrawals.id, withdrawalId)).limit(1);
  return result ?? afterApproval;
}

async function persistTransferMetadata(reference: string, transfer: PaystackTransfer) {
  const db = requireDb(await getDb());
  await db.update(withdrawals).set({ providerStatus: transfer.status, providerTransferId: transfer.id || null, providerTransferCode: transfer.transferCode || null }).where(eq(withdrawals.reference, reference));
}

export async function recoverWithdrawal(reference: string) {
  const transfer = await verifyPaystackTransfer(reference);
  await persistTransferMetadata(reference, transfer);
  await applyPaystackTransferStatus(transfer);
  const db = requireDb(await getDb());
  const [withdrawal] = await db.select().from(withdrawals).where(eq(withdrawals.reference, reference)).limit(1);
  return withdrawal;
}

export async function applyPaystackTransferStatus(transfer: PaystackTransfer) {
  const db = requireDb(await getDb());
  await db.transaction(async tx => {
    const [withdrawal] = await tx.select().from(withdrawals).where(eq(withdrawals.reference, transfer.reference)).limit(1);
    if (!withdrawal) throw new BusinessRuleError("This transfer reference does not belong to a Data Vendor Hub withdrawal.");
    const [recipient] = await tx.select().from(withdrawalRecipients).where(eq(withdrawalRecipients.id, withdrawal.recipientId)).limit(1);
    if (!recipient) throw new BusinessRuleError("The withdrawal recipient could not be found.");
    assertTransferMatches({ reference: withdrawal.reference, amountKobo: withdrawal.amountKobo, recipientCode: recipient.paystackRecipientCode }, transfer);
    const providerStatus = transfer.status;
    if (["pending", "otp", "received"].includes(providerStatus)) {
      await tx.update(withdrawals).set({ providerStatus }).where(eq(withdrawals.id, withdrawal.id));
      return;
    }
    if (providerStatus === "success") {
      if (withdrawal.status === "paid") return;
      if (withdrawal.status !== "processing") return;
      await tx.update(withdrawals).set({ status: "paid", providerStatus, providerTransferId: transfer.id || null, providerTransferCode: transfer.transferCode || null, paidAt: new Date() }).where(and(eq(withdrawals.id, withdrawal.id), eq(withdrawals.status, "processing")));
      await tx.insert(withdrawalAuditLogs).values({ withdrawalId: withdrawal.id, actorUserId: null, action: "provider_success", fromStatus: "processing", toStatus: "paid", details: JSON.stringify({ providerStatus }) });
      return;
    }
    if (!["failed", "reversed", "abandoned", "blocked", "rejected"].includes(providerStatus)) return;
    const nextStatus = providerStatus === "reversed" ? "reversed" : "failed";
    const [current] = await tx.select().from(withdrawals).where(eq(withdrawals.id, withdrawal.id)).limit(1);
    if (!current || !canRestoreWithdrawal(current.status, Boolean(current.restoreWalletTransactionId))) return;
    try {
      const ledgerResult = await tx.insert(walletTransactions).values({ walletId: (await tx.select({ id: wallets.id }).from(wallets).where(eq(wallets.userId, current.userId)).limit(1))[0]?.id ?? 0, userId: current.userId, type: "refund", direction: "credit", status: "completed", amountKobo: current.totalDebitKobo, balanceAfterKobo: 0, reference: `WDR-RESTORE-${current.reference}`, idempotencyKey: withdrawalRestoreIdempotencyKey(current.reference), narration: `Wallet withdrawal ${nextStatus} restoration` }).returning({ id: walletTransactions.id });
      const restoreId = asInsertId(ledgerResult);
      const [wallet] = await tx.select().from(wallets).where(eq(wallets.userId, current.userId)).limit(1);
      if (!wallet || wallet.status !== "active") throw new BusinessRuleError("The wallet is unavailable for restoration.");
      const balanceResult = (await tx.execute(sql`UPDATE ${wallets} SET ${wallets.balanceKobo} = ${wallets.balanceKobo} + ${current.totalDebitKobo} WHERE ${wallets.id} = ${wallet.id}`)) as unknown as [{ affectedRows?: number }];
      if ((affectedRows(balanceResult) ?? 0) !== 1) throw new BusinessRuleError("The wallet restoration could not be applied.");
      const [updatedWallet] = await tx.select().from(wallets).where(eq(wallets.id, wallet.id)).limit(1);
      await tx.update(walletTransactions).set({ balanceAfterKobo: updatedWallet?.balanceKobo ?? current.totalDebitKobo }).where(eq(walletTransactions.id, restoreId));
      await tx.update(withdrawals).set({ status: nextStatus, providerStatus, restoreWalletTransactionId: restoreId, failedAt: nextStatus === "failed" ? new Date() : null, reversedAt: nextStatus === "reversed" ? new Date() : null, failureReason: `Paystack transfer ${providerStatus}` }).where(eq(withdrawals.id, current.id));
      await tx.insert(withdrawalAuditLogs).values({ withdrawalId: current.id, actorUserId: null, action: "wallet_restored", fromStatus: current.status, toStatus: nextStatus, details: JSON.stringify({ restoreWalletTransactionId: restoreId, restoredKobo: current.totalDebitKobo }) });
    } catch (error) {
      if (error instanceof Error && /Duplicate entry|duplicate key/i.test(error.message)) return;
      throw error;
    }
  });
}

export async function processPaystackTransferWebhook(input: { rawBody: Buffer; eventFingerprint: string }) {
  const event = JSON.parse(input.rawBody.toString("utf8")) as { event?: string; data?: Record<string, unknown> };
  if (!["transfer.success", "transfer.failed", "transfer.reversed"].includes(event.event ?? "")) return { accepted: true, handled: false };
  const data = event.data ?? {};
  const reference = typeof data.reference === "string" ? data.reference : "";
  if (!reference) throw new BusinessRuleError("Transfer webhook reference is missing.");
  const recipient = typeof data.recipient === "object" && data.recipient ? data.recipient as Record<string, unknown> : undefined;
  const webhookTransfer: PaystackTransfer = { id: String(data.id ?? ""), transferCode: String(data.transfer_code ?? ""), reference, amountKobo: Number(data.amount ?? 0), currency: String(data.currency ?? ""), status: String(data.status ?? event.event?.replace("transfer.", "") ?? ""), recipientCode: String(recipient?.recipient_code ?? data.recipient_code ?? ""), payload: input.rawBody.toString("utf8") };
  const db = requireDb(await getDb());
  try {
    await db.insert(withdrawalProviderEvents).values({ providerReference: reference, eventType: event.event!, eventFingerprint: input.eventFingerprint, payload: input.rawBody.toString("utf8"), processed: false });
  } catch (error) {
    if (error instanceof Error && /Duplicate entry|duplicate key/i.test(error.message)) return { accepted: true, handled: false, duplicate: true };
    throw error;
  }
  const [withdrawal] = await db.select().from(withdrawals).where(eq(withdrawals.reference, reference)).limit(1);
  if (!withdrawal) return { accepted: true, handled: false };
  if (!webhookTransfer.amountKobo || !webhookTransfer.currency || !webhookTransfer.status) throw new BusinessRuleError("Transfer webhook payload is incomplete.");
  const verifiedTransfer = await verifyPaystackTransfer(reference);
  await applyPaystackTransferStatus(verifiedTransfer);
  await db.update(withdrawalProviderEvents).set({ withdrawalId: withdrawal.id, processed: true, processedAt: new Date() }).where(eq(withdrawalProviderEvents.eventFingerprint, input.eventFingerprint));
  return { accepted: true, handled: true, duplicate: false };
}

export async function listCustomerWithdrawals(userId: number) {
  const db = requireDb(await getDb());
  return db.select({ id: withdrawals.id, reference: withdrawals.reference, amountKobo: withdrawals.amountKobo, feeKobo: withdrawals.feeKobo, totalDebitKobo: withdrawals.totalDebitKobo, status: withdrawals.status, providerStatus: withdrawals.providerStatus, createdAt: withdrawals.createdAt, paidAt: withdrawals.paidAt, failedAt: withdrawals.failedAt, reversedAt: withdrawals.reversedAt, bankName: withdrawalRecipients.bankName, accountName: withdrawalRecipients.accountName, accountNumberLast4: withdrawalRecipients.accountNumberLast4 }).from(withdrawals).innerJoin(withdrawalRecipients, eq(withdrawals.recipientId, withdrawalRecipients.id)).where(eq(withdrawals.userId, userId)).orderBy(desc(withdrawals.createdAt));
}

export async function listAdminWithdrawals() {
  const db = requireDb(await getDb());
  return db.select({ id: withdrawals.id, userId: withdrawals.userId, reference: withdrawals.reference, amountKobo: withdrawals.amountKobo, feeKobo: withdrawals.feeKobo, totalDebitKobo: withdrawals.totalDebitKobo, status: withdrawals.status, providerStatus: withdrawals.providerStatus, providerTransferCode: withdrawals.providerTransferCode, approvedByUserId: withdrawals.approvedByUserId, approvedAt: withdrawals.approvedAt, createdAt: withdrawals.createdAt, bankName: withdrawalRecipients.bankName, accountName: withdrawalRecipients.accountName, accountNumberLast4: withdrawalRecipients.accountNumberLast4, customerName: users.name }).from(withdrawals).innerJoin(withdrawalRecipients, eq(withdrawals.recipientId, withdrawalRecipients.id)).innerJoin(users, eq(withdrawals.userId, users.id)).orderBy(desc(withdrawals.createdAt));
}

export async function listWithdrawalAudit(withdrawalId: number, userId?: number) {
  const db = requireDb(await getDb());
  const filters = userId === undefined ? eq(withdrawalAuditLogs.withdrawalId, withdrawalId) : and(eq(withdrawalAuditLogs.withdrawalId, withdrawalId), eq(withdrawals.userId, userId));
  return db.select({ audit: withdrawalAuditLogs, withdrawal: withdrawals }).from(withdrawalAuditLogs).innerJoin(withdrawals, eq(withdrawalAuditLogs.withdrawalId, withdrawals.id)).where(filters).orderBy(desc(withdrawalAuditLogs.createdAt));
}
