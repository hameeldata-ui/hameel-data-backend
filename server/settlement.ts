import { and, desc, eq, sql } from "drizzle-orm";
import { settlementTransactions, settlementWallets, settlementWithdrawals } from "../drizzle/schema";

/** Transaction-shaped database handle supplied by the caller's existing Drizzle transaction. */
export type SettlementTx = any;

export function settlementCreditIdempotencyKey(scope: "wallet" | "paystack", paymentKey: string) {
  return `settlement-${scope}:${paymentKey}`;
}

export function canAuthorizeFulfillmentAfterSettlement(paymentStatus: "pending" | "verified" | "failed" | "reversed", settlementCreditCreated: boolean) {
  return paymentStatus === "verified" && settlementCreditCreated;
}

export function settlementWithdrawalIsCovered(balanceKobo: number, amountKobo: number) {
  return Number.isInteger(balanceKobo) && Number.isInteger(amountKobo) && amountKobo > 0 && balanceKobo >= amountKobo;
}

export type SettlementLedgerInput = {
  amountKobo: number;
  reference: string;
  idempotencyKey: string;
  narration: string;
  relatedPaymentId?: number | null;
  relatedOrderId?: number | null;
};

function asInsertId(result: unknown): number {
  return Number((result as [{ insertId: number }])[0]?.insertId ?? 0);
}

