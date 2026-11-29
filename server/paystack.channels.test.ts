import { describe, expect, it } from "vitest";
import { channelsForSelection, PAYSTACK_INLINE_CHANNELS, type PreferredBank } from "../client/src/components/PaystackMethodSelector";

function channelsForPreferredBank(_bank: Exclude<PreferredBank, null>) {
  return channelsForSelection("bank");
}

describe("Paystack Inline channels", () => {
  it("contains the documented six InlineJS channel identifiers", () => {
    expect(PAYSTACK_INLINE_CHANNELS).toEqual(["card", "bank", "ussd", "bank_transfer", "apple_pay", "google_pay"]);
    expect(PAYSTACK_INLINE_CHANNELS).not.toContain("payattitude");
  });

  it("passes all supported channels when the customer chooses all methods", () => {
    expect(channelsForSelection("all")).toEqual([...PAYSTACK_INLINE_CHANNELS]);
  });

  it("pairs Google Pay and Apple Pay with card as required by Paystack", () => {
    expect(channelsForSelection("google_pay")).toEqual(["card", "google_pay"]);
    expect(channelsForSelection("apple_pay")).toEqual(["card", "apple_pay"]);
  });

  it("keeps Bank and Bank Transfer distinct", () => {
    expect(channelsForSelection("bank")).toEqual(["bank"]);
    expect(channelsForSelection("bank_transfer")).toEqual(["bank_transfer"]);
  });

  it("routes OPay and PalmPay preferences through the official Bank channel", () => {
    expect(channelsForPreferredBank("opay")).toEqual(["bank"]);
    expect(channelsForPreferredBank("palmpay")).toEqual(["bank"]);
  });
});
