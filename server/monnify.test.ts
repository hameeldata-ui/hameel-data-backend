import { afterEach, describe, expect, it, vi } from "vitest";
import { initializeMonnifyTransaction, verifyMonnifyTransaction } from "./monnify";

describe("Monnify wallet-funding client", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("authenticates, initializes NGN checkout, and verifies a paid reference with mocked HTTP", async () => {
    vi.stubEnv("MONNIFY_API_KEY", "test-api-key");
    vi.stubEnv("MONNIFY_SECRET_KEY", "test-secret-key");
    vi.stubEnv("MONNIFY_CONTRACT_CODE", "test-contract");
    vi.stubEnv("MONNIFY_BASE_URL", "https://api.monnify.com");

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        requestSuccessful: true,
        responseBody: { accessToken: "mock-token", expiresIn: 3600 },
      }), { status: 200, headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        requestSuccessful: true,
        responseBody: {
          transactionReference: "MNF-TRANSACTION-1",
          paymentReference: "TOPUP-REFERENCE-1",
          checkoutUrl: "https://checkout.monnify.com/MNF-TRANSACTION-1",
          enabledPaymentMethod: ["CARD", "ACCOUNT_TRANSFER", "USSD", "PHONE_NUMBER"],
        },
      }), { status: 200, headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        requestSuccessful: true,
        responseBody: {
          transactionReference: "MNF-TRANSACTION-1",
          paymentReference: "TOPUP-REFERENCE-1",
          paymentStatus: "PAID",
          amountPaid: 1000,
          currencyCode: "NGN",
          paidOn: "2026-11-10T00:00:00.000Z",
        },
      }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const initialized = await initializeMonnifyTransaction({
      email: "customer@example.com",
      amountKobo: 100_000,
      paymentReference: "TOPUP-REFERENCE-1",
      redirectUrl: "https://hameeldata.com/wallet/add-money/complete",
      metadata: { purpose: "wallet_topup" },
    });
    expect(initialized.checkoutUrl).toContain("checkout.monnify.com");
    expect(initialized.enabledPaymentMethods).toEqual(["CARD", "ACCOUNT_TRANSFER", "USSD", "PHONE_NUMBER"]);

    const verification = await verifyMonnifyTransaction("TOPUP-REFERENCE-1");
    expect(verification.status).toBe("PAID");
    expect(verification.amountKobo).toBe(100_000);
    expect(verification.currency).toBe("NGN");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]?.[1]?.body).toContain('"currencyCode":"NGN"');
    expect(fetchMock.mock.calls[1]?.[1]?.body).toContain('"paymentMethods":["CARD","ACCOUNT_TRANSFER","USSD","PHONE_NUMBER"]');
  });

  it("queries Monnify by its generated transaction reference when supplied", async () => {
    vi.stubEnv("MONNIFY_API_KEY", "test-api-key");
    vi.stubEnv("MONNIFY_SECRET_KEY", "test-secret-key");
    vi.stubEnv("MONNIFY_CONTRACT_CODE", "test-contract");
    vi.stubEnv("MONNIFY_BASE_URL", "https://api.monnify.com");

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/auth/login")) {
        return new Response(JSON.stringify({
          requestSuccessful: true,
          responseBody: { accessToken: "mock-token", expiresIn: 3600 },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        requestSuccessful: true,
        responseBody: {
          transactionReference: "MNFY|67|20261110122845|176947",
          paymentReference: "TOPUP-REFERENCE-2",
          paymentStatus: "PAID",
          amountPaid: 100,
          currencyCode: "NGN",
        },
      }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const verification = await verifyMonnifyTransaction("MNFY|67|20261110122845|176947", "transactionReference");
    expect(verification.status).toBe("PAID");
    expect(verification.amountKobo).toBe(10_000);
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes("transactionReference=MNFY%7C67%7C20261110122845%7C176947"))).toBe(true);
  });
});
