import { insertedId, affectedRows } from "./postgresCompat";
import { and, desc, eq, sql } from "drizzle-orm";
import { profiles, users, walletBalanceBuckets, walletBucketTransactions, walletFundingRequests } from "../drizzle/schema";
import { BusinessRuleError, getDb } from "./db";
import { createReference, normalizeNigerianPhone } from "./domain";
import { storagePut } from "./storage";
import { notifyAdminsOfNewReceipt } from "./adminNotifications";

function dbOrThrow<T>(db: T | null): T {
  if (!db) throw new BusinessRuleError("The database is not available.");
  return db;
}

function decodeReceipt(dataUrl: string): { bytes: Buffer; contentType: string; extension: string } {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp)|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) throw new BusinessRuleError("Upload a PNG, JPG, WEBP, or PDF receipt.");
  const bytes = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  if (bytes.length < 100 || bytes.length > 5_000_000) throw new BusinessRuleError("Receipt must be between 100 bytes and 5MB.");
  const contentType = match[1] === "image/jpg" ? "image/jpeg" : match[1];
  return { bytes, contentType, extension: contentType === "application/pdf" ? "pdf" : contentType.split("/")[1] };
}

async function ensureBucket(tx: any, userId: number) {
  const [existing] = await tx.select().from(walletBalanceBuckets).where(and(eq(walletBalanceBuckets.userId, userId), eq(walletBalanceBuckets.source, "user_transfer"))).limit(1);
  if (existing) return existing;
  await tx.insert(walletBalanceBuckets).values({ userId, source: "user_transfer", balanceKobo: 0, status: "active" });
  const [created] = await tx.select().from(walletBalanceBuckets).where(and(eq(walletBalanceBuckets.userId, userId), eq(walletBalanceBuckets.source, "user_transfer"))).limit(1);
  if (!created) throw new BusinessRuleError("The HAMEEL DATA Wallet bucket could not be created.");
  return created;
}

export async function submitReceiptFunding(input: { userId: number; amountKobo: number; transferReference: string; receiptDataUrl: string; idempotencyKey: string }) {
  if (!Number.isSafeInteger(input.amountKobo) || input.amountKobo < 100) throw new BusinessRuleError("Enter a valid funding amount.");
  const reference = input.transferReference.trim();
  if (reference.length < 4 || reference.length > 120) throw new BusinessRuleError("Enter the transfer reference shown by your bank or wallet.");
  const decoded = decodeReceipt(input.receiptDataUrl);
  const db = dbOrThrow(await getDb());
  const [existing] = await db.select().from(walletFundingRequests).where(eq(walletFundingRequests.idempotencyKey, input.idempotencyKey)).limit(1);
  if (existing) return { request: existing, created: false } as const;
  const upload = await storagePut(`wallet-receipts/${input.userId}/${createReference("RCT")}.${decoded.extension}`, decoded.bytes, decoded.contentType);
  const result = await db.insert(walletFundingRequests).values({ userId: input.userId, method: "receipt_upload", amountKobo: input.amountKobo, transferReference: reference, receiptKey: upload.key, receiptUrl: upload.url, idempotencyKey: input.idempotencyKey, status: "pending" }).returning({ id: walletFundingRequests.id });
  const id = Number(insertedId(result));
  const [request] = await db.select().from(walletFundingRequests).where(eq(walletFundingRequests.id, id)).limit(1);
  if (!request) throw new BusinessRuleError("The receipt request could not be created.");
  const [customer] = await db.select({ fullName: profiles.fullName, phoneNumber: profiles.phoneNumber }).from(profiles).where(eq(profiles.userId, input.userId)).limit(1);
  void notifyAdminsOfNewReceipt({ requestId: request.id, amountKobo: request.amountKobo, customerName: customer?.fullName, customerPhoneNumber: customer?.phoneNumber, transferReference: request.transferReference ?? reference });
  return { request, created: true } as const;
}

