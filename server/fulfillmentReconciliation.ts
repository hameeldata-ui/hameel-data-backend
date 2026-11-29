export type DeliveryStatus = "unknown" | "accepted" | "confirmed" | "failed";

export type CheapDataHubResponseAssessment = {
  responseStatus: "success" | "failed" | "unknown";
  providerStatus: string | null;
  deliveryStatus: DeliveryStatus;
  actualProviderReference: string | null;
};

type ProviderPayload = Record<string, unknown>;

function asRecord(value: unknown): ProviderPayload | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as ProviderPayload : null;
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function isTruthy(value: unknown): boolean {
  return value === true || value === "true" || value === 1 || value === "1";
}

function isExplicitlyConfirmed(payload: ProviderPayload, nested: ProviderPayload | null): boolean {
  const confirmationFlags = [
    payload.delivered,
    payload.deliveryConfirmed,
    payload.delivery_confirmed,
    payload.confirmed,
    payload.isDelivered,
    nested?.delivered,
    nested?.deliveryConfirmed,
    nested?.delivery_confirmed,
    nested?.confirmed,
    nested?.isDelivered,
  ];
  if (confirmationFlags.some(isTruthy)) return true;
  const status = firstString(payload.deliveryStatus, payload.delivery_status, nested?.deliveryStatus, nested?.delivery_status)?.toLowerCase();
  return status === "delivered" || status === "confirmed" || status === "completed";
}

export function assessCheapDataHubResponse(input: {
  httpStatus: number;
  payloadText: string;
}): CheapDataHubResponseAssessment {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.payloadText);
  } catch {
    return { responseStatus: "unknown", providerStatus: null, deliveryStatus: input.httpStatus >= 400 ? "failed" : "unknown", actualProviderReference: null };
  }
  const payload = asRecord(parsed);
  if (!payload) return { responseStatus: "unknown", providerStatus: null, deliveryStatus: input.httpStatus >= 400 ? "failed" : "unknown", actualProviderReference: null };
  const nested = asRecord(payload.data) ?? asRecord(payload.result);
  const actualProviderReference = firstString(
    payload.reference,
    payload.providerReference,
    payload.provider_reference,
    payload.transactionReference,
    payload.transaction_reference,
    nested?.reference,
    nested?.providerReference,
    nested?.provider_reference,
    nested?.transactionReference,
    nested?.transaction_reference,
  );
  const statusValue = payload.status ?? payload.success ?? nested?.status ?? nested?.success;
  const providerStatus = statusValue === true ? "true" : statusValue === false ? "false" : firstString(statusValue);
  const responseSucceeded = input.httpStatus >= 200 && input.httpStatus < 300 && isTruthy(statusValue);
  if (!responseSucceeded) {
    return { responseStatus: input.httpStatus >= 400 || statusValue === false || statusValue === "false" ? "failed" : "unknown", providerStatus, deliveryStatus: "failed", actualProviderReference };
  }
  return {
    responseStatus: "success",
    providerStatus,
    deliveryStatus: isExplicitlyConfirmed(payload, nested) ? "confirmed" : "accepted",
    actualProviderReference,
  };
}

export function providerReferenceForStorage(orderReference: string, actualProviderReference: string | null): string {
  return actualProviderReference ?? `CDH-${orderReference}`;
}
