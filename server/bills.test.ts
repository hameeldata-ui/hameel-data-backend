import { beforeEach, describe, expect, it } from "vitest";
import { billFulfillmentMode, billRefundMode, validateBillInput } from "./bills";

describe("bill payment safety gates", () => {
  beforeEach(() => {
    delete process.env.BILL_FULFILLMENT_MODE;
    delete process.env.BILL_PAYSTACK_REFUND_MODE;
  });

  it("defaults CheapDataHub-disabled bill fulfillment and Paystack refunds to safe non-live modes", () => {
    expect(billFulfillmentMode()).toBe("mock");
    expect(billRefundMode()).toBe("manual");
  });

  it("requires exactly 11 meter digits and at least 10 smartcard digits", () => {
    const base = { userId: 1, email: "customer@example.com", billAmountNaira: 5000, recipientPhoneNumber: "08031234567", idempotencyKey: "bill-idempotency-1", callbackUrl: "https://example.com/callback" };
    expect(() => validateBillInput({ ...base, service: "electricity", accountReference: "1234567890" })).toThrow("exactly 11 digits");
    expect(validateBillInput({ ...base, service: "electricity", accountReference: "12345678901" })).toBe("08031234567");
    expect(() => validateBillInput({ ...base, service: "cable", accountReference: "123456789" })).toThrow("at least 10 digits");
    expect(validateBillInput({ ...base, service: "cable", accountReference: "1234567890" })).toBe("08031234567");
  });

  it("keeps WAEC, JAMB, and NECO blocked from payment initialization", () => {
    const base = { userId: 1, email: "customer@example.com", billAmountNaira: 2800, recipientPhoneNumber: "08031234567", idempotencyKey: "bill-idempotency-2", callbackUrl: "https://example.com/callback" };
    expect(() => validateBillInput({ ...base, service: "waec" })).toThrow("coming soon");
    expect(() => validateBillInput({ ...base, service: "jamb" })).toThrow("coming soon");
    expect(() => validateBillInput({ ...base, service: "neco" })).toThrow("coming soon");
  });
});
