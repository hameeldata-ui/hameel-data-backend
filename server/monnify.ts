import crypto from "crypto";

type MonnifyEnvelope<T> = {
  requestSuccessful?: boolean;
  responseMessage?: string;
  responseCode?: string;
  responseBody?: T;
};

type MonnifyAuthBody = { accessToken?: string; expiresIn?: number };
type MonnifyInitBody = {
  transactionReference?: string;
  paymentReference?: string;
  checkoutUrl?: string;
  enabledPaymentMethod?: string[];
};
type MonnifyQueryBody = {
  transactionReference?: string;
  paymentReference?: string;
  paymentStatus?: string;
  amountPaid?: number | string;
  totalPayable?: number | string;
  currencyCode?: string;
  currency?: string;
  paidOn?: string;
};

type MonnifyReservedAccountBody = {
  accountReference?: string;
  reservationReference?: string;
  accounts?: Array<{
    bankName?: string;
    bankCode?: string;
    accountName?: string;
    accountNumber?: string;
  }>;
};

export type MonnifyTransaction = {
  transactionId: string;
  transactionReference: string;
  paymentReference: string;
  amountKobo: number;
  currency: string;
  status: string;
  payload: string;
};

let cachedToken: { token: string; expiresAt: number } | null = null;

export function isValidMonnifySignature(rawBody: Buffer, suppliedSignature: string | undefined, secret = process.env.MONNIFY_SECRET_KEY): boolean {
  if (!secret || !suppliedSignature) return false;
  const expected = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");
  if (expected.length !== suppliedSignature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(suppliedSignature, "utf8"));
}

export type MonnifyWebhookEvent = {
  eventType?: string;
  eventData?: {
    transactionReference?: string;
    paymentReference?: string;
    paymentStatus?: string;
    amountPaid?: number | string;
    currency?: string;
    currencyCode?: string;
    accountNumber?: string;
    accountName?: string;
    settlementReference?: string;
  };
};

export function parseMonnifyWebhook(rawBody: Buffer): MonnifyWebhookEvent | undefined {
  try {
    const event = JSON.parse(rawBody.toString("utf8")) as MonnifyWebhookEvent;
    if (!event || typeof event !== "object" || typeof event.eventType !== "string" || !event.eventData || typeof event.eventData !== "object") return undefined;
    return event;
  } catch {
    return undefined;
  }
}

function configured(value: string | undefined): boolean {
  return Boolean(value?.trim());
}

function baseUrl(): string {
  const value = process.env.MONNIFY_BASE_URL?.trim().replace(/\/+$/, "");
  if (!value) throw new Error("Monnify base URL is not configured.");
  return value;
}

function credentials(): { apiKey: string; secretKey: string } {
  const apiKey = process.env.MONNIFY_API_KEY?.trim();
  const secretKey = process.env.MONNIFY_SECRET_KEY?.trim();
  if (!apiKey || !secretKey) throw new Error("Monnify Live credentials are not configured.");
  return { apiKey, secretKey };
}

export function isMonnifyConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return configured(env.MONNIFY_API_KEY) && configured(env.MONNIFY_SECRET_KEY) && configured(env.MONNIFY_CONTRACT_CODE) && configured(env.MONNIFY_BASE_URL);
}

export function getMonnifyMode(env: NodeJS.ProcessEnv = process.env): "live" | "sandbox" | undefined {
  if (!isMonnifyConfigured(env)) return undefined;
  return env.MONNIFY_BASE_URL?.includes("sandbox.monnify.com") ? "sandbox" : "live";
}

async function parseResponse<T>(response: Response): Promise<MonnifyEnvelope<T>> {
  const payload = await response.json().catch(() => ({})) as MonnifyEnvelope<T>;
  if (!response.ok || payload.requestSuccessful === false) {
    throw new Error(payload.responseMessage || `Monnify request failed with HTTP ${response.status}.`);
  }
  return payload;
}