function newSettlementReference(prefix: string) {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, 28)}`;
}

async function ensureSettlementWalletTx(tx: SettlementTx) {
  const [existing] = await tx.select().from(settlementWallets).limit(1);
  if (existing) return existing;
  try {
    await tx.insert(settlementWallets).values({ id: 1, balanceKobo: 0, status: "active" });
  } catch (error) {
    if (!/Duplicate entry|duplicate key/i.test(error instanceof Error ? error.message : String(error))) throw error;
  }
  const [created] = await tx.select().from(settlementWallets).where(eq(settlementWallets.id, 1)).limit(1);
  if (!created) throw new Error("The Settlement Wallet could not be initialized.");
  return created;
}

export async function creditSettlementWalletTx(tx: SettlementTx, input: SettlementLedgerInput) {
  if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) throw new Error("Settlement Wallet credit must be a positive integer amount.");
  const [existing] = await tx.select().from(settlementTransactions).where(eq(settlementTransactions.idempotencyKey, input.idempotencyKey)).limit(1);
  if (existing) return { transaction: existing, created: false };

  const wallet = await ensureSettlementWalletTx(tx);
  if (wallet.status !== "active") throw new Error("The Settlement Wallet is unavailable.");
  await tx.execute(sql`UPDATE ${settlementWallets} SET ${settlementWallets.balanceKobo} = ${settlementWallets.balanceKobo} + ${input.amountKobo} WHERE ${settlementWallets.id} = ${wallet.id} AND ${settlementWallets.status} = 'active'`);
  const [updatedWallet] = await tx.select().from(settlementWallets).where(eq(settlementWallets.id, wallet.id)).limit(1);
  if (!updatedWallet) throw new Error("The Settlement Wallet could not be refreshed.");
  const result = await tx.insert(settlementTransactions).values({
    settlementWalletId: wallet.id,
    type: "credit",
    direction: "credit",
    status: "completed",
    amountKobo: input.amountKobo,
    balanceAfterKobo: updatedWallet.balanceKobo,
    reference: input.reference,
    idempotencyKey: input.idempotencyKey,
    narration: input.narration,
    relatedPaymentId: input.relatedPaymentId ?? null,
    relatedOrderId: input.relatedOrderId ?? null,
  });
  const id = asInsertId(result);
  const [transaction] = await tx.select().from(settlementTransactions).where(eq(settlementTransactions.id, id)).limit(1);
  if (!transaction) throw new Error("The Settlement Wallet credit could not be persisted.");
  return { transaction, created: true };
}

export async function debitSettlementWalletTx(tx: SettlementTx, input: SettlementLedgerInput) {
  if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) throw new Error("Settlement Wallet debit must be a positive integer amount.");
  const [existing] = await tx.select().from(settlementTransactions).where(eq(settlementTransactions.idempotencyKey, input.idempotencyKey)).limit(1);
  if (existing) return { transaction: existing, created: false };

  const wallet = await ensureSettlementWalletTx(tx);
  if (wallet.status !== "active") throw new Error("The Settlement Wallet is unavailable.");
  const result = (await tx.execute(sql`UPDATE ${settlementWallets} SET ${settlementWallets.balanceKobo} = ${settlementWallets.balanceKobo} - ${input.amountKobo} WHERE ${settlementWallets.id} = ${wallet.id} AND ${settlementWallets.status} = 'active' AND ${settlementWallets.balanceKobo} >= ${input.amountKobo}`)) as unknown as [{ affectedRows?: number }];
  if ((result[0]?.affectedRows ?? 0) !== 1) throw new Error("Insufficient Settlement Wallet balance.");
  const [updatedWallet] = await tx.select().from(settlementWallets).where(eq(settlementWallets.id, wallet.id)).limit(1);
  if (!updatedWallet) throw new Error("The Settlement Wallet could not be refreshed.");
  const ledgerResult = await tx.insert(settlementTransactions).values({
    settlementWalletId: wallet.id,
    type: "debit",
    direction: "debit",
    status: "completed",
    amountKobo: input.amountKobo,
    balanceAfterKobo: updatedWallet.balanceKobo,
    reference: input.reference,
    idempotencyKey: input.idempotencyKey,
    narration: input.narration,
    relatedPaymentId: input.relatedPaymentId ?? null,
    relatedOrderId: input.relatedOrderId ?? null,
  });
  const id = asInsertId(ledgerResult);
  const [transaction] = await tx.select().from(settlementTransactions).where(eq(settlementTransactions.id, id)).limit(1);
  if (!transaction) throw new Error("The Settlement Wallet debit could not be persisted.");
  return { transaction, created: true };
}

export async function getSettlementWallet(db: any) {
  const [wallet] = await db.select().from(settlementWallets).limit(1);
  return wallet ?? null;
}

export async function listSettlementTransactions(db: any) {
  return db.select().from(settlementTransactions).orderBy(desc(settlementTransactions.createdAt), desc(settlementTransactions.id));
}

export async function listSettlementWithdrawals(db: any) {
  return db.select().from(settlementWithdrawals).orderBy(desc(settlementWithdrawals.createdAt), desc(settlementWithdrawals.id));
}

export async function createSettlementWithdrawal(db: any, input: { requestedByUserId: number; amountKobo: number; idempotencyKey: string }) {
  if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) throw new Error("Settlement withdrawal must be a positive integer amount.");
  const key = input.idempotencyKey.trim();
  if (key.length < 12) throw new Error("The Settlement withdrawal request could not be secured.");
  const [existing] = await db.select().from(settlementWithdrawals).where(eq(settlementWithdrawals.idempotencyKey, key)).limit(1);
  if (existing) return { withdrawal: existing, created: false };
  const reference = newSettlementReference("SETTLE-WD");
  try {
    await db.insert(settlementWithdrawals).values({ requestedByUserId: input.requestedByUserId, reference, idempotencyKey: key, amountKobo: input.amountKobo, status: "pending" });
  } catch (error) {
    const [duplicate] = await db.select().from(settlementWithdrawals).where(eq(settlementWithdrawals.idempotencyKey, key)).limit(1);
    if (duplicate) return { withdrawal: duplicate, created: false };
    throw error;
  }
  const [withdrawal] = await db.select().from(settlementWithdrawals).where(eq(settlementWithdrawals.reference, reference)).limit(1);
  if (!withdrawal) throw new Error("The Settlement withdrawal request could not be loaded.");
  return { withdrawal, created: true };
}

export async function approveSettlementWithdrawal(db: any, reference: string, adminUserId: number) {
  let result: any;
  await db.transaction(async (tx: SettlementTx) => {
    const [withdrawal] = await tx.select().from(settlementWithdrawals).where(eq(settlementWithdrawals.reference, reference)).limit(1);
    if (!withdrawal) throw new Error("Settlement withdrawal not found.");
    if (withdrawal.status !== "pending") {
      result = withdrawal;
      return;
    }
    const debit = await debitSettlementWalletTx(tx, {
      amountKobo: withdrawal.amountKobo,
      reference: `SETTLE-DEBIT-${withdrawal.reference}`,
      idempotencyKey: `settlement-withdrawal-debit:${withdrawal.reference}`,
      narration: `Settlement Wallet withdrawal ${withdrawal.reference}`,
    });
    await tx.update(settlementWithdrawals).set({ status: "paid", approvedByUserId: adminUserId, approvedAt: new Date(), completedAt: new Date(), settlementTransactionId: debit.transaction.id }).where(and(eq(settlementWithdrawals.id, withdrawal.id), eq(settlementWithdrawals.status, "pending")));
    const [updated] = await tx.select().from(settlementWithdrawals).where(eq(settlementWithdrawals.id, withdrawal.id)).limit(1);
    result = updated;
  });
  return result;
}

export async function reverseSettlementWithdrawal(db: any, reference: string, adminUserId: number) {
  let result: any;
  await db.transaction(async (tx: SettlementTx) => {
    const [withdrawal] = await tx.select().from(settlementWithdrawals).where(eq(settlementWithdrawals.reference, reference)).limit(1);
    if (!withdrawal) throw new Error("Settlement withdrawal not found.");
    if (withdrawal.status === "reversed") {
      result = withdrawal;
      return;
    }
    if (withdrawal.status !== "paid") throw new Error("Only a paid Settlement withdrawal can be reversed.");
    const restoration = await creditSettlementWalletTx(tx, {
      amountKobo: withdrawal.amountKobo,
      reference: `SETTLE-RESTORE-${withdrawal.reference}`,
      idempotencyKey: `settlement-withdrawal-restore:${withdrawal.reference}`,
      narration: `Settlement Wallet reversal ${withdrawal.reference}`,
    });
    await tx.update(settlementWithdrawals).set({ status: "reversed", approvedByUserId: withdrawal.approvedByUserId ?? adminUserId, restorationSettlementTransactionId: restoration.transaction.id, failureReason: "Authorized reversal", completedAt: new Date() }).where(and(eq(settlementWithdrawals.id, withdrawal.id), eq(settlementWithdrawals.status, "paid")));
    const [updated] = await tx.select().from(settlementWithdrawals).where(eq(settlementWithdrawals.id, withdrawal.id)).limit(1);
    result = updated;
  });
  return result;
}
