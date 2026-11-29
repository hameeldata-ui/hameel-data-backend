import crypto from "crypto";
import { describe, expect, it } from "vitest";
import { isValidMonnifySignature, parseMonnifyWebhook } from "./monnify";

describe("Monnify webhook security", () => {
  const secret = "monnify-test-secret";
  const body = Buffer.from(JSON.stringify({
    eventType: "SUCCESSFUL_TRANSACTION",
    eventData: {
      paymentReference: "TOPUP-REFERENCE-1",
      transactionReference: "MNFY|01|TEST|000001",
      paymentStatus: "PAID",
      amountPaid: 1000,
      currency: "NGN",
    },
  }));

  it("accepts the exact HMAC-SHA512 body signature", () => {
    const signature = crypto.createHmac("sha512", secret).update(body).digest("hex");
    expect(isValidMonnifySignature(body, signature, secret)).toBe(true);
    expect(isValidMonnifySignature(Buffer.from(`${body.toString()} `), signature, secret)).toBe(false);
    expect(isValidMonnifySignature(body, signature.slice(0, -1), secret)).toBe(false);
  });

  it("parses successful collection events without trusting them as payment proof", () => {
    const event = parseMonnifyWebhook(body);
    expect(event?.eventType).toBe("SUCCESSFUL_TRANSACTION");
    expect(event?.eventData?.paymentReference).toBe("TOPUP-REFERENCE-1");
    expect(parseMonnifyWebhook(Buffer.from("not-json"))).toBeUndefined();
    expect(parseMonnifyWebhook(Buffer.from(JSON.stringify({ eventType: "SUCCESSFUL_TRANSACTION" })))).toBeUndefined();
  });
});
