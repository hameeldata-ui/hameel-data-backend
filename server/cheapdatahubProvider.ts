import { BusinessRuleError } from "./db";

export const CHEAPDATAHUB_PROVIDER_SLUG = "cheapdatahub";
export const CHEAPDATAHUB_PROVIDER_NAME = "CheapDataHub";
export const CHEAPDATAHUB_BASE_URL = "https://www.cheapdatahub.ng/api/v1/resellers/";
export const CHEAPDATAHUB_SERVICES = ["data", "airtime", "electricity", "cable", "education"] as const;

export const CHEAPDATAHUB_ENDPOINTS = {
  data: "/data/purchase/",
  airtime: "/airtime/purchase/",
  electricity: "/electricity/purchase/",
  cable: "/cable/purchase/",
  educationProducts: "/exam-pin/products/",
  educationPurchase: "/exam-pin/purchase/",
  balance: "/wallet/balance/",
  transactions: "/transactions/",
} as const;

export type CheapDataHubBalanceStatus = {
  providerName: typeof CHEAPDATAHUB_PROVIDER_NAME;
  status: "awaiting_credentials" | "awaiting_authorization" | "unavailable" | "verified";
  balance: number | null;
  lastUpdatedAt: Date | null;
  error: string | null;
  credentialConfigured: boolean;
  requestMade: boolean;
};

export type CheapDataHubPayload = Record<string, unknown>;
export type CheapDataHubServiceResponse = {
  httpStatus: number;
  success: boolean;
  providerReference: string | null;
  providerStatus: string | null;
  retryAfterMs: number | null;
  payload: CheapDataHubPayload;
  rawText: string;
};

export type CheapDataHubDataPurchaseInput = {
  bundleId: number;
  phoneNumber: string;
};

export type CheapDataHubAirtimePurchaseInput = {
  providerId: number;
  amountNaira: number;
  phoneNumber: string;
};

function asPayload(value: unknown): CheapDataHubPayload {
  return value && typeof value === "object" && !Array.isArray(value) ? value as CheapDataHubPayload : {};
}

function nestedData(payload: CheapDataHubPayload): CheapDataHubPayload {
  return asPayload(payload.data);
}

function firstReference(payload: CheapDataHubPayload): string | null {
  const data = nestedData(payload);
  const details = asPayload(data.details ?? payload.details);
  const apiResponse = asPayload(data.api_response ?? payload.api_response);
  const value = [data.transaction_id, data.transactionId, data.reference, data.provider_reference, data.id, data.ident, details.transaction_id, details.transactionId, details.reference, details.provider_reference, details.id, details.ident, apiResponse.transaction_id, apiResponse.transactionId, apiResponse.reference, apiResponse.provider_reference, apiResponse.id, apiResponse.ident, payload.transaction_id, payload.transactionId, payload.reference, payload.provider_reference, payload.id, payload.ident]
    .find(candidate => (typeof candidate === "string" && candidate.trim()) || (typeof candidate === "number" && Number.isFinite(candidate)));
  return value === undefined || value === null ? null : String(value);
}

function providerStatus(payload: CheapDataHubPayload): string | null {
  const data = nestedData(payload);
  const status = data.status ?? payload.status ?? payload.code;
  return typeof status === "string" || typeof status === "number" ? String(status) : null;
}

function providerSuccess(payload: CheapDataHubPayload, httpStatus: number) {
  if (httpStatus < 200 || httpStatus >= 300) return false;
  const data = nestedData(payload);
  const status = String(data.status ?? payload.status ?? "").trim().toLowerCase();
  const successFlag = data.success ?? payload.success;
  return successFlag === true || ["true", "success", "successful", "completed", "delivered", "1"].includes(status);
}