export async function createAgentFundingRequest(input: { adminUserId: number; recipientPhoneNumber: string; amountKobo: number; agentUserId: number; idempotencyKey: string }) {
  if (!Number.isSafeInteger(input.amountKobo) || input.amountKobo < 100) throw new BusinessRuleError("Enter a valid funding amount.");
  const phone = normalizeNigerianPhone(input.recipientPhoneNumber);
  if (!phone) throw new BusinessRuleError("Enter a valid Nigerian customer phone number.");
  const db = dbOrThrow(await getDb());
  const [profile] = await db.select().from(profiles).where(eq(profiles.phoneNumber, phone)).limit(1);
  if (!profile) throw new BusinessRuleError("The recipient HAMEEL DATA account was not found.");
  const [agent] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, input.agentUserId)).limit(1);
  if (!agent) throw new BusinessRuleError("The agent account was not found.");
  const [existing] = await db.select().from(walletFundingRequests).where(eq(walletFundingRequests.idempotencyKey, input.idempotencyKey)).limit(1);
  if (existing) return { request: existing, created: false } as const;
  const result = await db.insert(walletFundingRequests).values({ userId: profile.userId, method: "agent_transfer", amountKobo: input.amountKobo, recipientPhoneNumber: phone, agentUserId: input.agentUserId, idempotencyKey: input.idempotencyKey, status: "pending", adminNotes: `Agent funding request created by admin ${input.adminUserId}.` }).returning({ id: walletFundingRequests.id });
  const id = Number(insertedId(result));
  const [request] = await db.select().from(walletFundingRequests).where(eq(walletFundingRequests.id, id)).limit(1);
  if (!request) throw new BusinessRuleError("The agent funding request could not be created.");
  return { request, created: true } as const;
}

export async function creditCustomerWalletByAdmin(input: { adminUserId: number; recipientPhoneNumber: string; amountKobo: number; reason: string; idempotencyKey: string }) {
  if (!Number.isSafeInteger(input.amountKobo) || input.amountKobo <= 0) throw new BusinessRuleError("Enter a valid wallet credit amount.");
  const phone = normalizeNigerianPhone(input.recipientPhoneNumber);
  if (!phone) throw new BusinessRuleError("Enter a valid Nigerian customer phone number.");
  const reason = input.reason.trim();
  if (reason.length < 5) throw new BusinessRuleError("Add a clear reason for this wallet credit.");
  const db = dbOrThrow(await getDb());
  const [existing] = await db.select().from(walletBucketTransactions).where(eq(walletBucketTransactions.idempotencyKey, input.idempotencyKey)).limit(1);
  if (existing) return { transaction: existing, created: false } as const;
  let transactionId = 0;
  await db.transaction(async tx => {
    const [duplicate] = await tx.select().from(walletBucketTransactions).where(eq(walletBucketTransactions.idempotencyKey, input.idempotencyKey)).limit(1);
    if (duplicate) { transactionId = duplicate.id; return; }
    const [profile] = await tx.select().from(profiles).where(eq(profiles.phoneNumber, phone)).limit(1);
    if (!profile) throw new BusinessRuleError("The recipient HAMEEL DATA account was not found.");
    const targetBucket = await ensureBucket(tx, profile.userId);
    await tx.execute(sql`UPDATE ${walletBalanceBuckets} SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} + ${input.amountKobo} WHERE ${walletBalanceBuckets.id} = ${targetBucket.id} AND ${walletBalanceBuckets.status} = 'active'`);
    const [targetAfter] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, targetBucket.id)).limit(1);
    if (!targetAfter) throw new BusinessRuleError("The customer wallet could not be refreshed.");
    const result = await tx.insert(walletBucketTransactions).values({ bucketId: targetBucket.id, userId: profile.userId, source: "user_transfer", type: "funding", direction: "credit", amountKobo: input.amountKobo, balanceAfterKobo: targetAfter.balanceKobo, reference: createReference("ADM"), idempotencyKey: input.idempotencyKey, narration: `Admin wallet credit: ${reason}`, relatedUserId: input.adminUserId }).returning({ id: walletBucketTransactions.id });
    transactionId = Number(insertedId(result));
  });
  const [transaction] = await db.select().from(walletBucketTransactions).where(eq(walletBucketTransactions.id, transactionId)).limit(1);
  if (!transaction) throw new BusinessRuleError("The wallet credit could not be located after completion.");
  return { transaction, created: true } as const;
}

export async function listCustomerFundingRequests(userId: number) {
  const db = dbOrThrow(await getDb());
  return db.select().from(walletFundingRequests).where(eq(walletFundingRequests.userId, userId)).orderBy(desc(walletFundingRequests.createdAt)).limit(50);
}

export async function listPendingFundingRequests() {
  const db = dbOrThrow(await getDb());
  const rows = await db.select({
    request: walletFundingRequests,
    customerName: profiles.fullName,
    customerPhoneNumber: profiles.phoneNumber,
  }).from(walletFundingRequests)
    .leftJoin(profiles, eq(profiles.userId, walletFundingRequests.userId))
    .where(eq(walletFundingRequests.status, "pending"))
    .orderBy(walletFundingRequests.createdAt)
    .limit(100);
  return rows.map(({ request, customerName, customerPhoneNumber }) => ({ ...request, customerName, customerPhoneNumber }));
}

