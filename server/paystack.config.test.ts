import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  getPaystackMode,
  getPaystackSecret,
  isPaystackConfigured,
  isPaystackLiveSecret,
  isPaystackTestSecret,
} from "./paystack";
import { canVerifyInitializedPayment, isExactPaystackPayment } from "./safeguards";

const originalSecret = process.env.PAYSTACK_SECRET_KEY;

function setSecret(value: string | undefined) {
  if (value === undefined) delete process.env.PAYSTACK_SECRET_KEY;
  else process.env.PAYSTACK_SECRET_KEY = value;
}

afterEach(() => setSecret(originalSecret));

describe("Paystack server-side secret mode gate", () => {
  it("accepts a valid TEST secret and returns test mode", () => {
    setSecret("sk_test_example_only");
    expect(isPaystackTestSecret(process.env.PAYSTACK_SECRET_KEY)).toBe(true);
    expect(isPaystackLiveSecret(process.env.PAYSTACK_SECRET_KEY)).toBe(false);
    expect(getPaystackMode()).toBe("test");
    expect(getPaystackSecret()).toBe("sk_test_example_only");
    expect(isPaystackConfigured()).toBe(true);
  });

  it("accepts a valid LIVE secret and returns live mode", () => {
    setSecret("sk_live_example_only");
    expect(isPaystackTestSecret(process.env.PAYSTACK_SECRET_KEY)).toBe(false);
    expect(isPaystackLiveSecret(process.env.PAYSTACK_SECRET_KEY)).toBe(true);
    expect(getPaystackMode()).toBe("live");
    expect(getPaystackSecret()).toBe("sk_live_example_only");
    expect(isPaystackConfigured()).toBe(true);
  });

  it("rejects invalid and empty secret formats", () => {
    for (const value of [undefined, "", "pk_live_example", "secret", "sk_test", "sk_live"]) {
      setSecret(value);
      expect(getPaystackMode()).toBeUndefined();
      expect(getPaystackSecret()).toBeUndefined();
      expect(isPaystackConfigured()).toBe(false);
    }
  });

  it("does not expose the server secret through client source", () => {
    const clientRoot = join(process.cwd(), "client");
    const files = readdirSync(clientRoot, { recursive: true })
      .filter((entry): entry is string => typeof entry === "string" && /\.(ts|tsx|js|jsx|html)$/.test(entry));
    const clientText = files.map(file => readFileSync(join(clientRoot, file), "utf8")).join("\n");
    expect(clientText).not.toContain("PAYSTACK_SECRET_KEY");
    expect(clientText).not.toMatch(/sk_(test|live)_/);
  });

  it("keeps exact verification and initialized-state guards protected", () => {
    expect(canVerifyInitializedPayment("initialized")).toBe(true);
    expect(canVerifyInitializedPayment("verified")).toBe(false);
    expect(canVerifyInitializedPayment("failed")).toBe(false);
    expect(isExactPaystackPayment(
      { reference: "PAY-123", amountKobo: 50000, currency: "NGN" },
      { reference: "PAY-123", amountKobo: 50000, currency: "NGN", status: "success" },
    )).toBe(true);
    expect(isExactPaystackPayment(
      { reference: "PAY-123", amountKobo: 50000, currency: "NGN" },
      { reference: "PAY-123", amountKobo: 49900, currency: "NGN", status: "success" },
    )).toBe(false);
  });
});

void join;
