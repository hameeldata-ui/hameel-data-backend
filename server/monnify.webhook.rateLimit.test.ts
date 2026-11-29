import express from "express";
import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

const { registerPaymentWebhooks } = await import("./webhooks");

describe("Monnify webhook production rate limit", () => {
  const originalLimit = process.env.MONNIFY_WEBHOOK_RATE_LIMIT;
  const originalSecret = process.env.MONNIFY_SECRET_KEY;

  afterEach(() => {
    if (originalLimit === undefined) delete process.env.MONNIFY_WEBHOOK_RATE_LIMIT;
    else process.env.MONNIFY_WEBHOOK_RATE_LIMIT = originalLimit;
    if (originalSecret === undefined) delete process.env.MONNIFY_SECRET_KEY;
    else process.env.MONNIFY_SECRET_KEY = originalSecret;
  });

  it("enforces the configured 120-request production limit before signature processing", async () => {
    process.env.MONNIFY_WEBHOOK_RATE_LIMIT = "120";
    process.env.MONNIFY_SECRET_KEY = "rate-limit-test-secret";

    const app = express();
    registerPaymentWebhooks(app);
    const server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");

    try {
      const url = `http://127.0.0.1:${address.port}/api/monnify/webhook`;
      const statuses: number[] = [];
      for (let index = 0; index < 121; index += 1) {
        const response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        statuses.push(response.status);
      }
      expect(statuses.slice(0, 120).every(status => status === 401)).toBe(true);
      expect(statuses[120]).toBe(429);
    } finally {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
});
