import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createMonnifyReservedAccount, getActiveNigeriaDataPlan, getCustomerAccount, getMonnifyPaymentByReference, getMonnifyReservedAccount, getPaystackPaymentByReference, initiateMonnifyDataOrder, initiateMonnifyWalletTopup, initiatePaystackDataOrder, initiatePaystackWalletTopup, verifyAndCreditMonnifyTopup, verifyAndCreditPaystackTopup, verifyAndPayMonnifyDataOrder, verifyAndPayPaystackDataOrder } from "../db";
import { dispatchDataFulfillment } from "../fulfillment";
import { getPaystackMode, isPaystackConfigured } from "../paystack";
import { getMonnifyMode, isMonnifyConfigured } from "../monnify";
import { initializeMonnifyBillOrder, initializePaystackBillOrder, verifyMonnifyBillOrder, verifyPaystackBillOrder } from "../bills";
import { assertCheapDataHubBalance } from "../cheapdatahubProvider";
import { getCheapDataHubMode } from "../providerMode";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";

function publicPaymentError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : "";
  if (/failed query|insert into|select .* from|unknown column|sql|mysql|drizzle|constraint|database/i.test(message)) return fallback;
  return message || fallback;
}

export const paymentsRouter = router({
  walletTopupCompletionStatus: publicProcedure
    .input(z.object({ reference: z.string().min(8).max(100) }))
    .query(async ({ input }) => {
      const payment = await getPaystackPaymentByReference(input.reference);
      const monnifyPayment = payment ? undefined : await getMonnifyPaymentByReference(input.reference);
      const resolvedPayment = payment ?? monnifyPayment;
      if (!resolvedPayment || resolvedPayment.purpose !== "wallet_topup" || !["paystack", "monnify"].includes(resolvedPayment.provider)) return { status: "missing" as const, verified: false, provider: null };
      return { status: resolvedPayment.status, verified: resolvedPayment.status === "verified", provider: resolvedPayment.provider };
    }),
  status: protectedProcedure.query(() => ({
    paystackTestEnabled: isPaystackConfigured(),
    paystackMode: getPaystackMode() ?? null,
    paystackPublicKey: process.env.PAYSTACK_PUBLIC_KEY?.trim() || process.env.VITE_PAYSTACK_PUBLIC_KEY?.trim() || null,
    paystackInlineEnabled: Boolean(process.env.PAYSTACK_PUBLIC_KEY?.trim() || process.env.VITE_PAYSTACK_PUBLIC_KEY?.trim()),
    paystackCurrency: "NGN" as const,
    // Official Paystack InlineJS channels. Google Pay must be paired with card.
    // PayAttitude is not an InlineJS channel identifier and is intentionally not invented here.
    paystackChannels: ["card", "bank", "ussd", "bank_transfer", "apple_pay", "google_pay"] as const,
    monnifyEnabled: isMonnifyConfigured(),
    monnifyMode: getMonnifyMode() ?? null,
    providerMode: "disabled" as const,
  })),
  reservedAccount: protectedProcedure.query(async ({ ctx }) => getMonnifyReservedAccount(ctx.user.id) ?? null),
  createReservedAccount: protectedProcedure
    .input(z.object({ bvn: z.string().regex(/^\d{11}$/).optional(), nin: z.string().regex(/^\d{11}$/).optional() }).refine(input => Boolean(input.bvn || input.nin), { message: "BVN or NIN is required by Monnify." }))
    .mutation(async ({ ctx, input }) => {
      if (!isMonnifyConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Monnify reserved accounts are not configured yet." });
      const account = await getCustomerAccount(ctx.user.id);
      const email = account.profile?.email?.trim().toLowerCase();
      const name = account.profile?.fullName?.trim() || ctx.user.name?.trim();
      if (!email || !name) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Complete your name and email before creating a Monnify funding account." });
      try {
        return await createMonnifyReservedAccount({ userId: ctx.user.id, customerEmail: email, customerName: name, ...input });
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Monnify reserved account creation failed.") });
      }
    }),
  initializeWalletTopup: protectedProcedure
    .input(z.object({ amountNaira: z.number().int().min(100).max(500_000), idempotencyKey: z.string().min(12).max(100), appOrigin: z.string().url() }))
    .mutation(async ({ ctx, input }) => {
      if (!isPaystackConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Paystack top-up is not configured yet." });
      const account = await getCustomerAccount(ctx.user.id);
      if (!account.profile?.email) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Add your email address before funding your wallet." });
      try {
        return await initiatePaystackWalletTopup({ userId: ctx.user.id, email: account.profile.email, amountKobo: input.amountNaira * 100, idempotencyKey: input.idempotencyKey, callbackUrl: `${input.appOrigin.replace(/\/$/, "")}/api/paystack/callback` });
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Top-up initialization failed.") });
      }
    }),
  verifyWalletTopup: protectedProcedure
    .input(z.object({ reference: z.string().min(8).max(100) }))
    .mutation(async ({ ctx, input }) => {
      if (!isPaystackConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Paystack top-up is not configured yet." });
      try {
        return await verifyAndCreditPaystackTopup(ctx.user.id, input.reference);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Top-up verification failed.") });
      }
    }),
  initializeMonnifyWalletTopup: protectedProcedure
    .input(z.object({ amountNaira: z.number().int().min(100).max(500_000), idempotencyKey: z.string().min(12).max(100), appOrigin: z.string().url() }))
    .mutation(async ({ ctx, input }) => {
      if (!isMonnifyConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Monnify wallet funding is not configured yet." });
      const account = await getCustomerAccount(ctx.user.id);
      if (!account.profile?.email) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Add your email address before funding your wallet." });
      try {
        return await initiateMonnifyWalletTopup({ userId: ctx.user.id, email: account.profile.email, amountKobo: input.amountNaira * 100, idempotencyKey: input.idempotencyKey, callbackUrl: `${input.appOrigin.replace(/\/$/, "")}/api/monnify/callback` });
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Monnify top-up initialization failed.") });
      }
    }),
  verifyMonnifyWalletTopup: protectedProcedure
    .input(z.object({ reference: z.string().min(8).max(100) }))
    .mutation(async ({ ctx, input }) => {
      if (!isMonnifyConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Monnify wallet funding is not configured yet." });
      try {
        return await verifyAndCreditMonnifyTopup(ctx.user.id, input.reference);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Monnify top-up verification failed.") });
      }
    }),
  initializeDataOrder: protectedProcedure
    .input(z.object({ dataPlanId: z.number().int().positive(), recipientPhoneNumber: z.string().trim().min(10).max(20), idempotencyKey: z.string().min(12).max(100), appOrigin: z.string().url(), country: z.literal("NG").default("NG") }))
    .mutation(async ({ ctx, input }) => {
      if (!isPaystackConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Paystack setup is pending." });
      const account = await getCustomerAccount(ctx.user.id);
      if (!account.profile?.email) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Add your Gmail address before paying with Paystack." });
      try {
        if (getCheapDataHubMode() !== "live") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Data checkout is temporarily unavailable while the provider is not in live mode." });
        const plan = await getActiveNigeriaDataPlan(input.dataPlanId);
        if (!plan || plan.provider !== "cheapdatahub" || !plan.providerCostVerified || !plan.providerBundleId || !/^\d+$/.test(plan.providerBundleId)) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This data plan is not verified for live provider fulfillment." });
        }
        await assertCheapDataHubBalance({ amountKobo: plan.providerCostKobo });
        return await initiatePaystackDataOrder({ userId: ctx.user.id, email: account.profile.email, dataPlanId: input.dataPlanId, recipientPhoneNumber: input.recipientPhoneNumber, idempotencyKey: input.idempotencyKey, callbackUrl: `${input.appOrigin.replace(/\/$/, "")}/api/paystack/callback`, country: input.country });
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Data-payment initialization failed.") });
      }
    }),
  verifyDataOrder: protectedProcedure
    .input(z.object({ reference: z.string().min(8).max(100) }))
    .mutation(async ({ ctx, input }) => {
      if (!isPaystackConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Paystack setup is pending." });
      try {
        const result = await verifyAndPayPaystackDataOrder(ctx.user.id, input.reference);
        const fulfillment = result.paidNow ? await dispatchDataFulfillment(result.order.id) : undefined;
        return { ...result, fulfillment };
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Data-payment verification failed.") });
      }
    }),
  initializeMonnifyDataOrder: protectedProcedure
    .input(z.object({ dataPlanId: z.number().int().positive(), recipientPhoneNumber: z.string().trim().min(10).max(20), idempotencyKey: z.string().min(12).max(100), appOrigin: z.string().url(), country: z.literal("NG").default("NG") }))
    .mutation(async ({ ctx, input }) => {
      if (!isMonnifyConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Monnify payment is not configured yet." });
      const account = await getCustomerAccount(ctx.user.id);
      if (!account.profile?.email) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Add your Gmail address before paying with Monnify." });
      try {
        if (getCheapDataHubMode() !== "live") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Data checkout is temporarily unavailable while the provider is not in live mode." });
        const plan = await getActiveNigeriaDataPlan(input.dataPlanId);
        if (!plan || plan.provider !== "cheapdatahub" || !plan.providerCostVerified || !plan.providerBundleId || !/^\d+$/.test(plan.providerBundleId)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This data plan is not verified for live provider fulfillment." });
        await assertCheapDataHubBalance({ amountKobo: plan.providerCostKobo });
        return await initiateMonnifyDataOrder({ userId: ctx.user.id, email: account.profile.email, dataPlanId: input.dataPlanId, recipientPhoneNumber: input.recipientPhoneNumber, idempotencyKey: input.idempotencyKey, callbackUrl: `${input.appOrigin.replace(/\/$/, "")}/monnify/complete?kind=data`, country: input.country });
      } catch (error) { if (error instanceof TRPCError) throw error; throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Monnify data-payment initialization failed.") }); }
    }),
  verifyMonnifyDataOrder: protectedProcedure
    .input(z.object({ reference: z.string().min(8).max(100) }))
    .mutation(async ({ ctx, input }) => {
      if (!isMonnifyConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Monnify payment is not configured yet." });
      try { const result = await verifyAndPayMonnifyDataOrder(ctx.user.id, input.reference); const fulfillment = result.paidNow ? await dispatchDataFulfillment(result.order.id) : undefined; return { ...result, fulfillment }; }
      catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Monnify data-payment verification failed.") }); }
    }),
  initializeBillOrder: protectedProcedure
    .input(z.object({ service: z.enum(["airtime", "electricity", "cable", "waec", "jamb", "neco"]), billAmountNaira: z.number().int().min(50).max(1_000_000), recipientPhoneNumber: z.string().trim().min(10).max(20), idempotencyKey: z.string().min(12).max(100), appOrigin: z.string().url(), network: z.string().optional(), accountReference: z.string().optional(), provider: z.string().optional(), meterType: z.enum(["PREPAID", "POSTPAID"]).optional(), disco: z.string().optional(), serviceCode: z.string().optional(), packageName: z.string().optional(), validationToken: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      if (!isPaystackConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Paystack setup is pending." });
      if (["waec", "jamb", "neco"].includes(input.service)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Education services are coming soon." });
      const account = await getCustomerAccount(ctx.user.id);
      if (!account.profile?.email) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Complete your profile email before paying." });
      try {
        return await initializePaystackBillOrder({ ...input, userId: ctx.user.id, email: account.profile.email, callbackUrl: `${input.appOrigin.replace(/\/$/, "")}/bill-payment/complete` });
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Bill-payment initialization failed.") });
      }
    }),
  verifyBillOrder: protectedProcedure
    .input(z.object({ reference: z.string().min(8).max(100) }))
    .mutation(async ({ ctx, input }) => {
      try { return await verifyPaystackBillOrder(ctx.user.id, input.reference); }
      catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Bill-payment verification failed.") }); }
    }),
  initializeMonnifyBillOrder: protectedProcedure
    .input(z.object({ service: z.enum(["airtime", "electricity", "cable", "waec", "jamb", "neco"]), billAmountNaira: z.number().int().min(50).max(1_000_000), recipientPhoneNumber: z.string().trim().min(10).max(20), idempotencyKey: z.string().min(12).max(100), appOrigin: z.string().url(), network: z.string().optional(), accountReference: z.string().optional(), provider: z.string().optional(), meterType: z.enum(["PREPAID", "POSTPAID"]).optional(), disco: z.string().optional(), serviceCode: z.string().optional(), packageName: z.string().optional(), validationToken: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      if (!isMonnifyConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Monnify payment is not configured yet." });
      if (["waec", "jamb", "neco"].includes(input.service)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Education services are coming soon." });
      const account = await getCustomerAccount(ctx.user.id);
      if (!account.profile?.email) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Complete your profile email before paying." });
      try { return await initializeMonnifyBillOrder({ ...input, userId: ctx.user.id, email: account.profile.email, callbackUrl: `${input.appOrigin.replace(/\/$/, "")}/monnify/complete?kind=bill` }); }
      catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Monnify bill-payment initialization failed.") }); }
    }),
  verifyMonnifyBillOrder: protectedProcedure
    .input(z.object({ reference: z.string().min(8).max(100) }))
    .mutation(async ({ ctx, input }) => {
      try { return await verifyMonnifyBillOrder(ctx.user.id, input.reference); }
      catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: publicPaymentError(error, "Monnify bill-payment verification failed.") }); }
    }),
});
