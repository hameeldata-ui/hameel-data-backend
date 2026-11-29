import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

describe("admin procedure isolation", () => {
  it("rejects a standard customer before any administration data is returned", async () => {
    const ctx: TrpcContext = {
      user: {
        id: 91,
        openId: "customer-only",
        name: "Customer",
        email: "customer@example.com",
        loginMethod: "manus",
        role: "user",
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSignedIn: new Date(),
      },
      req: { protocol: "https", headers: {} } as TrpcContext["req"],
      res: {} as TrpcContext["res"],
    };
    const caller = appRouter.createCaller(ctx);
    await expect(caller.admin.overview()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.dryRunCheapDataHubStatus({ idempotencyKey: "dry-run-customer", orderReference: "DVH-1", providerReference: "CDH-1", providerStatus: "processing", outcome: "accepted", httpStatus: 200, responsePayload: "{}", authorized: true, reason: "Customer must not access" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.updatePlanSellingPrice({ planId: 1, sellingPriceNaira: 500 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.planPriceAudit()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.serviceCharges()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.updateServiceCharge({ type: "electricity", amountNaira: 100 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.listFailedOrdersForReview({ page: 1, limit: 25 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.markRefundForManualReview({ orderReference: "DVH-1", orderType: "data", reason: "Customer must not access" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.resolveRefundReview({ logId: "review:DVH-1", decision: "rejected", adminNotes: "Customer must not access" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.admin.apiManager.pendingCheapDataHubOrders({ limit: 10 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
