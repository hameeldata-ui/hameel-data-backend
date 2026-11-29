import crypto from "crypto";
import { afterEach, describe, expect, it } from "vitest";
import { getPaystackSecret } from "./paystack";
import { isValidPaystackSignature } from "./webhooks";

describe("Paystack webhook signatures", () => {
  const originalSecret = process.env.PAYSTACK_SECRET_KEY;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = originalSecret;
  });

  it("accepts only the matching SHA-512 signature for an exact request payload", () => {
    const body = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: "TOPUP-123" } }));
    const secret = "test-webhook-secret";
    const signature = crypto.createHmac("sha512", secret).update(body).digest("hex");
    expect(isValidPaystackSignature(body, signature, secret)).toBe(true);
    expect(isValidPaystackSignature(body, signature, "different-secret")).toBe(false);
    expect(isValidPaystackSignature(Buffer.from("changed"), signature, secret)).toBe(false);
  });

  it.each(["sk_test_webhook-secret", "sk_live_webhook-secret"])("selects the configured %s secret for webhook verification", secret => {
    process.env.PAYSTACK_SECRET_KEY = secret;
    expect(getPaystackSecret()).toBe(secret);
    const body = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: "PAY-123" } }));
    const signature = crypto.createHmac("sha512", secret).update(body).digest("hex");
    expect(isValidPaystackSignature(body, signature, getPaystackSecret())).toBe(true);
  });
});
