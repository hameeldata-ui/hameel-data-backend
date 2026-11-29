import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { createDataPlan, ensureAdminUser, getAdminOverview, getCheapDataHubFulfillmentEvidence, getDb, getPendingRefundReviewsCount, getWalletReconciliation, listCheapDataHubPendingOrders, listFailedOrdersForRefundReview, listPlanPriceAuditLogs, listServiceCharges, listTransactionExportRows, markRefundForManualReview, recoverFailedWalletOrderRefund, resolveRefundReview, setPlanAvailability, updatePlanSellingPrice, updateServiceCharge } from "../db";
import { approveSettlementWithdrawal, createSettlementWithdrawal, getSettlementWallet, listSettlementTransactions, listSettlementWithdrawals, reverseSettlementWithdrawal } from "../settlement";
import { dryRunCheapDataHubManualStatus, reconcileCheapDataHubManualStatus } from "../cheapdatahubWebhook";
import { adminProcedure, router } from "../_core/trpc";
import { serializeTransactionExportCsv, transactionExportFileName, transactionExportFilterSchema } from "../transactionExport";
import { listAdminBillOrders } from "../bills";
import { listProviderHealth, listProviderManager, listMappingAuditLogs, recordCheapDataHubBalance, saveProvider, saveServiceMapping, testProviderConnection, UNIVERSAL_SERVICES } from "../providerManager";
import { createHeartbeatJob, updateHeartbeatJob } from "../_core/heartbeat";
import { parse as parseCookie } from "cookie";
import { COOKIE_NAME } from "@shared/const";
import { apiProviders, reconciliationSchedules } from "../../drizzle/schema";
import { DEFAULT_RECONCILIATION_CRON, RECONCILIATION_PATH } from "../reconciliationWorker";
import { listReconciliationHistory, getReconciliationRunDetail, RECONCILIATION_OUTCOMES } from "../reconciliationHistory";
import { fetchCheapDataHubBalance, getCheapDataHubBalanceStatus } from "../cheapdatahubProvider";
import { getCheapDataHubQueueMetrics } from "../cheapdatahubQueue";
import { generatePricingProposals, listPricingProposals } from "../pricingProposals";
import { createAgentFundingRequest, creditCustomerWalletByAdmin, listPendingFundingRequests, reviewFundingRequest } from "../walletFunding";
import { createInternalWalletTransfer } from "../walletLedger";
import { findInternalWalletRecipient } from "../walletLedger";

