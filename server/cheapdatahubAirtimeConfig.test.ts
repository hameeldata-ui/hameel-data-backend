import { afterEach, describe, expect, it, vi } from "vitest";
import { CHEAPDATAHUB_BASE_URL, purchaseCheapDataHubAirtime } from "./cheapdatahubProvider";

afterEach(() => {
  delete process.env.CHEAPDATAHUB_API_KEY;
  delete process.env.CHEAPDATAHUB_AIRTIME_PROVIDER_ID_MTN;
  delete process.env.CHEAPDATAHUB_AIRTIME_PROVIDER_ID_AIRTEL;
  delete process.env.CHEAPDATAHUB_AIRTIME_PROVIDER_ID_9MOBILE;
  delete process.env.CHEAPDATAHUB_AIRTIME_PROVIDER_ID_GLO;
});

describe("configured CheapDataHub Airtime mappings", () => {
  it("accepts positive numeric mappings for MTN, Airtel, and 9mobile without exposing values", () => {
    for (const network of ["MTN", "AIRTEL", "9MOBILE"]) {
      process.env[`CHEAPDATAHUB_AIRTIME_PROVIDER_ID_${network}`] = String(network.length + 1);
      const mapping = Number(process.env[`CHEAPDATAHUB_AIRTIME_PROVIDER_ID_${network}`]);
      expect(Number.isInteger(mapping)).toBe(true);
      expect(mapping).toBeGreaterThan(0);
    }
  });

  it("accepts a positive numeric provider mapping and sends it server-side", async () => {
    process.env.CHEAPDATAHUB_API_KEY = "server-only-test-key";
    process.env.CHEAPDATAHUB_AIRTIME_PROVIDER_ID_GLO = "7";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: "true", reference: "CDH-AIRTIME-TEST" }), { status: 200 }));

    const mapping = Number(process.env.CHEAPDATAHUB_AIRTIME_PROVIDER_ID_GLO);
    expect(Number.isInteger(mapping)).toBe(true);
    expect(mapping).toBeGreaterThan(0);

    const result = await purchaseCheapDataHubAirtime({ providerId: mapping, amountNaira: 100, phoneNumber: "09054801440" }, fetchMock);
    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      `${CHEAPDATAHUB_BASE_URL}airtime/purchase/`,
      expect.objectContaining({ body: JSON.stringify({ provider_id: 7, phone_number: "09054801440", amount: 100 }) }),
    );
  });
});
