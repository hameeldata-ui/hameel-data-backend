import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { BusinessRuleError } from "../db";
import { adminProcedure, protectedProcedure, router } from "../_core/trpc";
import {
  approveWithdrawal,
  createWithdrawal,
  listAdminWithdrawals,
  listCustomerWithdrawalRecipients,
  listCustomerWithdrawals,
  listWithdrawalAudit,
  recoverWithdrawal,
  verifyAndCreateWithdrawalRecipient,
} from "../withdrawals";

function surface(error: unknown): never {
  if (error instanceof BusinessRuleError || error instanceof Error) throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
  throw error;
}

export const withdrawalsRouter = router({
  recipients: router({
    list: protectedProcedure.query(({ ctx }) => listCustomerWithdrawalRecipients(ctx.user.id)),
    verify: protectedProcedure
      .input(z.object({ bankCode: z.string().trim().min(1).max(16), bankName: z.string().trim().min(1).max(160), accountNumber: z.string().trim().min(10).max(20), accountNameConfirmation: z.string().trim().min(2).max(160) }))
      .mutation(async ({ ctx, input }) => {
        try {
          return await verifyAndCreateWithdrawalRecipient({ ...input, userId: ctx.user.id });
        } catch (error) {
          return surface(error);
        }
      }),
  }),
  request: protectedProcedure
    .input(z.object({ recipientId: z.number().int().positive(), amountNaira: z.number().int().min(1000).max(5_000_000), idempotencyKey: z.string().trim().min(12).max(100) }))
    .mutation(async ({ ctx, input }) => {
      try {
        return await createWithdrawal({ userId: ctx.user.id, recipientId: input.recipientId, amountKobo: input.amountNaira * 100, idempotencyKey: input.idempotencyKey });
      } catch (error) {
        return surface(error);
      }
    }),
  history: protectedProcedure.query(({ ctx }) => listCustomerWithdrawals(ctx.user.id)),
  audit: protectedProcedure.input(z.object({ withdrawalId: z.number().int().positive() })).query(({ ctx, input }) => listWithdrawalAudit(input.withdrawalId, ctx.user.id)),
  admin: router({
    list: adminProcedure.query(async () => listAdminWithdrawals()),
    approve: adminProcedure.input(z.object({ reference: z.string().min(16).max(50) })).mutation(async ({ ctx, input }) => {
      try {
        return await approveWithdrawal(input.reference, ctx.user.id);
      } catch (error) {
        return surface(error);
      }
    }),
    recover: adminProcedure.input(z.object({ reference: z.string().min(16).max(50) })).mutation(async ({ input }) => {
      try {
        return await recoverWithdrawal(input.reference);
      } catch (error) {
        return surface(error);
      }
    }),
    audit: adminProcedure.input(z.object({ withdrawalId: z.number().int().positive() })).query(({ input }) => listWithdrawalAudit(input.withdrawalId)),
  }),
});