export async function cheapDataHubPost(path: string, body: CheapDataHubPayload, fetchImpl: typeof fetch = fetch): Promise<CheapDataHubServiceResponse> {
  const token = process.env.CHEAPDATAHUB_API_KEY?.trim();
  if (!token) throw new BusinessRuleError("CHEAPDATAHUB_API_KEY is not configured server-side.");
  const response = await fetchImpl(`${CHEAPDATAHUB_BASE_URL.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const rawText = await response.text();
  let parsed: unknown;
  try { parsed = JSON.parse(rawText); } catch { parsed = { status: "false", message: "CheapDataHub returned a non-JSON response." }; }
  const payload = asPayload(parsed);
  const retryAfter = response.headers.get("retry-after");
  const retryAfterSeconds = retryAfter && /^\d+(?:\.\d+)?$/.test(retryAfter.trim()) ? Number(retryAfter.trim()) : null;
  const retryAfterDate = retryAfter && !retryAfterSeconds ? Date.parse(retryAfter) : Number.NaN;
  const retryAfterMs = retryAfterSeconds !== null && Number.isFinite(retryAfterSeconds) ? Math.min(retryAfterSeconds * 1000, 60 * 60 * 1000) : Number.isFinite(retryAfterDate) ? Math.max(0, Math.min(retryAfterDate - Date.now(), 60 * 60 * 1000)) : null;
  return { httpStatus: response.status, success: providerSuccess(payload, response.status), providerReference: firstReference(payload), providerStatus: providerStatus(payload), retryAfterMs, payload, rawText };
}

export async function purchaseCheapDataHubData(input: CheapDataHubDataPurchaseInput, fetchImpl: typeof fetch = fetch) {
  if (!Number.isInteger(input.bundleId) || input.bundleId <= 0) throw new BusinessRuleError("The CheapDataHub data bundle ID is invalid.");
  if (!/^0\d{10}$/.test(input.phoneNumber)) throw new BusinessRuleError("The recipient phone number is invalid for CheapDataHub.");
  return cheapDataHubPost(CHEAPDATAHUB_ENDPOINTS.data, { bundle_id: input.bundleId, phone_number: input.phoneNumber }, fetchImpl);
}

export async function purchaseCheapDataHubAirtime(input: CheapDataHubAirtimePurchaseInput, fetchImpl: typeof fetch = fetch) {
  if (!Number.isInteger(input.providerId) || input.providerId <= 0) throw new BusinessRuleError("The CheapDataHub Airtime provider ID is not configured.");
  if (!Number.isInteger(input.amountNaira) || input.amountNaira < 50) throw new BusinessRuleError("The Airtime amount is invalid.");
  if (!/^0\d{10}$/.test(input.phoneNumber)) throw new BusinessRuleError("The recipient phone number is invalid for CheapDataHub.");
  return cheapDataHubPost(CHEAPDATAHUB_ENDPOINTS.airtime, { provider_id: input.providerId, phone_number: input.phoneNumber, amount: input.amountNaira }, fetchImpl);
}

export async function fetchCheapDataHubTransactions(fetchImpl: typeof fetch = fetch) {
  const token = process.env.CHEAPDATAHUB_API_KEY?.trim();
  if (!token) throw new BusinessRuleError("CHEAPDATAHUB_API_KEY is not configured server-side.");
  const response = await fetchImpl(`${CHEAPDATAHUB_BASE_URL.replace(/\/+$/, "")}${CHEAPDATAHUB_ENDPOINTS.transactions}`, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  const rawText = await response.text();
  let parsed: unknown;
  try { parsed = JSON.parse(rawText); } catch { parsed = {}; }
  return { httpStatus: response.status, payload: asPayload(parsed), rawText };
}

export async function listCheapDataHubExamPinProducts(fetchImpl: typeof fetch = fetch) {
  const token = process.env.CHEAPDATAHUB_API_KEY?.trim();
  if (!token) throw new BusinessRuleError("CHEAPDATAHUB_API_KEY is not configured server-side.");
  const response = await fetchImpl(`${CHEAPDATAHUB_BASE_URL.replace(/\/+$/, "")}${CHEAPDATAHUB_ENDPOINTS.educationProducts}`, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  const rawText = await response.text();
  return { httpStatus: response.status, rawText };
}

export async function purchaseCheapDataHubExamPin(input: { productId: number; quantity: 1 | 2 | 5 }, fetchImpl: typeof fetch = fetch) {
  if (!Number.isInteger(input.productId) || input.productId <= 0) throw new BusinessRuleError("A valid CheapDataHub exam PIN product ID is required.");
  if (![1, 2, 5].includes(input.quantity)) throw new BusinessRuleError("Exam PIN quantity must be 1, 2, or 5.");
  return cheapDataHubPost(CHEAPDATAHUB_ENDPOINTS.educationPurchase, { product_id: input.productId, quantity: input.quantity }, fetchImpl);
}

export function getCheapDataHubBalanceStatus(): CheapDataHubBalanceStatus {
  const credentialConfigured = Boolean(process.env.CHEAPDATAHUB_API_KEY?.trim());
  return {
    providerName: CHEAPDATAHUB_PROVIDER_NAME,
    status: credentialConfigured ? "awaiting_authorization" : "awaiting_credentials",
    balance: null,
    lastUpdatedAt: null,
    error: credentialConfigured
      ? "Credentials are present, but an explicit read-only balance authorization is still required."
      : "CHEAPDATAHUB_API_KEY is not configured server-side.",
    credentialConfigured,
    requestMade: false,
  };
}

/** Future balance operation. It is never called by the Admin UI automatically. */
export async function fetchCheapDataHubBalance(input: { authorized: boolean; baseUrl?: string; fetchImpl?: typeof fetch }) {
  if (!input.authorized) return getCheapDataHubBalanceStatus();
  const token = process.env.CHEAPDATAHUB_API_KEY?.trim();
  if (!token) throw new BusinessRuleError("CHEAPDATAHUB_API_KEY is not configured server-side.");
  const baseUrl = input.baseUrl?.trim() || CHEAPDATAHUB_BASE_URL;
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}${CHEAPDATAHUB_ENDPOINTS.balance}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const raw = await response.text();
  if (!response.ok) return { ...getCheapDataHubBalanceStatus(), status: "unavailable" as const, error: `CheapDataHub balance request failed with HTTP ${response.status}.`, responseBody: raw.slice(0, 1000), requestMade: true as const };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { parsed = {}; }
  const payload = asPayload(parsed);
  const data = nestedData(payload);
  const rawBalance = data.balance ?? payload.balance;
  const balance = typeof rawBalance === "number" ? rawBalance : typeof rawBalance === "string" ? Number(rawBalance.replace(/[,₦\s]/g, "")) : NaN;
  if (!Number.isFinite(balance) || balance < 0) throw new BusinessRuleError("CheapDataHub returned no parseable wallet balance.");
  return { providerName: CHEAPDATAHUB_PROVIDER_NAME, status: "verified" as const, balance, lastUpdatedAt: new Date(), error: null, credentialConfigured: true, requestMade: true as const };
}

export async function assertCheapDataHubBalance(input: { amountKobo: number; fetchImpl?: typeof fetch }) {
  if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) throw new BusinessRuleError("The provider cost is not valid for a live purchase.");
  const result = await fetchCheapDataHubBalance({ authorized: true, fetchImpl: input.fetchImpl });
  if (result.status !== "verified" || result.balance === null) {
    throw new BusinessRuleError(result.error ?? "CheapDataHub wallet balance could not be verified. Checkout is temporarily unavailable.");
  }
  const availableKobo = Math.round(result.balance * 100);
  if (availableKobo < input.amountKobo) {
    throw new BusinessRuleError("CheapDataHub has insufficient provider balance for this plan. Please try again later.");
  }
  return { ...result, availableKobo };
}
