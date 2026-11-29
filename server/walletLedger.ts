import { insertedId, affectedRows } from "./postgresCompat";
import { and, desc, eq, or, sql } from "drizzle-orm";
import {
  profiles,
  walletBalanceBuckets,
  walletBucketTransactions,
  walletInternalTransfers,
  wallets,
} from "../drizzle/schema";
import { createReference, normalizeNigerianPhone } from "./domain";
import { BusinessRuleError, getDb } from "./db";

function ensureDatabase<T>(db: T | null): T {
  if (!db) throw new BusinessRuleError("The database is not available.");
  return db;
}

export async function getSourceSeparatedWalletSummary(userId: number) {
  const db = ensureDatabase(await getDb());
  const [buckets, legacyWallet] = await Promise.all([
    db.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.userId, userId)),
    db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1),
  ]);

  const monnify = buckets.find(bucket => bucket.source === "monnify");
  const userTransfer = buckets.find(bucket => bucket.source === "user_transfer");
  const monnifyBalanceKobo = monnify?.balanceKobo ?? 0;
  const userTransferBalanceKobo = userTransfer?.balanceKobo ?? 0;

  return {
    sourceSeparatedEnabled: buckets.length > 0,
    monnifyBalanceKobo,
    userTransferBalanceKobo,
    sourceSeparatedTotalKobo: monnifyBalanceKobo + userTransferBalanceKobo,
    legacyWalletBalanceKobo: legacyWallet[0]?.balanceKobo ?? 0,
    legacyWalletStatus: legacyWallet[0]?.status ?? "unavailable",
  } as const;
}

type InternalTransferInput = {
  senderUserId: number;
  recipientPhoneNumber: string;
  amountKobo: number;
  idempotencyKey: string;
};

export async function findInternalWalletRecipient(input: { senderUserId: number; phoneNumber: string }) {
  const phoneNumber = normalizeNigerianPhone(input.phoneNumber);
  if (!phoneNumber) return { found: false, sameAccount: false, fullName: null, phoneNumber: null } as const;
  const db = ensureDatabase(await getDb());
  const [profile] = await db.select({ userId: profiles.userId, fullName: profiles.fullName, phoneNumber: profiles.phoneNumber }).from(profiles).where(eq(profiles.phoneNumber, phoneNumber)).limit(1);
  if (!profile) return { found: false, sameAccount: false, fullName: null, phoneNumber } as const;
  return { found: true, sameAccount: profile.userId === input.senderUserId, fullName: profile.fullName || "HAMEEL DATA customer", phoneNumber: profile.phoneNumber } as const;
}

export async function listCustomerWalletTransfers(userId: number) {
  const db = ensureDatabase(await getDb());
  return db
    .select({
      id: walletBucketTransactions.id,
      source: walletBucketTransactions.source,
      type: walletBucketTransactions.type,
      direction: walletBucketTransactions.direction,
      status: walletBucketTransactions.status,
      amountKobo: walletBucketTransactions.amountKobo,
      balanceAfterKobo: walletBucketTransactions.balanceAfterKobo,
      reference: walletBucketTransactions.reference,
      narration: walletBucketTransactions.narration,
      relatedUserId: walletBucketTransactions.relatedUserId,
      relatedFullName: profiles.fullName,
      relatedPhoneNumber: profiles.phoneNumber,
      createdAt: walletBucketTransactions.createdAt,
    })
    .from(walletBucketTransactions)
    .leftJoin(profiles, eq(profiles.userId, walletBucketTransactions.relatedUserId))
    .where(and(
      eq(walletBucketTransactions.userId, userId),
      or(
        eq(walletBucketTransactions.type, "transfer_in"),
        eq(walletBucketTransactions.type, "transfer_out"),
        eq(walletBucketTransactions.type, "funding"),
      ),
    ))
    .orderBy(desc(walletBucketTransactions.createdAt));
}

/**
 * Transfers only from the HAMEEL DATA user-transfer bucket. Monnify funds are
 * intentionally excluded from this path because they are buy-only funds.
 */
