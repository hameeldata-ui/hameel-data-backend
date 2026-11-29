import { insertedId, affectedRows } from "./postgresCompat";
import { and, desc, eq, like, or, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import { profiles, tiktokOrders, tiktokSettings, users, walletBalanceBuckets, walletBucketTransactions } from "../drizzle/schema";
import { BusinessRuleError, getDb } from "./db";
import { createReference } from "./domain";
import { calculateWalletTotalKobo } from "../shared/paymentFees";

export const TIKTOK_SERVICES = ["views", "likes", "followers", "liveFlowers"] as const;
export type TikTokService = (typeof TIKTOK_SERVICES)[number];
export const TIKTOK_STATUSES = ["pending", "in_progress", "completed", "cancelled"] as const;
export type TikTokStatus = (typeof TIKTOK_STATUSES)[number];

export const DEFAULT_TIKTOK_PRICES_KOBO: Record<TikTokService, number> = { views: 50000, likes: 100000, followers: 200000, liveFlowers: 150000 };
export const TIKTOK_LABELS: Record<TikTokService, string> = { views: "TikTok Views 1k", likes: "TikTok Likes 1k", followers: "TikTok Followers 1k", liveFlowers: "TikTok Live Flowers" };
export const TIKTOK_QUANTITIES: Record<TikTokService, string> = { views: "1,000 views", likes: "1,000 likes", followers: "1,000 followers", liveFlowers: "Live flowers" };

export async function listTikTokCatalog() {
  const db = await getDb();
  if (!db) throw new Error("The database is not available.");
  const rows = await db.select().from(tiktokSettings);
  const byService = new Map(rows.map(row => [row.service, row.priceKobo]));
  return TIKTOK_SERVICES.map(service => ({ service, label: TIKTOK_LABELS[service], quantity: TIKTOK_QUANTITIES[service], priceKobo: byService.get(service) ?? DEFAULT_TIKTOK_PRICES_KOBO[service], targetLabel: service === "followers" ? "TikTok username" : service === "liveFlowers" ? "TikTok Live link" : "TikTok video link" }));
}

export async function createTikTokOrder(input: { userId: number; service: TikTokService; target: string; idempotencyKey: string }) {
  const db = await getDb();
  if (!db) throw new Error("The database is not available.");
  const existing = await db.select().from(tiktokOrders).where(and(eq(tiktokOrders.userId, input.userId), eq(tiktokOrders.idempotencyKey, input.idempotencyKey))).limit(1);
  if (existing[0]) return existing[0];
  const item = (await listTikTokCatalog()).find(entry => entry.service === input.service);
  if (!item) throw new Error("That TikTok service is unavailable.");
  const reference = `TT-${nanoid(16).toUpperCase()}`;
  const totalKobo = calculateWalletTotalKobo(item.priceKobo);
  const walletIdempotencyKey = `tiktok-wallet:${createHash("sha256").update(input.idempotencyKey).digest("hex")}`;
  const merchantIdempotencyKey = `tiktok-merchant:${createHash("sha256").update(input.idempotencyKey).digest("hex")}`;
  try {
    await db.transaction(async tx => {
      const [customerWallet] = await tx.select().from(walletBalanceBuckets).where(and(eq(walletBalanceBuckets.userId, input.userId), eq(walletBalanceBuckets.source, "user_transfer"))).limit(1);
      if (!customerWallet || customerWallet.status !== "active") throw new BusinessRuleError("Your HAMEEL DATA Wallet is unavailable. Please fund your HAMEEL DATA Wallet.");
      const debitResult = await tx.execute(sql`
        UPDATE ${walletBalanceBuckets}
        SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} - ${totalKobo}
        WHERE ${walletBalanceBuckets.id} = ${customerWallet.id}
          AND ${walletBalanceBuckets.source} = 'user_transfer'
          AND ${walletBalanceBuckets.status} = 'active'
          AND ${walletBalanceBuckets.balanceKobo} >= ${totalKobo}
      `) as unknown as [{ affectedRows?: number }];
      if ((affectedRows(debitResult) ?? 0) !== 1) throw new BusinessRuleError("Insufficient HAMEEL DATA Wallet balance. Please fund your HAMEEL DATA Wallet.");
      const [updatedCustomerWallet] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, customerWallet.id)).limit(1);
      if (!updatedCustomerWallet) throw new BusinessRuleError("Your HAMEEL DATA Wallet could not be refreshed.");
      await tx.insert(walletBucketTransactions).values({ bucketId: customerWallet.id, userId: input.userId, source: "user_transfer", type: "purchase", direction: "debit", status: "completed", amountKobo: totalKobo, balanceAfterKobo: updatedCustomerWallet.balanceKobo, reference: createReference("WLT"), idempotencyKey: walletIdempotencyKey, narration: `TikTok ${TIKTOK_LABELS[input.service]} from HAMEEL DATA Wallet` });

      const [admin] = await tx.select({ id: users.id }).from(users).where(eq(users.role, "admin")).limit(1);
      if (!admin) throw new BusinessRuleError("The HAMEEL DATA admin wallet is unavailable.");
      const [adminWallet] = await tx.select().from(walletBalanceBuckets).where(and(eq(walletBalanceBuckets.userId, admin.id), eq(walletBalanceBuckets.source, "user_transfer"))).limit(1);
      if (!adminWallet || adminWallet.status !== "active") throw new BusinessRuleError("The HAMEEL DATA admin wallet is unavailable.");
      const [existingMerchantCredit] = await tx.select({ id: walletBucketTransactions.id }).from(walletBucketTransactions).where(eq(walletBucketTransactions.idempotencyKey, merchantIdempotencyKey)).limit(1);
      if (!existingMerchantCredit) {
        await tx.execute(sql`UPDATE ${walletBalanceBuckets} SET ${walletBalanceBuckets.balanceKobo} = ${walletBalanceBuckets.balanceKobo} + ${totalKobo} WHERE ${walletBalanceBuckets.id} = ${adminWallet.id} AND ${walletBalanceBuckets.source} = 'user_transfer' AND ${walletBalanceBuckets.status} = 'active'`);
        const [updatedAdminWallet] = await tx.select().from(walletBalanceBuckets).where(eq(walletBalanceBuckets.id, adminWallet.id)).limit(1);
        if (!updatedAdminWallet) throw new BusinessRuleError("The HAMEEL DATA admin wallet could not be refreshed.");
        await tx.insert(walletBucketTransactions).values({ bucketId: adminWallet.id, userId: admin.id, source: "user_transfer", type: "funding", direction: "credit", status: "completed", amountKobo: totalKobo, balanceAfterKobo: updatedAdminWallet.balanceKobo, reference: createReference("MER"), idempotencyKey: merchantIdempotencyKey, narration: `TikTok ${TIKTOK_LABELS[input.service]} sale received from customer`, relatedUserId: input.userId });
      }
      await tx.insert(tiktokOrders).values({ userId: input.userId, reference, idempotencyKey: input.idempotencyKey, service: input.service, target: input.target, priceKobo: item.priceKobo, status: "pending", adminNotes: null });
    });
  } catch (error) {
    const duplicate = await db.select().from(tiktokOrders).where(and(eq(tiktokOrders.userId, input.userId), eq(tiktokOrders.idempotencyKey, input.idempotencyKey))).limit(1);
    if (duplicate[0]) return duplicate[0];
    throw error;
  }
  const [created] = await db.select().from(tiktokOrders).where(eq(tiktokOrders.reference, reference)).limit(1);
  if (!created) throw new Error("The TikTok order could not be located after payment.");
  return created;
}

