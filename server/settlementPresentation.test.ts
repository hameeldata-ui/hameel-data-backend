import { describe, expect, it } from "vitest";
import { settlementDateTime, settlementLedgerLabel } from "../client/src/lib/settlementPresentation";

describe("Settlement Wallet Admin presentation", () => {
  it("maps ledger entries to CREDIT, WITHDRAWAL, or REVERSAL", () => {
    expect(settlementLedgerLabel({ type: "credit", narration: "Verified customer payment" })).toBe("CREDIT");
    expect(settlementLedgerLabel({ type: "debit", narration: "Settlement Wallet withdrawal SETTLE-WD-1" })).toBe("WITHDRAWAL");
    expect(settlementLedgerLabel({ type: "credit", narration: "Settlement Wallet reversal SETTLE-WD-1" })).toBe("REVERSAL");
  });

  it("formats a ledger timestamp for display", () => {
    expect(settlementDateTime("2026-08-30T08:00:00.000Z")).toBe(new Date("2026-08-30T08:00:00.000Z").toLocaleString());
  });
});
