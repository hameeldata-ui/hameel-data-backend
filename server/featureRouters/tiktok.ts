import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { ensureAdminUser } from "../db";
import { createTikTokOrder, getTikTokAdminOverview, listCustomerTikTokOrders, listTikTokCatalog, TIKTOK_SERVICES, TIKTOK_STATUSES, updateTikTokOrderStatus, updateTikTokPrice } from "../tiktok";
import { LocalAuthError, verifyPaymentPin } from "../localAuth";
import { consumeWalletPaymentFingerprintAuthorization } from "../walletPaymentAuth";

const serviceSchema = z.enum(TIKTOK_SERVICES);

async function verifyTikTokWalletPayment(userId: number, input: { paymentMethod: "pin" | "fingerprint"; paymentPin?: string }) {
  if (input.paymentMethod === "fingerprint") {
    if (!consumeWalletPaymentFingerprintAuthorization(userId)) throw new TRPCError({ code: "UNAUTHORIZED", message: "Fingerprint payment authorization expired. Try again." });
    return;
  }
  if (!input.paymentPin) throw new TRPCError({ code: "BAD_REQUEST", message: "Enter your 4-digit Wallet Payment PIN." });
  try {
    await verifyPaymentPin(userId, input.paymentPin);
  } catch (error) {
    if (error instanceof LocalAuthError) throw new TRPCError({ code: error.code === "UNAUTHORIZED" ? "UNAUTHORIZED" : "BAD_REQUEST", message: error.message });
    throw error;
  }
}

export const tiktokRouter = router({
  catalog: publicProcedure.query(() => listTikTokCatalog()),
  orders: protectedProcedure.query(({ ctx }) => listCustomerTikTokOrders(ctx.user.id)),
  createOrder: protectedProcedure
    .input(z.object({ service: serviceSchema, target: z.string().trim().min(3).max(2000), idempotencyKey: z.string().trim().min(12).max(160), paymentMethod: z.enum(["pin", "fingerprint"]).default("pin"), paymentPin: z.string().regex(/^\d{4}$/).optional() }))
    .mutation(async ({ ctx, input }) => {
      try { await verifyTikTokWalletPayment(ctx.user.id, input); return await createTikTokOrder({ service: input.service, target: input.target, idempotencyKey: input.idempotencyKey, userId: ctx.user.id }); }
      catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "TikTok order could not be created." }); }
    }),
  admin: router({
    overview: adminProcedure.input(z.object({ search: z.string().trim().max(120).optional(), status: z.enum(TIKTOK_STATUSES).optional() }).optional()).query(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      return getTikTokAdminOverview(input);
    }),
    updateStatus: adminProcedure
      .input(z.object({ reference: z.string().trim().min(5).max(40), status: z.enum(TIKTOK_STATUSES), adminNotes: z.string().trim().max(1000).nullable().optional() }))
      .mutation(async ({ ctx, input }) => {
        await ensureAdminUser(ctx.user.id);
        return updateTikTokOrderStatus(input.reference, input.status, input.adminNotes);
      }),
    updatePrice: adminProcedure
      .input(z.object({ service: serviceSchema, priceNaira: z.number().positive().max(1000000) }))
      .mutation(async ({ ctx, input }) => {
        await ensureAdminUser(ctx.user.id);
        return updateTikTokPrice(input.service, input.priceNaira);
      }),
  }),
});