export const adminRouter = router({
  overview: adminProcedure.query(async ({ ctx }) => {
    await ensureAdminUser(ctx.user.id);
    return getAdminOverview();
  }),
  recipientPreview: adminProcedure
    .input(z.object({ phoneNumber: z.string().trim().min(10).max(20) }))
    .query(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      return findInternalWalletRecipient({ senderUserId: ctx.user.id, phoneNumber: input.phoneNumber });
    }),
  creditWallet: adminProcedure
    .input(z.object({ recipientPhoneNumber: z.string().trim().min(10).max(20), amountNaira: z.number().int().min(1).max(1_000_000), reason: z.string().trim().min(5).max(255), idempotencyKey: z.string().min(12).max(160) }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      try {
        return await creditCustomerWalletByAdmin({ ...input, amountKobo: input.amountNaira * 100, adminUserId: ctx.user.id });
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Admin wallet credit failed." });
      }
    }),
  walletTransfer: adminProcedure
    .input(z.object({ recipientPhoneNumber: z.string().trim().min(10).max(20), amountNaira: z.number().int().min(1).max(1_000_000), idempotencyKey: z.string().min(12).max(160) }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      try {
        return await createInternalWalletTransfer({
          senderUserId: ctx.user.id,
          recipientPhoneNumber: input.recipientPhoneNumber,
          amountKobo: input.amountNaira * 100,
          idempotencyKey: input.idempotencyKey,
        });
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Admin transfer failed." });
      }
    }),
  receiptVerification: router({
    pending: adminProcedure.query(async ({ ctx }) => {
      await ensureAdminUser(ctx.user.id);
      return listPendingFundingRequests();
    }),
    review: adminProcedure
      .input(z.object({ requestId: z.number().int().positive(), decision: z.enum(["approved", "rejected"]), adminNotes: z.string().trim().min(10).max(1000) }))
      .mutation(async ({ ctx, input }) => {
        await ensureAdminUser(ctx.user.id);
        try {
          return await reviewFundingRequest({ ...input, reviewerUserId: ctx.user.id });
        } catch (error) {
          throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Funding request review failed." });
        }
      }),
    createAgentFunding: adminProcedure
      .input(z.object({ recipientPhoneNumber: z.string().trim().min(10).max(20), amountNaira: z.number().int().min(1).max(1_000_000), agentUserId: z.number().int().positive(), idempotencyKey: z.string().min(12).max(160) }))
      .mutation(async ({ ctx, input }) => {
        await ensureAdminUser(ctx.user.id);
        try {
          return await createAgentFundingRequest({ ...input, amountKobo: input.amountNaira * 100, adminUserId: ctx.user.id });
        } catch (error) {
          throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Agent funding request failed." });
        }
      }),
  }),
  billOrders: adminProcedure
    .input(z.object({ service: z.enum(["airtime", "electricity", "cable"]).default("airtime") }).optional())
    .query(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      return listAdminBillOrders(input?.service ?? "airtime");
    }),
  settlementWallet: router({
    overview: adminProcedure.query(async ({ ctx }) => {
      await ensureAdminUser(ctx.user.id);
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The database is not available." });
      return getSettlementWallet(db);
    }),
    transactions: adminProcedure.query(async ({ ctx }) => {
      await ensureAdminUser(ctx.user.id);
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The database is not available." });
      return listSettlementTransactions(db);
    }),
    withdrawals: adminProcedure.query(async ({ ctx }) => {
      await ensureAdminUser(ctx.user.id);
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The database is not available." });
      return listSettlementWithdrawals(db);
    }),
    requestWithdrawal: adminProcedure
      .input(z.object({ amountNaira: z.number().int().positive(), idempotencyKey: z.string().trim().min(12).max(160) }))
      .mutation(async ({ ctx, input }) => {
        await ensureAdminUser(ctx.user.id);
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The database is not available." });
        try {
          return await createSettlementWithdrawal(db, { requestedByUserId: ctx.user.id, amountKobo: input.amountNaira * 100, idempotencyKey: input.idempotencyKey });
        } catch (error) {
          throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Settlement withdrawal request failed." });
        }
      }),
    approveWithdrawal: adminProcedure
      .input(z.object({ reference: z.string().trim().min(10).max(100) }))
      .mutation(async ({ ctx, input }) => {
        await ensureAdminUser(ctx.user.id);
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The database is not available." });
        try {
          return await approveSettlementWithdrawal(db, input.reference, ctx.user.id);
        } catch (error) {
          throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Settlement withdrawal approval failed." });
        }
      }),
    reverseWithdrawal: adminProcedure
      .input(z.object({ reference: z.string().trim().min(10).max(100) }))
      .mutation(async ({ ctx, input }) => {
        await ensureAdminUser(ctx.user.id);
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The database is not available." });
        try {
          return await reverseSettlementWithdrawal(db, input.reference, ctx.user.id);
        } catch (error) {
          throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Settlement withdrawal reversal failed." });
        }
      }),
  }),
  transactions: router({
    exportCsv: adminProcedure.input(transactionExportFilterSchema).query(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      const rows = await listTransactionExportRows(input);
      return { fileName: transactionExportFileName("admin"), mimeType: "text/csv;charset=utf-8", rowCount: rows.length, csv: serializeTransactionExportCsv(rows) };
    }),
  }),
  listFailedOrdersForReview: adminProcedure
    .input(z.object({ page: z.number().int().min(1).default(1), limit: z.number().int().min(1).max(100).default(25), orderType: z.enum(["data", "bill"]).optional() }))
    .query(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      return listFailedOrdersForRefundReview(input);
    }),
  markRefundForManualReview: adminProcedure
    .input(z.object({ orderReference: z.string().trim().min(1).max(80), orderType: z.enum(["data", "bill"]), reason: z.string().trim().min(10).max(10000) }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      try { return await markRefundForManualReview(input); } catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Refund review could not be created." }); }
    }),
  resolveRefundReview: adminProcedure
    .input(z.object({ logId: z.string().trim().min(1).max(180), decision: z.enum(["approved_for_manual_refund", "rejected", "resolved_manually"]), adminNotes: z.string().trim().min(10).max(10000) }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      try { return await resolveRefundReview(input); } catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Refund review could not be resolved." }); }
    }),
  pendingRefundReviewsCount: adminProcedure.query(async ({ ctx }) => {
    await ensureAdminUser(ctx.user.id);
    return { count: await getPendingRefundReviewsCount() };
  }),
  cheapDataHubFulfillmentEvidence: adminProcedure
    .input(z.object({ startDate: z.string().optional(), endDate: z.string().optional() }).optional())
    .query(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      return getCheapDataHubFulfillmentEvidence(input);
    }),
  dryRunCheapDataHubStatus: adminProcedure
    .input(z.object({ idempotencyKey: z.string().trim().min(8).max(160), orderReference: z.string().trim().min(1).max(80), providerReference: z.string().trim().min(1).max(100), providerStatus: z.string().trim().min(1).max(64), outcome: z.enum(["accepted", "confirmed", "failed", "unknown"]), httpStatus: z.number().int().min(100).max(599).nullable(), responsePayload: z.string().max(10000), confirmationEvidence: z.string().trim().max(1000).optional(), authorized: z.literal(true), reason: z.string().trim().min(10).max(500) }))
    .query(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      return dryRunCheapDataHubManualStatus(input);
    }),
  importCheapDataHubStatus: adminProcedure
    .input(z.object({ idempotencyKey: z.string().trim().min(8).max(160), orderReference: z.string().trim().min(1).max(80), providerReference: z.string().trim().min(1).max(100), providerStatus: z.string().trim().min(1).max(64), outcome: z.enum(["accepted", "confirmed", "failed", "unknown"]), httpStatus: z.number().int().min(100).max(599).nullable(), responsePayload: z.string().max(10000), confirmationEvidence: z.string().trim().max(1000).optional(), authorized: z.literal(true), reason: z.string().trim().min(10).max(500) }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      return reconcileCheapDataHubManualStatus(input, ctx.user.id);
    }),
  walletReconciliation: adminProcedure
    .input(z.object({ startDate: z.string().optional(), endDate: z.string().optional() }).optional())
    .query(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      return getWalletReconciliation(input);
    }),
  remediateFailedWalletOrder: adminProcedure
    .input(z.object({ orderReference: z.string().min(1).max(80), confirm: z.literal(true), reason: z.string().trim().min(10).max(500) }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      return recoverFailedWalletOrderRefund(input.orderReference);
    }),
  setPlanAvailability: adminProcedure
    .input(z.object({ planId: z.number().int().positive(), isActive: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      const plan = await setPlanAvailability(input.planId, input.isActive);
      if (!plan) throw new TRPCError({ code: "NOT_FOUND", message: "Data plan not found." });
      return plan;
    }),
  createDataPlan: adminProcedure
    .input(z.object({ network: z.enum(["MTN", "Airtel", "Glo", "9mobile"]), name: z.string().trim().min(1).max(160), dataSize: z.string().trim().min(1).max(48), validity: z.string().trim().min(1).max(80), providerBundleId: z.string().trim().max(64).optional(), sellingPriceNaira: z.number().int().min(1).max(10_000_000), providerCostNaira: z.number().int().min(0).max(10_000_000), isActive: z.boolean().default(true) }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      try { return await createDataPlan(input); }
      catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Data plan could not be created." }); }
    }),
  updatePlanSellingPrice: adminProcedure
    .input(z.object({ planId: z.number().int().positive(), sellingPriceNaira: z.number().int().min(1).max(10_000_000) }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      try {
        return await updatePlanSellingPrice({ ...input, actorUserId: ctx.user.id });
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Selling price update failed." });
      }
    }),
  planPriceAudit: adminProcedure.query(async ({ ctx }) => {
    await ensureAdminUser(ctx.user.id);
    return listPlanPriceAuditLogs();
  }),
  serviceCharges: adminProcedure.query(async ({ ctx }) => {
    await ensureAdminUser(ctx.user.id);
    return listServiceCharges();
  }),
  updateServiceCharge: adminProcedure
    .input(z.object({ type: z.enum(["electricity", "cable", "airtime", "waec", "jamb", "neco"]), amountNaira: z.number().int().min(0).max(1_000_000) }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      try {
        return await updateServiceCharge({ ...input, actorUserId: ctx.user.id });
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Service charge update failed." });
      }
  }),
  apiManager: router({
    providers: adminProcedure.query(async ({ ctx }) => { await ensureAdminUser(ctx.user.id); return listProviderManager(); }),
    cheapDataHubBalance: adminProcedure.query(async ({ ctx }) => {
      await ensureAdminUser(ctx.user.id);
      const status = getCheapDataHubBalanceStatus();
      const db = await getDb();
      if (!db) return status;
      const [provider] = await db.select({ lastBalanceKobo: apiProviders.lastBalanceKobo, lastBalanceCheckedAt: apiProviders.lastBalanceCheckedAt, healthStatus: apiProviders.healthStatus, lastError: apiProviders.lastError }).from(apiProviders).where(eq(apiProviders.slug, "cheapdatahub")).limit(1);
      if (!provider?.lastBalanceCheckedAt || provider.lastBalanceKobo === null) return status;
      return { ...status, status: "verified" as const, balance: provider.lastBalanceKobo / 100, lastUpdatedAt: provider.lastBalanceCheckedAt, error: provider.lastError, requestMade: true as const };
    }),
    pendingCheapDataHubOrders: adminProcedure
      .input(z.object({ limit: z.number().int().min(1).max(100).default(50), orderReference: z.string().trim().min(1).max(80).optional() }).optional())
      .query(async ({ ctx, input }) => {
        await ensureAdminUser(ctx.user.id);
        return listCheapDataHubPendingOrders(input);
      }),
    queueMetrics: adminProcedure.query(async ({ ctx }) => {
      await ensureAdminUser(ctx.user.id);
      return getCheapDataHubQueueMetrics();
    }),
    checkCheapDataHubBalance: adminProcedure
      .input(z.object({ authorized: z.literal(true) }))
      .mutation(async ({ ctx, input }) => { await ensureAdminUser(ctx.user.id); try { const result = await fetchCheapDataHubBalance(input); await recordCheapDataHubBalance(result); return result; } catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "CheapDataHub balance check failed." }); } }),
    saveProvider: adminProcedure
      .input(z.object({ id: z.number().int().positive().optional(), slug: z.string().trim().min(2).max(64), displayName: z.string().trim().min(2).max(120), baseUrl: z.string().trim().url().or(z.literal("")), credentialSecretName: z.string().trim().regex(/^[A-Z][A-Z0-9_]{2,119}$/), enabled: z.boolean(), isPrimary: z.boolean() }))
      .mutation(async ({ ctx, input }) => { await ensureAdminUser(ctx.user.id); try { return await saveProvider(input); } catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Provider could not be saved." }); } }),
    saveMapping: adminProcedure
      .input(z.object({ providerId: z.number().int().positive(), service: z.enum(UNIVERSAL_SERVICES), providerEndpoint: z.string().trim().min(1).max(160), enabled: z.boolean() }))
      .mutation(async ({ ctx, input }) => { await ensureAdminUser(ctx.user.id); try { return await saveServiceMapping(input, ctx.user.id); } catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Service mapping could not be saved." }); } }),
    mappingAudit: adminProcedure
      .input(z.object({ providerId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => { await ensureAdminUser(ctx.user.id); return listMappingAuditLogs(input.providerId); }),
    testConnection: adminProcedure
      .input(z.object({ providerId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => { await ensureAdminUser(ctx.user.id); try { return await testProviderConnection(input.providerId); } catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Provider connection test failed." }); } }),
    health: adminProcedure
      .input(z.object({ providerId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => { await ensureAdminUser(ctx.user.id); return listProviderHealth(input.providerId); }),
    pricingProposals: adminProcedure.query(async ({ ctx }) => { await ensureAdminUser(ctx.user.id); return listPricingProposals(); }),
    generatePricingProposals: adminProcedure.mutation(async ({ ctx }) => { await ensureAdminUser(ctx.user.id); return generatePricingProposals(); }),
  }),
  reconciliationHistory: adminProcedure
    .input(z.object({ page: z.number().int().min(1).default(1), pageSize: z.number().int().min(1).max(100).default(25), startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), status: z.enum(["completed", "failed"]).optional(), outcome: z.enum(RECONCILIATION_OUTCOMES).optional() }).optional())
    .query(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      try { return await listReconciliationHistory(input); } catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Reconciliation history could not be loaded." }); }
    }),
  reconciliationRunDetail: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      const detail = await getReconciliationRunDetail(input.id);
      if (!detail) throw new TRPCError({ code: "NOT_FOUND", message: "Reconciliation run not found." });
      return detail;
    }),
  scheduleReconciliation: adminProcedure
    .input(z.object({ cron: z.string().trim().regex(/^\d+\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+$/).default(DEFAULT_RECONCILIATION_CRON) }))
    .mutation(async ({ ctx, input }) => {
      await ensureAdminUser(ctx.user.id);
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The database is not available." });
      const sessionToken = parseCookie(ctx.req.headers.cookie ?? "")[COOKIE_NAME] ?? "";
      const [existing] = await db.select().from(reconciliationSchedules).limit(1);
      try {
        if (existing?.taskUid) {
          const updated = await updateHeartbeatJob(existing.taskUid, { cron: input.cron, path: RECONCILIATION_PATH, method: "POST", enable: true, description: "Safe HAMEEL DATA transaction reconciliation" }, sessionToken);
          await db.update(reconciliationSchedules).set({ cronExpression: input.cron, enabled: true }).where(eq(reconciliationSchedules.id, existing.id));
          return { taskUid: existing.taskUid, nextExecutionAt: updated.nextExecutionAt ?? null, cron: input.cron, enabled: true };
        }
        const job = await createHeartbeatJob({ name: "hameel-data-transaction-reconciliation", cron: input.cron, path: RECONCILIATION_PATH, method: "POST", description: "Safe HAMEEL DATA transaction reconciliation" }, sessionToken);
        await db.insert(reconciliationSchedules).values({ taskUid: job.taskUid, cronExpression: input.cron, enabled: true, createdByUserId: ctx.user.id });
        return { taskUid: job.taskUid, nextExecutionAt: job.nextExecutionAt ?? null, cron: input.cron, enabled: true };
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Reconciliation schedule could not be created." });
      }
    }),
  reconciliationSchedule: adminProcedure.query(async ({ ctx }) => {
    await ensureAdminUser(ctx.user.id);
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The database is not available." });
    const [schedule] = await db.select().from(reconciliationSchedules).limit(1);
    return schedule ?? null;
  }),
});
