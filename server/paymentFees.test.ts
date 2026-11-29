import { describe, expect, it } from "vitest";
import { calculatePaystackFeeKobo, calculatePaystackTotalKobo, calculateWalletAirtimeFeeKobo, calculateWalletAirtimeTotalKobo } from "../shared/paymentFees";

describe("payment fee rules", () => {
  it("charges Airtime Wallet purchases 9%", () => {
    expect(calculateWalletAirtimeFeeKobo(10_000)).toBe(900);
    expect(calculateWalletAirtimeTotalKobo(10_000)).toBe(10_900);
    expect(calculateWalletAirtimeFeeKobo(20_000)).toBe(1_800);
  });

  it("shows the requested Paystack pass-through example", () => {
    expect(calculatePaystackFeeKobo(50_000)).toBe(10_750);
    expect(calculatePaystackTotalKobo(50_000)).toBe(60_750);
  });

  it("caps the Paystack fee at ₦2,000", () => {
    expect(calculatePaystackFeeKobo(20_000_000)).toBe(200_000);
  });
});