export async function createInternalWalletTransfer(input: InternalTransferInput) {
  if (!Number.isSafeInteger(input.amountKobo) || input.amountKobo <= 0) {
    throw new BusinessRuleError("Enter a valid transfer amount.");
  }
  if (input.idempotencyKey.length < 12) {
    throw new BusinessRuleError("The transfer request could not be secured.");
  }

  const recipientPhoneNumber = normalizeNigerianPhone(input.recipientPhoneNumber);
  if (!recipientPhoneNumber) throw new BusinessRuleError("Enter a valid Nigerian recipient number.");

  const db = ensureDatabase(await getDb());
  const [existing] = await db
    .select()
    .from(walletInternalTransfers)
    .where(eq(walletInternalTransfers.idempotencyKey, input.idempotencyKey))
    .limit(1);
  if (existing) return { transfer: existing, created: false } as const;

  let transferId = 0;
  await db.transaction(async tx => {
    const [recipientProfile] = await tx
      .select()
      .from(profiles)
      .where(eq(profiles.phoneNumber, recipientPhoneNumber))
      .limit(1);
    if (!recipientProfile) throw new BusinessRuleError("The recipient HAMEEL DATA account was not found.");
    if (recipientProfile.userId === input.senderUserId) throw new BusinessRuleError("You cannot transfer to the same account.");

    const [senderBucket] = await tx
      .select()
      .from(walletBalanceBuckets)
      .where(and(eq(walletBalanceBuckets.userId, input.senderUserId), eq(walletBalanceBuckets.source, "user_transfer")))
      .limit(1);
    const [recipientBucket] = await tx
      .select()
      .from(walletBalanceBuckets)
      .where(and(eq(walletBalanceBuckets.userId, recipientProfile.userId), eq(walletBalanceBuckets.source, "user_transfer")))
      .limit(1);

    if (!senderBucket || senderBucket.status !== "active") throw new BusinessRuleError("Your HAMEEL DATA Wallet is not enabled for transfers yet.");
    if (!recipientBucket || recipientBucket.status !== "active") throw new BusinessRuleError("The recipient HAMEEL DATA Wallet is not enabled yet.");

    const debitResult = (await tx.execute(sql`
      UPDATE ${walletBalanceBuckets}
      SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} - ${input.amountKobo}
      WHERE ${walletBalanceBuckets.id} = ${senderBucket.id}
        AND ${walletBalanceBuckets.status} = 'active'
        AND ${walletBalanceBuckets.balanceKobo} >= ${input.amountKobo}
    `)) as unknown as [{ affectedRows?: number }];
    if ((affectedRows(debitResult) ?? 0) !== 1) throw new BusinessRuleError("Insufficient HAMEEL DATA Wallet balance.");

    await tx.execute(sql`
      UPDATE ${walletBalanceBuckets}
      SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} + ${input.amountKobo}
      WHERE ${walletBalanceBuckets.id} = ${recipientBucket.id}
        AND ${walletBalanceBuckets.status} = 'active'
    `);

    const [senderAfter] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, senderBucket.id)).limit(1);
    const [recipientAfter] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, recipientBucket.id)).limit(1);
    if (!senderAfter || !recipientAfter) throw new BusinessRuleError("The wallet balances could not be refreshed.");

    const transferReference = createReference("TRF");
    const transferResult = await tx.insert(walletInternalTransfers).values({
      senderUserId: input.senderUserId,
      recipientUserId: recipientProfile.userId,
      reference: transferReference,
      idempotencyKey: input.idempotencyKey,
      amountKobo: input.amountKobo,
      status: "pending",
    }).returning({ id: walletInternalTransfers.id });
    transferId = Number(insertedId(transferResult));

    const debitTransaction = await tx.insert(walletBucketTransactions).values({
      bucketId: senderBucket.id,
      userId: input.senderUserId,
      source: "user_transfer",
      type: "transfer_out",
      direction: "debit",
      status: "completed",
      amountKobo: input.amountKobo,
      balanceAfterKobo: senderAfter.balanceKobo,
      reference: createReference("WBT"),
      idempotencyKey: `${input.idempotencyKey}:out`,
      narration: `Transfer to ${recipientPhoneNumber}`,
      relatedUserId: recipientProfile.userId,
    }).returning({ id: walletBucketTransactions.id });
    const creditTransaction = await tx.insert(walletBucketTransactions).values({
      bucketId: recipientBucket.id,
      userId: recipientProfile.userId,
      source: "user_transfer",
      type: "transfer_in",
      direction: "credit",
      status: "completed",
      amountKobo: input.amountKobo,
      balanceAfterKobo: recipientAfter.balanceKobo,
      reference: createReference("WBT"),
      idempotencyKey: `${input.idempotencyKey}:in`,
      narration: `Transfer from HAMEEL DATA user ${input.senderUserId}`,
      relatedUserId: input.senderUserId,
    }).returning({ id: walletBucketTransactions.id });

    const senderTransactionId = Number(insertedId(debitTransaction));
    const recipientTransactionId = Number(insertedId(creditTransaction));
    await tx
      .update(walletInternalTransfers)
      .set({ status: "completed", senderTransactionId, recipientTransactionId, completedAt: new Date() })
      .where(eq(walletInternalTransfers.id, transferId));
  });

  const [transfer] = await db.select().from(walletInternalTransfers).where(eq(walletInternalTransfers.id, transferId)).limit(1);
  if (!transfer) throw new BusinessRuleError("The transfer could not be located after completion.");
  return { transfer, created: true } as const;
}
