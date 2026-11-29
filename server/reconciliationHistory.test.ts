import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { normalizeHistoryFilters, summarizeReconciliationRun } from "./reconciliationHistory";

const file = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("reconciliation history", () => {
  it("normalizes pagination safely and preserves date/status/outcome filters", () => {
    expect(normalizeHistoryFilters({ page: 0, pageSize: 500, startDate: "2026-11-01", endDate: "2026-11-02", status: "failed", outcome: "partial" })).toEqual({ page: 1, pageSize: 100, startDate: "2026-11-01", endDate: "2026-11-02", status: "failed", outcome: "partial" });
    expect(normalizeHistoryFilters({ page: 3, pageSize: 10 })).toMatchObject({ page: 3, pageSize: 10 });
  });

  it("maps run counts and skipped reasons accurately without leaking provider credentials", () => {
    const result = summarizeReconciliationRun({ id: 7, taskUid: "task-7", status: "failed", outcome: "partial", startedAt: new Date("2026-11-02T10:00:00.000Z"), completedAt: new Date("2026-11-02T10:00:03.000Z"), scannedCount: 12, eligibleCount: 4, retriedCount: 2, resolvedCount: 1, pendingCount: 6, failedAttemptCount: 1, skippedCount: 5, errorCount: 1, skippedReasons: JSON.stringify({ too_recent: 2, retry_disabled: 3 }), errorSummary: "Authorization: Bearer SUPERSECRET token=TOPSECRET", createdAt: new Date("2026-11-02T10:00:00.000Z") });
    expect(result).toMatchObject({ id: 7, scannedCount: 12, resolvedCount: 1, pendingCount: 6, failedAttemptCount: 1, skippedCount: 5, skippedReasons: { too_recent: 2, retry_disabled: 3 } });
    expect(result.errorSummary).toContain("[redacted]");
    expect(result.errorSummary).not.toContain("SUPERSECRET");
    expect(result.errorSummary).not.toContain("TOPSECRET");
  });

  it("keeps history procedures Admin-only and exposes pagination/filter inputs", () => {
    const router = file("server/featureRouters/admin.ts");
    const page = file("client/src/pages/AdminReconciliationHistory.tsx");
    expect(router).toContain("reconciliationHistory: adminProcedure");
    expect(router).toContain("reconciliationRunDetail: adminProcedure");
    expect(router).toContain("ensureAdminUser(ctx.user.id)");
    expect(router).toContain("startDate");
    expect(router).toContain("outcome");
    expect(page).toContain("From date");
    expect(page).toContain("To date");
    expect(page).toContain("Page {history.data?.pagination.page");
    expect(page).toContain("Inspect");
    expect(page).toContain("Skipped reasons");
    expect(page).toContain("Error details");
  });
});
