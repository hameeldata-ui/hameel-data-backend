import { describe, expect, it } from "vitest";

describe("Termii production credential validation", () => {
  it("accepts the configured API key for the read-only sender-ID endpoint", async () => {
    const apiKey = process.env.TERMII_API_KEY?.trim();
    expect(apiKey, "TERMII_API_KEY must be configured for this validation").toBeTruthy();

    const response = await fetch("https://api.ng.termii.com/api/sender-id", {
      method: "GET",
      headers: { Accept: "application/json", "x-api-key": apiKey! },
    });

    // A sender-ID read is non-billing and must not send an SMS. Do not print the
    // response body because Termii may include account or sender metadata.
    expect([200, 401, 403].includes(response.status)).toBe(true);
    expect(response.status, "Termii rejected the configured API key").not.toBe(401);
    expect(response.status, "Termii rejected the configured API key").not.toBe(403);
  }, 20_000);
});