export async function listCustomerTikTokOrders(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("The database is not available.");
  return db.select().from(tiktokOrders).where(eq(tiktokOrders.userId, userId)).orderBy(desc(tiktokOrders.createdAt));
}

export async function getTikTokAdminOverview(input?: { search?: string; status?: TikTokStatus }) {
  const db = await getDb();
  if (!db) throw new Error("The database is not available.");
  const search = input?.search?.trim();
  const conditions = [ ...(input?.status ? [eq(tiktokOrders.status, input.status)] : []), ...(search ? [or(like(tiktokOrders.reference, `%${search}%`), like(tiktokOrders.target, `%${search}%`), like(users.name, `%${search}%`), like(profiles.fullName, `%${search}%`), like(profiles.phoneNumber, `%${search}%`))!] : []) ];
  const rows = await db.select({ order: tiktokOrders, customerName: profiles.fullName, customerPhone: profiles.phoneNumber, customerEmail: profiles.email }).from(tiktokOrders).leftJoin(users, eq(tiktokOrders.userId, users.id)).leftJoin(profiles, eq(tiktokOrders.userId, profiles.userId)).where(conditions.length ? and(...conditions) : undefined).orderBy(desc(tiktokOrders.createdAt));
  const orders = rows.map(row => ({ ...row.order, customerName: row.customerName || "Customer", customerPhone: row.customerPhone || "", customerEmail: row.customerEmail || "" }));
  const catalog = await listTikTokCatalog();
  const now = new Date(); const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0); const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const today = orders.filter(order => order.status === "completed" && new Date(order.createdAt) >= startOfToday).reduce((sum, order) => sum + order.priceKobo, 0);
  const month = orders.filter(order => order.status === "completed" && new Date(order.createdAt) >= startOfMonth).reduce((sum, order) => sum + order.priceKobo, 0);
  return { orders, catalog, earningsTodayKobo: today, earningsThisMonthKobo: month };
}

export async function updateTikTokOrderStatus(reference: string, status: TikTokStatus, adminNotes?: string | null) {
  const db = await getDb();
  if (!db) throw new Error("The database is not available.");
  const setValues: { status: TikTokStatus; completedAt?: Date | null; adminNotes?: string | null } = { status };
  if (status === "completed") setValues.completedAt = new Date(); else setValues.completedAt = null;
  if (adminNotes !== undefined) setValues.adminNotes = adminNotes;
  await db.update(tiktokOrders).set(setValues).where(eq(tiktokOrders.reference, reference));
  const [updated] = await db.select().from(tiktokOrders).where(eq(tiktokOrders.reference, reference)).limit(1);
  return updated;
}

export async function updateTikTokPrice(service: TikTokService, priceNaira: number) {
  const db = await getDb();
  if (!db) throw new Error("The database is not available.");
  await db.insert(tiktokSettings).values({ service, priceKobo: Math.round(priceNaira * 100) }).onConflictDoUpdate({ target: tiktokSettings.service, set: { priceKobo: Math.round(priceNaira * 100) } });
  return listTikTokCatalog();
}
