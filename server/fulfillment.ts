import { eq } from "drizzle-orm";
import { orders } from "../drizzle/schema";
import { BusinessRuleError, getDb } from "./db";
import { enqueueCheapDataHubPurchase } from "./cheapdatahubQueue";

export const CHEAPDATAHUB_DATA_FULFILLMENT_DISABLED_MESSAGE = "CheapDataHub data fulfillment is unavailable until the plan, provider cost, and wallet balance are verified.";

/**
 * Verified paid orders are placed on the durable provider queue. This function
 * intentionally does not call CheapDataHub; the queue worker owns provider I/O,
 * the global lock, retry policy, and unknown-status safety.
 */
export async function dispatchDataFulfillment(orderId: number) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) throw new BusinessRuleError("Order not found.");
  if (order.paymentStatus !== "paid") throw new BusinessRuleError("Payment verification is required before fulfillment.");
  if (order.fulfillmentStatus === "fulfilled" || order.fulfillmentStatus === "failed") return { dispatched: false as const, providerCalled: false as const, succeeded: false as const, status: order.fulfillmentStatus };
  const queued = await enqueueCheapDataHubPurchase(orderId);
  return { dispatched: queued.queued as boolean, providerCalled: false as const, succeeded: false as const, status: "queued" as const, queue: queued };
}
