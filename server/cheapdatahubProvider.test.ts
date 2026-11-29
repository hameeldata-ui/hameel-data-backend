import { afterEach, describe, expect, it, vi } from "vitest";
import { CHEAPDATAHUB_BASE_URL, CHEAPDATAHUB_ENDPOINTS, assertCheapDataHubBalance, cheapDataHubPost, fetchCheapDataHubBalance, getCheapDataHubBalanceStatus, purchaseCheapDataHubAirtime, purchaseCheapDataHubData } from "./cheapdatahubProvider";

afterEach(() => {
  delete process.env.CHEAPDATAHUB_API_KEY;
});

describe("CheapDataHub provider preparation", () => {
  it("exposes only documented service paths", () => {
    expect(CHEAPDATAHUB_ENDPOINTS).toEqual({
      data: "/data/purchase/",
      airtime: "/airtime/purchase/",
      electricity: "/electricity/purchase/",
      cable: "/cable/purchase/",
      educationProducts: "/exam-pin/products/",
      educationPurchase: "/exam-pin/purchase/",
      balance: "/wallet/balance/",
      transactions: "/transactions/",
    });
    expect(CHEAPDATAHUB_BASE_URL).toBe("https://www.cheapdatahub.ng/api/v1/resellers/");
  });

  it("reports missing credentials without making a balance request", () => {
    const status = getCheapDataHubBalanceStatus();
    expect(status).toMatchObject({ providerName: "CheapDataHub", status: "awaiting_credentials", balance: null, requestMade: false, credentialConfigured: false });
  });

  it("requires explicit authorization before an optional balance request", async () => {
    const fetchMock = vi.fn();
    process.env.CHEAPDATAHUB_API_KEY = "server-only-test-key";
    const status = await fetchCheapDataHubBalance({ authorized: false, fetchImpl: fetchMock });
    expect(status.requestMade).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("parses documented status, reference, and wallet response shapes using injected fetch only", async () => {
    process.env.CHEAPDATAHUB_API_KEY = "server-only-test-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: "true", reference: "CDH-123", message: "Airtime delivered successfully" }), { status: 200 }));
    const result = await cheapDataHubPost("/airtime/purchase/", { provider_id: 1, phone_number: "08012345678", amount: 100 }, fetchMock);
    expect(result).toMatchObject({ httpStatus: 200, success: true, providerReference: "CDH-123", providerStatus: "true" });
    expect(fetchMock).toHaveBeenCalledWith(`${CHEAPDATAHUB_BASE_URL}airtime/purchase/`, expect.objectContaining({ method: "POST", headers: expect.objectContaining({ Authorization: "Bearer server-only-test-key" }) }));
  });

  it("captures Airtime references returned inside provider details", async () => {
    process.env.CHEAPDATAHUB_API_KEY = "server-only-test-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: true, details: { id: 7059065, ident: "Airtime86687229" } }), { status: 200 }));
    const result = await cheapDataHubPost("/airtime/purchase/", { provider_id: 1, phone_number: "08012345678", amount: 100 }, fetchMock);
    expect(result).toMatchObject({ httpStatus: 200, success: true, providerReference: "7059065" });
  });

  it("uses the documented bundle_id and phone_number fields for Data", async () => {
    process.env.CHEAPDATAHUB_API_KEY = "server-only-test-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: "true", reference: "CDH-DATA-123" }), { status: 200 }));
    const result = await purchaseCheapDataHubData({ bundleId: 43, phoneNumber: "08012345678" }, fetchMock);
    expect(result).toMatchObject({ success: true, providerReference: "CDH-DATA-123" });
    expect(fetchMock).toHaveBeenCalledWith(`${CHEAPDATAHUB_BASE_URL}data/purchase/`, expect.objectContaining({ body: JSON.stringify({ bundle_id: 43, phone_number: "08012345678" }) }));
  });

  it("uses the documented Airtime provider_id, phone_number, and amount fields", async () => {
    process.env.CHEAPDATAHUB_API_KEY = "server-only-test-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: "true", reference: "CDH-AIRTIME-123" }), { status: 200 }));
    const result = await purchaseCheapDataHubAirtime({ providerId: 1, phoneNumber: "08012345678", amountNaira: 100 }, fetchMock);
    expect(result).toMatchObject({ success: true, providerReference: "CDH-AIRTIME-123" });
    expect(fetchMock).toHaveBeenCalledWith(`${CHEAPDATAHUB_BASE_URL}airtime/purchase/`, expect.objectContaining({ body: JSON.stringify({ provider_id: 1, phone_number: "08012345678", amount: 100 }) }));
  });

  it("does not treat a successful HTTP status without an explicit provider success signal as delivery", async () => {
    process.env.CHEAPDATAHUB_API_KEY = "server-only-test-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Request accepted for review" }), { status: 200 }));
    const result = await purchaseCheapDataHubData({ bundleId: 43, phoneNumber: "08012345678" }, fetchMock);
    expect(result).toMatchObject({ httpStatus: 200, success: false, providerReference: null });
  });

  it("blocks a live purchase when the verified provider balance is insufficient", async () => {
    process.env.CHEAPDATAHUB_API_KEY = "server-only-test-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: "true", data: { balance: 10 } }), { status: 200 }));
    await expect(assertCheapDataHubBalance({ amountKobo: 1001, fetchImpl: fetchMock })).rejects.toThrow("insufficient provider balance");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(`${CHEAPDATAHUB_BASE_URL}wallet/balance/`, expect.objectContaining({ method: "GET" }));
  });
});
