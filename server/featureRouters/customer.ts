import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  BusinessRuleError,
  createWalletDataOrder,
  ensureCustomerAccount,
  getCustomerAccount,
  getCustomerOrder,
  listActivePlans,
  listFullCustomerOrders,
  listFullCustomerTransactions,
  listCustomerPaymentRecords,
  listTransactionExportRows,
  listCustomerOrders,
  listCustomerTransactions,
  getServiceCharge,
  updateCustomerProfile,
} from "../db";
import { dispatchDataFulfillment } from "../fulfillment";
import { getNotificationPreferences, listCustomerNotifications, markAllCustomerNotificationsRead, markCustomerNotificationRead, setNotificationSound } from "../notifications";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { serializeTransactionExportCsv, transactionExportFileName, transactionExportFilterSchema } from "../transactionExport";
import { previewBillCheckout, type ServiceChargeType } from "../serviceCharges";
import { createWalletAirtimeOrder, createWalletBillOrder, dispatchBillFulfillment, listCustomerBillOrders } from "../bills";
import { isGuestBrowsingAccessActive } from "../browsingAccess";
import { createInternalWalletTransfer, findInternalWalletRecipient, getSourceSeparatedWalletSummary, listCustomerWalletTransfers } from "../walletLedger";
import { listCustomerFundingRequests, submitReceiptFunding } from "../walletFunding";
import { LocalAuthError, verifyPaymentPin } from "../localAuth";
import { consumeWalletPaymentFingerprintAuthorization } from "../walletPaymentAuth";
import { listCustomerTikTokOrders } from "../tiktok";

const networkSchema = z.enum(["MTN", "Airtel", "Glo", "9mobile"]);

async function verifyWalletPayment(userId: number, input: { paymentMethod?: "pin" | "fingerprint"; paymentPin?: string }) {
  if (input.paymentMethod === "fingerprint") { if (!consumeWalletPaymentFingerprintAuthorization(userId)) throw new TRPCError({ code: "UNAUTHORIZED", message: "Fingerprint payment authorization expired. Try again." }); return; }
  if (!input.paymentPin) throw new TRPCError({ code: "BAD_REQUEST", message: "Enter your 4-digit Wallet Payment PIN." });
  try { await verifyPaymentPin(userId, input.paymentPin); } catch (error) { if (error instanceof LocalAuthError) throw new TRPCError({ code: error.code === "UNAUTHORIZED" ? "UNAUTHORIZED" : "BAD_REQUEST", message: error.message }); throw error; }
}

function surfaceBusinessError(error: unknown): never {
  if (error instanceof BusinessRuleError) {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
  }
  throw error;
}

function profileIsComplete(profile?: { fullName: string | null; email: string | null; phoneNumber: string | null }) {
  return Boolean(profile?.fullName && profile?.email && profile?.phoneNumber);
}