export async function reviewFundingRequest(input: { requestId: number; reviewerUserId: number; decision: "approved" | "rejected"; adminNotes: string }) {
  const db = dbOrThrow(await getDb());
  if (input.adminNotes.trim().length < 10) throw new BusinessRuleError("Add a clear review note before deciding.");
  let result: any;
  await db.transaction(async tx => {
    const claim = (await tx.execute(sql`
      UPDATE ${walletFundingRequests}
      SET ${walletFundingRequests.status} = ${input.decision},
          ${walletFundingRequests.reviewedByUserId} = ${input.reviewerUserId},
          ${walletFundingRequests.reviewedAt} = NOW(),
          ${walletFundingRequests.adminNotes} = ${input.adminNotes.trim()}
      WHERE ${walletFundingRequests.id} = ${input.requestId}
        AND ${walletFundingRequests.status} = 'pending'
    `)) as unknown as [{ affectedRows?: number }];
    if ((affectedRows(claim) ?? 0) !== 1) {
      const [found] = await tx.select({ id: walletFundingRequests.id }).from(walletFundingRequests).where(eq(walletFundingRequests.id, input.requestId)).limit(1);
      if (!found) throw new BusinessRuleError("Funding request not found.");
      throw new BusinessRuleError("This funding request has already been reviewed.");
    }
    const [request] = await tx.select().from(walletFundingRequests).where(eq(walletFundingRequests.id, input.requestId)).limit(1);
    if (!request) throw new BusinessRuleError("Funding request could not be refreshed after claim.");
    if (input.decision === "rejected") {
      result = { status: "rejected", requestId: request.id };
      return;
    }
    const targetBucket = await ensureBucket(tx, request.userId);
    if (request.method === "agent_transfer") {
      if (!request.agentUserId) throw new BusinessRuleError("Agent funding request has no agent account.");
      const agentBucket = await ensureBucket(tx, request.agentUserId);
      const debit = (await tx.execute(sql`UPDATE ${walletBalanceBuckets} SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} - ${request.amountKobo} WHERE ${walletBalanceBuckets.id} = ${agentBucket.id} AND ${walletBalanceBuckets.status} = 'active' AND ${walletBalanceBuckets.balanceKobo} >= ${request.amountKobo}`)) as unknown as [{ affectedRows?: number }];
      if ((affectedRows(debit) ?? 0) !== 1) throw new BusinessRuleError("The agent HAMEEL DATA Wallet has insufficient balance.");
      await tx.execute(sql`UPDATE ${walletBalanceBuckets} SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} + ${request.amountKobo} WHERE ${walletBalanceBuckets.id} = ${targetBucket.id} AND ${walletBalanceBuckets.status} = 'active'`);
      const [agentAfter] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, agentBucket.id)).limit(1);
      const [targetAfter] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, targetBucket.id)).limit(1);
      await tx.insert(walletBucketTransactions).values({ bucketId: agentBucket.id, userId: request.agentUserId, source: "user_transfer", type: "transfer_out", direction: "debit", amountKobo: request.amountKobo, balanceAfterKobo: agentAfter?.balanceKobo ?? 0, reference: createReference("AGT"), idempotencyKey: `funding:${request.id}:agent:out`, narration: `Agent funding for request ${request.id}`, relatedUserId: request.userId });
      await tx.insert(walletBucketTransactions).values({ bucketId: targetBucket.id, userId: request.userId, source: "user_transfer", type: "funding", direction: "credit", amountKobo: request.amountKobo, balanceAfterKobo: targetAfter?.balanceKobo ?? 0, reference: createReference("AGT"), idempotencyKey: `funding:${request.id}:customer:in`, narration: `Agent funding approved for request ${request.id}`, relatedUserId: request.agentUserId });
    } else {
      await tx.execute(sql`UPDATE ${walletBalanceBuckets} SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} + ${request.amountKobo} WHERE ${walletBalanceBuckets.id} = ${targetBucket.id} AND ${walletBalanceBuckets.status} = 'active'`);
      const [targetAfter] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, targetBucket.id)).limit(1);
      await tx.insert(walletBucketTransactions).values({ bucketId: targetBucket.id, userId: request.userId, source: "user_transfer", type: "funding", direction: "credit", amountKobo: request.amountKobo, balanceAfterKobo: targetAfter?.balanceKobo ?? 0, reference: createReference("RCT"), idempotencyKey: `funding:${request.id}:receipt:in`, narration: `Receipt funding approved for request ${request.id}` });
    }
    result = { status: "approved", requestId: request.id };
  });
  return result;
}
