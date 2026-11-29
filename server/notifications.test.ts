import { describe, expect, it } from "vitest";
import { countUnreadNotifications, notificationReadModelNeverClaimsDeliveryConfirmed, orderNotification, shouldArchiveNotification, walletNotification, withdrawalNotification } from "./notifications";

const baseOrder = { id: 1, status: "fulfilled", fulfillmentStatus: "fulfilled", paymentStatus: "paid", paymentMethod: "wallet", dataSize: "200MB", recipientPhoneNumber: "09054801440", reference: "DVH-TEST", updatedAt: new Date("2026-08-28T10:00:00Z") } as any;
const baseFulfillment = { deliveryStatus: "unknown" } as any;
const wallet = (type: "topup" | "purchase" | "refund", status: "pending" | "completed" | "failed" | "reversed") => ({ id: 1, type, status, amountKobo: 100000, reference: "REF", createdAt: new Date("2026-08-28T10:00:00Z") } as any);

 describe("persisted notification read model", () => {
  it("does not claim delivery for fulfilled records without confirmation evidence", () => {
    const notification = orderNotification(baseOrder, baseFulfillment);
    expect(notification.status).toBe("awaiting_confirmation");
    expect(notification.message).toContain("final delivery confirmation is still pending");
    expect(notification.message).not.toContain("Delivery confirmed");
    expect(notificationReadModelNeverClaimsDeliveryConfirmed(notification)).toBe(true);
  });

  it("claims delivery only when persisted deliveryStatus is confirmed", () => {
    const notification = orderNotification(baseOrder, { deliveryStatus: "confirmed" } as any);
    expect(notification.status).toBe("confirmed");
    expect(notification.message).toContain("Delivery confirmed");
    expect(notificationReadModelNeverClaimsDeliveryConfirmed(notification)).toBe(true);
  });

  it("maps accepted and failed order states from persisted fulfillment state", () => {
    expect(orderNotification({ ...baseOrder, status: "accepted" } as any, { deliveryStatus: "accepted" } as any).status).toBe("accepted");
    expect(orderNotification({ ...baseOrder, status: "failed" } as any, { deliveryStatus: "failed" } as any).status).toBe("failed");
  });

  it("maps wallet deposits, purchases, refunds, and pending/reversed states", () => {
    expect(walletNotification(wallet("topup", "completed")).type).toBe("wallet_deposit");
    expect(walletNotification(wallet("purchase", "pending")).message).toContain("pending confirmation");
    expect(walletNotification(wallet("refund", "completed")).type).toBe("refund");
    expect(walletNotification(wallet("refund", "reversed")).message).toContain("reversed");
  });

  it("counts unread items and supports individual/mark-all read semantics at the model boundary", () => {
    const items = [{ isRead: false }, { isRead: true }, { isRead: false }];
    expect(countUnreadNotifications(items)).toBe(2);
    expect(countUnreadNotifications(items.map(item => ({ ...item, isRead: true })))).toBe(0);
  });

  it("archives only old read notifications and never treats unread notifications as retention candidates", () => {
    const cutoff = new Date("2026-08-28T00:00:00Z");
    expect(shouldArchiveNotification(new Date("2026-08-01T00:00:00Z"), true, cutoff)).toBe(true);
    expect(shouldArchiveNotification(new Date("2026-08-01T00:00:00Z"), false, cutoff)).toBe(false);
    expect(shouldArchiveNotification(new Date("2026-09-01T00:00:00Z"), true, cutoff)).toBe(false);
  });

  it("maps withdrawal lifecycle without claiming payout when pending", () => {
    expect(withdrawalNotification({ id: 4, status: "pending", amountKobo: 100000, reference: "WD-1", updatedAt: new Date() } as any).message).toContain("pending");
    expect(withdrawalNotification({ id: 4, status: "paid", amountKobo: 100000, reference: "WD-1", updatedAt: new Date() } as any).message).toContain("was paid");
    expect(withdrawalNotification({ id: 4, status: "reversed", amountKobo: 100000, reference: "WD-1", updatedAt: new Date() } as any).message).toContain("reversed");
  });
});