async function getAccessToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedToken && cachedToken.expiresAt > Date.now() + 30_000) return cachedToken.token;
  const { apiKey, secretKey } = credentials();
  const response = await fetch(`${baseUrl()}/api/v1/auth/login`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${apiKey}:${secretKey}`).toString("base64")}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
  });
  const payload = await parseResponse<MonnifyAuthBody>(response);
  const token = payload.responseBody?.accessToken;
  if (!token) throw new Error("Monnify authentication did not return an access token.");
  cachedToken = { token, expiresAt: Date.now() + Math.max(60, Number(payload.responseBody?.expiresIn ?? 3600) - 30) * 1000 };
  return token;
}

async function monnifyRequest<T>(path: string, init: RequestInit = {}, retryAuth = true): Promise<MonnifyEnvelope<T>> {
  const token = await getAccessToken();
  const response = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 401 && retryAuth) {
    cachedToken = null;
    await getAccessToken(true);
    return monnifyRequest<T>(path, init, false);
  }
  return parseResponse<T>(response);
}

export async function initializeMonnifyTransaction(input: {
  email: string;
  amountKobo: number;
  paymentReference: string;
  redirectUrl: string;
  metadata: Record<string, string | number>;
  paymentDescription?: string;
}) {
  if (!Number.isInteger(input.amountKobo) || input.amountKobo < 10_000) throw new Error("Monnify wallet top-up must be at least ₦100.");
  const contractCode = process.env.MONNIFY_CONTRACT_CODE?.trim();
  if (!contractCode) throw new Error("Monnify contract code is not configured.");
  const payload = await monnifyRequest<MonnifyInitBody>("/api/v1/merchant/transactions/init-transaction", {
    method: "POST",
    body: JSON.stringify({
      amount: input.amountKobo / 100,
      customerEmail: input.email,
      paymentReference: input.paymentReference,
      paymentDescription: input.paymentDescription ?? "HAMEEL DATA customer wallet funding",
      currencyCode: "NGN",
      contractCode,
      redirectUrl: input.redirectUrl,
      paymentMethods: ["CARD", "ACCOUNT_TRANSFER", "USSD", "PHONE_NUMBER"],
      metadata: input.metadata,
    }),
  });
  const body = payload.responseBody;
  if (!body?.checkoutUrl || !body.paymentReference || !body.transactionReference) throw new Error("Monnify did not return a complete checkout reference.");
  return { checkoutUrl: body.checkoutUrl, paymentReference: body.paymentReference, transactionReference: body.transactionReference, enabledPaymentMethods: body.enabledPaymentMethod ?? [] };
}

export async function verifyMonnifyTransaction(reference: string, referenceType: "paymentReference" | "transactionReference" = "paymentReference"): Promise<MonnifyTransaction> {
  const payload = await monnifyRequest<MonnifyQueryBody>(`/api/v2/merchant/transactions/query?${referenceType}=${encodeURIComponent(reference)}`);
  const body = payload.responseBody;
  const currency = body?.currencyCode ?? body?.currency;
  if (!body?.paymentReference || body.amountPaid === undefined || !currency || !body.paymentStatus) throw new Error("Monnify did not return a complete transaction status.");
  const amountNaira = Number(body.amountPaid);
  if (!Number.isFinite(amountNaira) || amountNaira < 0) throw new Error("Monnify returned an invalid paid amount.");
  return {
    transactionId: String(body.transactionReference ?? ""),
    transactionReference: String(body.transactionReference ?? ""),
    paymentReference: body.paymentReference,
    amountKobo: Math.round(amountNaira * 100),
    currency,
    status: body.paymentStatus,
    payload: JSON.stringify(payload),
  };
}

export async function reserveMonnifyCustomerAccount(input: {
  accountReference: string;
  accountName: string;
  customerEmail: string;
  customerName: string;
  bvn?: string;
  nin?: string;
}) {
  const contractCode = process.env.MONNIFY_CONTRACT_CODE?.trim();
  if (!contractCode) throw new Error("Monnify contract code is not configured.");
  if (!input.bvn && !input.nin) throw new Error("Monnify requires the customer's BVN or NIN to create a reserved account.");
  const payload = await monnifyRequest<MonnifyReservedAccountBody>("/api/v2/bank-transfer/reserved-accounts", {
    method: "POST",
    body: JSON.stringify({
      accountReference: input.accountReference,
      accountName: input.accountName,
      currencyCode: "NGN",
      contractCode,
      customerEmail: input.customerEmail,
      customerName: input.customerName,
      bvn: input.bvn,
      nin: input.nin,
      getAllAvailableBanks: true,
    }),
  });
  const body = payload.responseBody;
  const account = body?.accounts?.find(item => Boolean(item.accountNumber));
  if (!body || !account?.accountNumber) throw new Error("Monnify did not return a reserved account number.");
  return {
    accountReference: body.accountReference ?? input.accountReference,
    reservationReference: body.reservationReference ?? null,
    accountNumber: account.accountNumber,
    accountName: account.accountName ?? input.accountName,
    bankName: account.bankName ?? null,
    bankCode: account.bankCode ?? null,
  };
}
