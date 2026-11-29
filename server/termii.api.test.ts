import { describe, expect, it } from "vitest";

describe("Termii live credential preflight", () => {
  it("authenticates against the read-only balance endpoint", async () => {
    const apiKey = process.env.TERMII_API_KEY?.trim();
    expect(apiKey, "TERMII_API_KEY must be configured server-side").toBeTruthy();
    expect(process.env.TERMII_SENDER_ID).toBe("OE Alert");

    const response = await fetch(`https://api.ng.termii.com/api/get-balance?api_key=${encodeURIComponent(apiKey!)}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    expect(response.ok, `Termii balance preflight failed with HTTP ${response.status}`).toBe(true);
    const body = await response.json() as { balance?: unknown; currency?: unknown };
    expect(typeof body.balance).toBe("number");
    expect(body.currency).toBe("NGN");
  }, 30_000);
});
