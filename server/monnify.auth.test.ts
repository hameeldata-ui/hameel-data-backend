import { describe, expect, it } from "vitest";

const required = ["MONNIFY_API_KEY", "MONNIFY_SECRET_KEY", "MONNIFY_BASE_URL"] as const;
const hasCredentials = required.every(name => Boolean(process.env[name]?.trim()));

describe("Monnify server authentication", () => {
  it.skipIf(!hasCredentials)("obtains a bearer token from the Live auth endpoint without creating a transaction", async () => {
    const apiKey = process.env.MONNIFY_API_KEY!.trim();
    const secretKey = process.env.MONNIFY_SECRET_KEY!.trim();
    const baseUrl = process.env.MONNIFY_BASE_URL!.trim().replace(/\/+$/, "");
    const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${apiKey}:${secretKey}`).toString("base64")}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    });
    const body = await response.json().catch(() => ({})) as { requestSuccessful?: unknown; responseBody?: { accessToken?: unknown } };
    expect(response.ok).toBe(true);
    expect(body.requestSuccessful).toBe(true);
    expect(typeof body.responseBody?.accessToken).toBe("string");
    expect(String(body.responseBody?.accessToken ?? "").length).toBeGreaterThan(20);
  }, 30_000);
});
