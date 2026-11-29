import { insertedId, affectedRows } from "./postgresCompat";
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { fulfillmentRecords, notificationPreferences, notifications, orders, walletTransactions, withdrawals } from "../drizzle/schema";
import { getDb } from "./db";

export type CustomerNotification = {
  id: string;
  type: "wallet_deposit" | "wallet_withdrawal" | "data_purchase" | "transaction" | "fulfillment" | "refund";
  title: string;
  message: string;
  status: string;
  reference: string | null;
  createdAt: Date;
  isRead: boolean;
};

function money(kobo: number) {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 2 }).format(kobo / 100);
}

export function walletNotification(row: typeof walletTransactions.$inferSelect): CustomerNotification {
  const isRefund = row.type === "refund";
  const type = isRefund ? "refund" : row.type === "topup" ? "wallet_deposit" : "transaction";
  const title = isRefund ? "Wallet refunded" : row.type === "topup" ? "Wallet deposit" : "Wallet purchase";
  const message = row.status === "completed"
    ? `${isRefund ? "Your Wallet was refunded" : row.type === "topup" ? "Your Wallet was credited" : "Your Wallet purchase was completed"} by ${money(row.amountKobo)}.`
    : row.status === "pending" ? `${title} of ${money(row.amountKobo)} is pending confirmation.`
    : row.status === "reversed" ? `${title} of ${money(row.amountKobo)} was reversed.`
    : `${title} of ${money(row.amountKobo)} failed.`;
  return { id: `wallet:${row.id}:${row.status}`, type, title, message, status: row.status, reference: row.reference, createdAt: row.createdAt, isRead: false };
}

export function orderNotification(row: typeof orders.$inferSelect, fulfillment: typeof fulfillmentRecords.$inferSelect | undefined): CustomerNotification {
  const delivery = fulfillment?.deliveryStatus ?? "unknown";
  const status = delivery === "confirmed" ? "confirmed" : delivery === "failed" || row.status === "failed" ? "failed" : delivery === "accepted" || row.status === "accepted" ? "accepted" : row.status === "fulfilled" ? "awaiting_confirmation" : row.status;
  let message = "Your data purchase is awaiting payment confirmation.";
  if (row.paymentStatus === "paid" && status === "accepted") message = "Your payment was accepted and the data request is being processed.";
  else if (row.paymentStatus === "paid" && status === "confirmed") message = `Delivery confirmed for ${row.dataSize} to ${row.recipientPhoneNumber}.`;
  else if (row.paymentStatus === "paid" && status === "awaiting_confirmation") message = `Your ${row.dataSize} purchase was accepted, but final delivery confirmation is still pending.`;
  else if (status === "failed") message = `Your ${row.dataSize} purchase could not be fulfilled.`;
  else if (row.paymentStatus === "paid") message = `Your ${row.dataSize} purchase is being processed for ${row.recipientPhoneNumber}.`;
  return { id: `order:${row.id}:${row.paymentStatus}:${status}`, type: status === "confirmed" || status === "accepted" || status === "awaiting_confirmation" || status === "failed" ? "fulfillment" : "data_purchase", title: status === "confirmed" ? "Data delivery confirmed" : status === "failed" ? "Data purchase failed" : status === "awaiting_confirmation" ? "Delivery confirmation pending" : status === "accepted" ? "Data purchase accepted" : "Data purchase update", message, status, reference: row.reference, createdAt: row.updatedAt, isRead: false };
}

export function withdrawalNotification(row: typeof withdrawals.$inferSelect): CustomerNotification {
  const message = row.status === "paid" ? `Your withdrawal of ${money(row.amountKobo)} was paid.` : row.status === "failed" || row.status === "reversed" ? `Your withdrawal of ${money(row.amountKobo)} was ${row.status}; Wallet restoration is handled by the protected payout workflow.` : `Your withdrawal of ${money(row.amountKobo)} is ${row.status}.`;
  return { id: `withdrawal:${row.id}:${row.status}`, type: "wallet_withdrawal", title: `Wallet withdrawal ${row.status}`, message, status: row.status, reference: row.reference, createdAt: row.updatedAt, isRead: false };
}

