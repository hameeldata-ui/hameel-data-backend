const PAYMENT_PENDING_WINDOW_MS = 30 * 60 * 1000;
const DELIVERY_PROCESSING_WINDOW_MS = 24 * 60 * 60 * 1000;

type BannerOrder = {
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  fulfillmentStatus?: string | null;
  status?: string | null;
  createdAt?: Date | string | null;
};

function isRecentPendingPayment(order: BannerOrder, now = Date.now()) {
  if (order.paymentMethod !== "paystack" || order.paymentStatus !== "pending" || order.status !== "pending_payment") return false;
  if (!order.createdAt) return false;
  const createdAt = new Date(order.createdAt).getTime();
  return Number.isFinite(createdAt) && now - createdAt >= 0 && now - createdAt <= PAYMENT_PENDING_WINDOW_MS;
}

export function hasActivePaymentPending(orders: BannerOrder[], now = Date.now()) {
  return orders.some(order => isRecentPendingPayment(order, now));
}

export function hasActiveDeliveryProcessing(orders: BannerOrder[], now = Date.now()) {
  return orders.some(order =>
    order.paymentMethod === "paystack" &&
    order.paymentStatus === "paid" &&
    order.status !== "fulfilled" &&
    order.fulfillmentStatus === "processing" &&
    Boolean(order.createdAt) &&
    Number.isFinite(new Date(order.createdAt as Date | string).getTime()) &&
    now - new Date(order.createdAt as Date | string).getTime() <= DELIVERY_PROCESSING_WINDOW_MS,
  );
}
