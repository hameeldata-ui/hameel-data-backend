import { and, count, desc, eq, gte, lte } from "drizzle-orm";
import { reconciliationRuns } from "../drizzle/schema";
import { BusinessRuleError, getDb } from "./db";

export const RECONCILIATION_OUTCOMES = ["clean", "partial", "failed", "no_action"] as const;
export type ReconciliationOutcome = typeof RECONCILIATION_OUTCOMES[number];
export type ReconciliationHistoryFilters = {
  page: number;
  pageSize: number;
  startDate?: string;
  endDate?: string;
  status?: "completed" | "failed";
  outcome?: ReconciliationOutcome;
};

function parseDate(value: string, endOfDay = false) {
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  if (Number.isNaN(date.getTime())) throw new BusinessRuleError("Invalid reconciliation history date filter.");
  return date;
}

function safeText(value: string | null) {
  if (!value) return null;
  return value.replace(/authorization\s*:\s*bearer\s+[^\s,;}]+/gi, "authorization: [redacted]").replace(/(api[_-]?key|token|secret)\s*[:=]\s*[^\s,;}]+/gi, "$1: [redacted]").slice(0, 4000);
}

export type ReconciliationHistoryItem = {
  id: number;
  taskUid: string | null;
  status: "completed" | "failed";
  outcome: ReconciliationOutcome;
  startedAt: Date;
  completedAt: Date | null;
  scannedCount: number;
  resolvedCount: number;
  pendingCount: number;
  failedAttemptCount: number;
  skippedCount: number;
  retriedCount: number;
  eligibleCount: number;
  errorCount: number;
  skippedReasons: Record<string, number>;
  errorSummary: string | null;
};

export function summarizeReconciliationRun(row: typeof reconciliationRuns.$inferSelect): ReconciliationHistoryItem {
  let skippedReasons: Record<string, number> = {};
  try {
    const parsed = row.skippedReasons ? JSON.parse(row.skippedReasons) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const entries = Object.entries(parsed).filter(([, value]) => typeof value === "number" && Number.isFinite(value) && value >= 0) as Array<[string, number]>;
      skippedReasons = Object.fromEntries(entries);
    }
  } catch {
    skippedReasons = { unavailable: row.skippedCount };
  }
  return {
    id: row.id,
    taskUid: row.taskUid,
    status: row.status,
    outcome: row.outcome,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    scannedCount: row.scannedCount,
    resolvedCount: row.resolvedCount,
    pendingCount: row.pendingCount,
    failedAttemptCount: row.failedAttemptCount,
    skippedCount: row.skippedCount,
    retriedCount: row.retriedCount,
    eligibleCount: row.eligibleCount,
    errorCount: row.errorCount,
    skippedReasons,
    errorSummary: safeText(row.errorSummary),
  };
}

export function normalizeHistoryFilters(input: Partial<ReconciliationHistoryFilters> = {}): ReconciliationHistoryFilters {
  return {
    page: Math.max(1, Math.floor(input.page ?? 1)),
    pageSize: Math.min(100, Math.max(1, Math.floor(input.pageSize ?? 25))),
    startDate: input.startDate,
    endDate: input.endDate,
    status: input.status,
    outcome: input.outcome,
  };
}

export async function listReconciliationHistory(input: Partial<ReconciliationHistoryFilters> = {}) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const filters = normalizeHistoryFilters(input);
  const conditions = [
    ...(filters.startDate ? [gte(reconciliationRuns.startedAt, parseDate(filters.startDate))] : []),
    ...(filters.endDate ? [lte(reconciliationRuns.startedAt, parseDate(filters.endDate, true))] : []),
    ...(filters.status ? [eq(reconciliationRuns.status, filters.status)] : []),
    ...(filters.outcome ? [eq(reconciliationRuns.outcome, filters.outcome)] : []),
  ];
  const where = conditions.length ? and(...conditions) : undefined;
  const offset = (filters.page - 1) * filters.pageSize;
  const [rows, totals] = await Promise.all([
    db.select().from(reconciliationRuns).where(where).orderBy(desc(reconciliationRuns.startedAt)).limit(filters.pageSize).offset(offset),
    db.select({ total: count() }).from(reconciliationRuns).where(where),
  ]);
  const total = Number(totals[0]?.total ?? 0);
  return { items: rows.map(summarizeReconciliationRun), pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) } };
}

export async function getReconciliationRunDetail(id: number) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [row] = await db.select().from(reconciliationRuns).where(eq(reconciliationRuns.id, id)).limit(1);
  return row ? summarizeReconciliationRun(row) : null;
}