export const customerRouter = router({
  catalog: router({
    list: publicProcedure.input(z.object({ country: z.literal("NG").optional(), network: networkSchema.optional() }).optional()).query(async ({ ctx, input }) => {
      if (!ctx.user && !(await isGuestBrowsingAccessActive())) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in is required to browse data plans." });
      }
      return listActivePlans(input?.network);
    }),
  }),
  profile: router({
    bootstrap: protectedProcedure.query(async ({ ctx }) => {
      const account = await ensureCustomerAccount(ctx.user);
      return { ...account, profileComplete: profileIsComplete(account.profile) };
    }),
    update: protectedProcedure
      .input(z.object({ fullName: z.string().trim().min(2).max(160), email: z.string().trim().email().max(320), phoneNumber: z.string().trim().min(10).max(20) }))
      .mutation(async ({ ctx, input }) => {
        try {
          const account = await updateCustomerProfile(ctx.user.id, input);
          return { ...account, profileComplete: profileIsComplete(account.profile) };
        } catch (error) {
          return surfaceBusinessError(error);
        }
      }),
  }),
  dashboard: router({
    overview: protectedProcedure.query(async ({ ctx }) => {
      const account = await ensureCustomerAccount(ctx.user);
      const [transactions, orders, sourceWallet] = await Promise.all([
        listCustomerTransactions(ctx.user.id),
        listCustomerOrders(ctx.user.id),
        getSourceSeparatedWalletSummary(ctx.user.id),
      ]);
      return { ...account, profileComplete: profileIsComplete(account.profile), transactions, orders, sourceWallet };
    }),
  }),
  walletLedger: router({
    summary: protectedProcedure.query(({ ctx }) => getSourceSeparatedWalletSummary(ctx.user.id)),
    recipientPreview: protectedProcedure.input(z.object({ phoneNumber: z.string().trim().min(10).max(20) })).query(({ ctx, input }) => findInternalWalletRecipient({ senderUserId: ctx.user.id, phoneNumber: input.phoneNumber })),
    fundingRequests: protectedProcedure.query(({ ctx }) => listCustomerFundingRequests(ctx.user.id)),
    submitReceipt: protectedProcedure
      .input(z.object({ amountNaira: z.number().int().min(1).max(1_000_000), transferReference: z.string().trim().min(4).max(120), receiptDataUrl: z.string().max(7_000_000), idempotencyKey: z.string().min(12).max(160) }))
      .mutation(async ({ ctx, input }) => {
        try {
          return await submitReceiptFunding({ userId: ctx.user.id, amountKobo: input.amountNaira * 100, transferReference: input.transferReference, receiptDataUrl: input.receiptDataUrl, idempotencyKey: input.idempotencyKey });
        } catch (error) {
          return surfaceBusinessError(error);
        }
      }),
    transfer: protectedProcedure
      .input(z.object({ recipientPhoneNumber: z.string().trim().min(10).max(20), amountNaira: z.number().int().min(1).max(1_000_000), idempotencyKey: z.string().min(12).max(100), paymentMethod: z.enum(["pin", "fingerprint"]).default("pin"), paymentPin: z.string().regex(/^\d{4}$/).optional() }))
      .mutation(async ({ ctx, input }) => {
        try {
          await verifyWalletPayment(ctx.user.id, input);
          return await createInternalWalletTransfer({
            senderUserId: ctx.user.id,
            recipientPhoneNumber: input.recipientPhoneNumber,
            amountKobo: input.amountNaira * 100,
            idempotencyKey: input.idempotencyKey,
          });
        } catch (error) {
          return surfaceBusinessError(error);
        }
      }),
  }),
  notifications: router({
    list: protectedProcedure.query(({ ctx }) => listCustomerNotifications(ctx.user.id)),
    preferences: protectedProcedure.query(({ ctx }) => getNotificationPreferences(ctx.user.id)),
    setSound: protectedProcedure.input(z.object({ enabled: z.boolean() })).mutation(({ ctx, input }) => setNotificationSound(ctx.user.id, input.enabled)),
    markRead: protectedProcedure.input(z.object({ notificationId: z.number().int().positive(), isRead: z.boolean() })).mutation(({ ctx, input }) => markCustomerNotificationRead(ctx.user.id, input.notificationId, input.isRead)),
    markAllRead: protectedProcedure.mutation(({ ctx }) => markAllCustomerNotificationsRead(ctx.user.id)),
  }),
  transactions: router({
    history: protectedProcedure.query(async ({ ctx }) => {
      const [walletTransactions, orders, paymentRecords, walletTransfers, tiktokOrders] = await Promise.all([
        listFullCustomerTransactions(ctx.user.id),
        listFullCustomerOrders(ctx.user.id),
        listCustomerPaymentRecords(ctx.user.id),
        listCustomerWalletTransfers(ctx.user.id),
        listCustomerTikTokOrders(ctx.user.id),
      ]);
      return { walletTransactions, orders, paymentRecords, walletTransfers, tiktokOrders };
    }),
    exportCsv: protectedProcedure.input(transactionExportFilterSchema).query(async ({ ctx, input }) => {
      const rows = await listTransactionExportRows(input, ctx.user.id);
      return { fileName: transactionExportFileName("customer"), mimeType: "text/csv;charset=utf-8", rowCount: rows.length, csv: serializeTransactionExportCsv(rows) };
    }),
  }),
  billing: router({
    history: protectedProcedure.query(({ ctx }) => listCustomerBillOrders(ctx.user.id)),
    serviceCharge: protectedProcedure
      .input(z.object({ type: z.enum(["electricity", "cable", "airtime", "waec", "jamb", "neco"]) }))
      .query(({ input }) => getServiceCharge(input.type)),
    previewCheckout: protectedProcedure
      .input(z.object({ type: z.enum(["electricity", "cable", "airtime", "waec", "jamb", "neco"]), billAmount: z.number().int().min(0).max(1_000_000) }))
      .mutation(async ({ input }) => {
        const charge = await getServiceCharge(input.type as ServiceChargeType);
        return previewBillCheckout({ type: input.type, billAmount: input.billAmount, serviceCharge: charge.amount });
      }),
  }),
  orders: router({
    list: protectedProcedure.query(({ ctx }) => listCustomerOrders(ctx.user.id)),
    byReference: protectedProcedure.input(z.object({ reference: z.string().min(4).max(80) })).query(({ ctx, input }) => getCustomerOrder(ctx.user.id, input.reference)),
    payWithWallet: protectedProcedure
      .input(z.object({ dataPlanId: z.number().int().positive(), recipientPhoneNumber: z.string().trim().min(10).max(20), idempotencyKey: z.string().min(12).max(100), paymentMethod: z.enum(["pin", "fingerprint"]).default("pin"), paymentPin: z.string().regex(/^\d{4}$/).optional() }))
      .mutation(async ({ ctx, input }) => {
        try {
          const account = await ensureCustomerAccount(ctx.user);
          await verifyWalletPayment(ctx.user.id, input);
          const result = await createWalletDataOrder({ ...input, userId: ctx.user.id });
          const fulfillment = result.created ? await dispatchDataFulfillment(result.order.id) : undefined;
          return { ...result, fulfillment };
        } catch (error) {
          return surfaceBusinessError(error);
        }
      }),
  }),
  billingWallet: router({
    payServiceWithWallet: protectedProcedure
      .input(z.object({ service: z.enum(["airtime", "electricity", "cable"]), network: z.string().trim().min(2).max(32).optional(), recipientPhoneNumber: z.string().trim().min(10).max(20), billAmountNaira: z.number().int().min(50).max(1_000_000), paymentMethod: z.enum(["pin", "fingerprint"]).default("pin"), paymentPin: z.string().regex(/^\d{4}$/).optional(), idempotencyKey: z.string().min(12).max(100), accountReference: z.string().optional(), provider: z.string().optional(), meterType: z.enum(["PREPAID", "POSTPAID"]).optional(), disco: z.string().optional(), serviceCode: z.string().optional(), packageName: z.string().optional() }))
      .mutation(async ({ ctx, input }) => {
        try {
          const account = await ensureCustomerAccount(ctx.user);
          await verifyWalletPayment(ctx.user.id, input);
          const result = await createWalletBillOrder({ ...input, userId: ctx.user.id });
          const fulfillment = result.alreadyExists ? undefined : await dispatchBillFulfillment(result.billOrder.id);
          return { ...result, fulfillment };
        } catch (error) {
          return surfaceBusinessError(error);
        }
      }),
    payAirtimeWithWallet: protectedProcedure
      .input(z.object({ network: z.string().trim().min(2).max(32), recipientPhoneNumber: z.string().trim().min(10).max(20), billAmountNaira: z.number().int().min(50).max(1_000_000), paymentMethod: z.enum(["pin", "fingerprint"]).default("pin"), paymentPin: z.string().regex(/^\d{4}$/).optional(), idempotencyKey: z.string().min(12).max(100) }))
      .mutation(async ({ ctx, input }) => {
        try {
          const account = await ensureCustomerAccount(ctx.user);
          await verifyWalletPayment(ctx.user.id, input);
          const result = await createWalletAirtimeOrder({ ...input, userId: ctx.user.id });
          const fulfillment = result.alreadyExists ? undefined : await dispatchBillFulfillment(result.billOrder.id);
          return { ...result, fulfillment };
        } catch (error) {
          return surfaceBusinessError(error);
        }
      }),
  }),
});