async function materializeCustomerNotifications(userId: number, generated: CustomerNotification[]) {
  const db = await getDb();
  if (!db || !generated.length) return;
  await db.insert(notifications).values(generated.map(item => ({
    userId,
    type: item.type,
    title: item.title,
    message: item.message,
    status: item.status,
    reference: item.reference,
    idempotencyKey: item.id,
    isRead: false,
  }))).onConflictDoUpdate({ target: notifications.idempotencyKey, set: { title: sql`excluded.title`, message: sql`excluded.message`, status: sql`excluded.status`, reference: sql`excluded.reference` } });
}

export async function archiveOldCustomerNotifications(userId: number, retentionDays = 180) {
  const db = await getDb();
  if (!db) return 0;
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const result = await db.update(notifications).set({ archivedAt: new Date() }).where(and(eq(notifications.userId, userId), eq(notifications.isRead, true), isNull(notifications.archivedAt), lt(notifications.createdAt, cutoff)));
  return Number(affectedRows(result) ?? 0);
}

export async function listCustomerNotifications(userId: number) {
  const db = await getDb();
  if (!db) return { items: [] as CustomerNotification[], unreadCount: 0 };
  const [walletRows, orderRows, withdrawalRows] = await Promise.all([
    db.select().from(walletTransactions).where(eq(walletTransactions.userId, userId)).orderBy(desc(walletTransactions.createdAt)).limit(30),
    db.select({ order: orders, fulfillment: fulfillmentRecords }).from(orders).leftJoin(fulfillmentRecords, eq(fulfillmentRecords.orderId, orders.id)).where(eq(orders.userId, userId)).orderBy(desc(orders.updatedAt)).limit(30),
    db.select().from(withdrawals).where(eq(withdrawals.userId, userId)).orderBy(desc(withdrawals.updatedAt)).limit(30),
  ]);
  const generated = [...walletRows.map(walletNotification), ...orderRows.map(row => orderNotification(row.order, row.fulfillment ?? undefined)), ...withdrawalRows.map(withdrawalNotification)];
  await materializeCustomerNotifications(userId, generated);
  await archiveOldCustomerNotifications(userId);
  const rows = await db.select().from(notifications).where(and(eq(notifications.userId, userId), isNull(notifications.archivedAt))).orderBy(desc(notifications.createdAt)).limit(60);
  const items = rows.map(row => ({ id: String(row.id), type: row.type, title: row.title, message: row.message, status: row.status, reference: row.reference, createdAt: row.createdAt, isRead: row.isRead }));
  return { items, unreadCount: countUnreadNotifications(items) };
}

export async function markCustomerNotificationRead(userId: number, notificationId: number, isRead: boolean) {
  const db = await getDb();
  if (!db) throw new Error("Database is not configured.");
  await db.update(notifications).set({ isRead }).where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId), isNull(notifications.archivedAt)));
  return { notificationId, isRead };
}

export async function markAllCustomerNotificationsRead(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not configured.");
  await db.update(notifications).set({ isRead: true }).where(and(eq(notifications.userId, userId), eq(notifications.isRead, false), isNull(notifications.archivedAt)));
  return { success: true };
}

export async function getNotificationPreferences(userId: number) {
  const db = await getDb();
  if (!db) return { soundEnabled: true };
  const [row] = await db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, userId)).limit(1);
  return { soundEnabled: row?.soundEnabled ?? true };
}

export async function setNotificationSound(userId: number, soundEnabled: boolean) {
  const db = await getDb();
  if (!db) throw new Error("Database is not configured.");
  await db.insert(notificationPreferences).values({ userId, soundEnabled }).onConflictDoUpdate({ target: notificationPreferences.userId, set: { soundEnabled } });
  return { soundEnabled };
}

export function countUnreadNotifications(items: Array<{ isRead: boolean }>) {
  return items.filter(item => !item.isRead).length;
}

export function shouldArchiveNotification(createdAt: Date, isRead: boolean, cutoff: Date) {
  return isRead && createdAt.getTime() < cutoff.getTime();
}

export function notificationReadModelNeverClaimsDeliveryConfirmed(notification: CustomerNotification) {
  return notification.status === "confirmed" ? notification.message.includes("Delivery confirmed") : !notification.message.toLowerCase().includes("delivery confirmed");
}
