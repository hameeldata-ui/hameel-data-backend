import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { filterTransactionExportRows, mapTransactionExportRows, serializeTransactionExportCsv, type TransactionExportRow } from "./transactionExport";

const ensureAdminUserMock = vi.hoisted(() => vi.fn());
const listTransactionExportRowsMock = vi.hoisted(() => vi.fn());

vi.mock("./db", () => ({
  BusinessRuleError: class BusinessRuleError extends Error {},
  createWalletDataOrder: vi.fn(),
  ensureAdminUser: ensureAdminUserMock,
  ensureCustomerAccount: vi.fn(),
  getAdminOverview: vi.fn(),
  getCheapDataHubFulfillmentEvidence: vi.fn(),
  getCustomerAccount: vi.fn(),
  getCustomerOrder: vi.fn(),
  getWalletReconciliation: vi.fn(),
  listActivePlans: vi.fn(),
  listCustomerOrders: vi.fn(),
  listCustomerTransactions: vi.fn(),
  listFullCustomerOrders: vi.fn(),
  listFullCustomerTransactions: vi.fn(),
  listTransactionExportRows: listTransactionExportRowsMock,
  recoverFailedWalletOrderRefund: vi.fn(),
  setPlanAvailability: vi.fn(),
  updateCustomerProfile: vi.fn(),
}));

vi.mock("./fulfillment", () => ({ dispatchDataFulfillment: vi.fn() }));
vi.mock("./notifications", () => ({
  getNotificationPreferences: vi.fn(),
  listCustomerNotifications: vi.fn(),
  markAllCustomerNotificationsRead: vi.fn(),
  markCustomerNotificationRead: vi.fn(),
  setNotificationSound: vi.fn(),
}));

import { adminRouter } from "./featureRouters/admin";
import { customerRouter } from "./featureRouters/customer";

const rows: TransactionExportRow[] = [
  {
    reference: "WLT-1",
    createdAt: new Date("2026-08-28T00:00:00.000Z"),
    type: "topup",
    amountKobo: 100_000,
    direction: "credit",
    status: "completed",
    balanceAfterKobo: 150_000,
    narration: "Paystack top-up",
    relatedOrderReference: null,
  },
  {
    reference: "WLT-2",
    createdAt: new Date("2026-08-28T23:59:59.999Z"),
    type: "purchase",
    amountKobo: 12_000,
    direction: "debit",
    status: "completed",
    balanceAfterKobo: 138_000,
    narration: '=HYPERLINK("https://invalid.example","quoted")\nline',
    relatedOrderReference: "DVH-1",
  },
  {
    reference: "WLT-3",
    createdAt: new Date("2026-08-29T00:00:00.000Z"),
    type: "refund",
    amountKobo: 12_000,
    direction: "credit",
    status: "reversed",
    balanceAfterKobo: 150_000,
    narration: "Refund",
    relatedOrderReference: "DVH-1",
  },
];

function context(role: "user" | "admin", id: number): TrpcContext {
  return {
    user: { id, openId: `${role}-${id}`, name: role, email: `${role}@example.com`, loginMethod: "manus", role, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("transaction CSV export", () => {
  beforeEach(() => {
    ensureAdminUserMock.mockReset();
    listTransactionExportRowsMock.mockReset();
  });

  it("returns headers only for an empty export", () => {
    expect(serializeTransactionExportCsv([])).toBe("transaction_reference,date_time_utc,type,amount_ngn,direction,status,balance_after_ngn,narration,related_order_reference");
  });

  it("escapes quotes and newlines and neutralizes spreadsheet formulas", () => {
    const csv = serializeTransactionExportCsv([rows[1]]);
    expect(csv).toContain('"\'=HYPERLINK(""https://invalid.example"",""quoted"")\nline"');
    expect(csv).toContain("DVH-1");
    expect(csv).not.toContain("api_key");
    expect(csv).not.toContain("token");
  });

  it("applies inclusive UTC date, status, and type filters", () => {
    expect(filterTransactionExportRows(rows, { startDate: "2026-08-28", endDate: "2026-08-28", status: "completed", type: "purchase" })).toEqual([rows[1]]);
  });

  it("exports only explicitly selected transaction references while preserving other filters", () => {
    expect(filterTransactionExportRows(rows, { references: ["WLT-2"], status: "completed" })).toEqual([rows[1]]);
    expect(serializeTransactionExportCsv(filterTransactionExportRows(rows, { references: ["WLT-2"] }))).not.toContain("WLT-1");
  });

  it("maps direct and refund order references without leaking an unowned order", () => {
    const mapped = mapTransactionExportRows([
      { ...rows[1], id: 21, idempotencyKey: "wallet:owned" },
      { ...rows[2], id: 22, idempotencyKey: "wallet-refund:DVH-OWNED" },
      { ...rows[2], id: 23, reference: "WLT-FOREIGN-REFUND", idempotencyKey: "wallet-refund:DVH-FOREIGN" },
    ], [{ reference: "DVH-OWNED", walletTransactionId: 21 }]);
    expect(mapped.map(row => row.relatedOrderReference)).toEqual(["DVH-OWNED", "DVH-OWNED", null]);
  });

  it("rejects a customer from the Admin export before querying transactions", async () => {
    const caller = adminRouter.createCaller(context("user", 91));
    await expect(caller.transactions.exportCsv(undefined)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(ensureAdminUserMock).not.toHaveBeenCalled();
    expect(listTransactionExportRowsMock).not.toHaveBeenCalled();
  });

  it("authorizes an Admin export and returns only the safe CSV contract", async () => {
    ensureAdminUserMock.mockResolvedValue({ id: 1 });
    listTransactionExportRowsMock.mockResolvedValue([rows[0]]);
    const result = await adminRouter.createCaller(context("admin", 1)).transactions.exportCsv({ status: "completed" });
    expect(ensureAdminUserMock).toHaveBeenCalledWith(1);
    expect(listTransactionExportRowsMock).toHaveBeenCalledWith({ status: "completed" });
    expect(result.rowCount).toBe(1);
    expect(result.csv).toContain("WLT-1");
    expect(result.csv).not.toContain("idempotency");
  });

  it("forces customer exports to the authenticated customer ID", async () => {
    listTransactionExportRowsMock.mockResolvedValue([rows[1]]);
    const result = await customerRouter.createCaller(context("user", 91)).transactions.exportCsv({ type: "purchase", references: ["WLT-2"] });
    expect(listTransactionExportRowsMock).toHaveBeenCalledWith({ type: "purchase", references: ["WLT-2"] }, 91);
    expect(result.rowCount).toBe(1);
    expect(result.csv).toContain("DVH-1");
  });

  it("keeps selected Admin exports behind the existing Admin authorization", async () => {
    ensureAdminUserMock.mockResolvedValue({ id: 1 });
    listTransactionExportRowsMock.mockResolvedValue([rows[1]]);
    const result = await adminRouter.createCaller(context("admin", 1)).transactions.exportCsv({ references: ["WLT-2"] });
    expect(ensureAdminUserMock).toHaveBeenCalledWith(1);
    expect(listTransactionExportRowsMock).toHaveBeenCalledWith({ references: ["WLT-2"] });
    expect(result.csv).toContain("WLT-2");
    expect(result.csv).not.toContain("WLT-1");
  });
});
