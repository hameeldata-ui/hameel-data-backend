import { describe, expect, it } from "vitest";
import { allocateMonnifyFirstDebit, totalWalletBalanceKobo } from "../shared/walletAllocation";

describe("Monnify-first wallet allocation", () => {
  it("uses Monnify first and then the user-transfer balance", () => {
    const first = allocateMonnifyFirstDebit({ monnify: 500_000, user_transfer: 500_000 }, 490_000);
    expect(first).toMatchObject({
      fromMonnifyKobo: 490_000,
      fromUserTransferKobo: 0,
      remainingMonnifyKobo: 10_000,
      remainingUserTransferKobo: 500_000,
    });

    const second = allocateMonnifyFirstDebit(
      { monnify: first.remainingMonnifyKobo, user_transfer: first.remainingUserTransferKobo },
      60_000,
    );
    expect(second).toMatchObject({
      fromMonnifyKobo: 10_000,
      fromUserTransferKobo: 50_000,
      remainingMonnifyKobo: 0,
      remainingUserTransferKobo: 450_000,
    });
  });

  it("reports the combined total without mutating either source", () => {
    const balances = { monnify: 500_000, user_transfer: 500_000 } as const;
    expect(totalWalletBalanceKobo(balances)).toBe(1_000_000);
    expect(balances).toEqual({ monnify: 500_000, user_transfer: 500_000 });
  });

  it("rejects a purchase larger than both source balances", () => {
    expect(() => allocateMonnifyFirstDebit({ monnify: 100, user_transfer: 200 }, 301)).toThrow(
      "Insufficient wallet balance.",
    );
  });
});
