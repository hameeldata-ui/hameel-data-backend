import { describe, expect, it } from "vitest";

describe.skipIf(process.env.RESEND_VALIDATE !== "1")("Resend OTP delivery credential", () => {
  it("accepts the configured key for a read-only domains request", async () => {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    expect(apiKey, "RESEND_API_KEY must be configured for this validation").toBeTruthy();
    const response = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${apiKey}` } });
    expect(response.status).toBe(200);
    await response.arrayBuffer();
  }, 15_000);
});
