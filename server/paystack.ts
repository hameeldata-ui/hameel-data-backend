const PAYSTACK_API_URL = "https://api.paystack.co";

export type PaystackVerification = {
  transactionId: string;
  reference: string;
  amountKobo: number;
  currency: string;
  status: string;
  payload: string;
};

export type PaystackTransfer = {
  id: string;
  transferCode: string;
  reference: string;
  amountKobo: number;
  currency: string;
  status: string;
  recipientCode: string;
  payload: string;
};

function isConfigured(value: string | undefined): boolean {
  return Boolean(value && value.trim().length > 0);
}

export type PaystackMode = "test" | "live";

export function isPaystackTestSecret(value: string | undefined): boolean {
  return isConfigured(value) && value?.trim().startsWith("sk_test_") === true;
}

export function isPaystackLiveSecret(value: string | undefined): boolean {
  return isConfigured(value) && value?.trim().startsWith("sk_live_") === true;
}

export function getPaystackMode(value: string | undefined = process.env.PAYSTACK_SECRET_KEY): PaystackMode | undefined {
  if (isPaystackTestSecret(value)) return "test";
  if (isPaystackLiveSecret(value)) return "live";
  return undefined;
}

export function getPaystackSecret(): string | undefined {
  const key = process.env.PAYSTACK_SECRET_KEY?.trim();
  return getPaystackMode(key) ? key : undefined;
}

export function getPaystackTestSecret(): string | undefined {
  const key = process.env.PAYSTACK_SECRET_KEY?.trim();
  return isPaystackTestSecret(key) ? key : undefined;
}

function secretKey() {
  const key = getPaystackSecret();
  if (!key) throw new Error("Paystack is not configured with a valid TEST or LIVE secret.");
  return key;
}

async function paystackRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${PAYSTACK_API_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const payload = (await response.json()) as T & { status?: boolean; message?: string };
  if (!response.ok || payload.status === false) {
    throw new Error(payload.message || "Paystack request failed.");
  }
  return payload;
}

export function isPaystackConfigured() {
  return Boolean(getPaystackSecret());
}

export async function initializePaystackTransaction(input: {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, string | number>;
  currency?: "NGN" | "GHS";
}) {
  const payload = await paystackRequest<{ status?: boolean; message?: string; data?: { authorization_url?: string; reference?: string } }>("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      email: input.email,
      amount: String(input.amountKobo),
      currency: input.currency ?? "NGN",
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: JSON.stringify(input.metadata),
    }),
  });
  if (!payload.data?.authorization_url || !payload.data.reference) throw new Error(payload.message || "Paystack could not initialize this transaction.");
  return { authorizationUrl: payload.data.authorization_url, reference: payload.data.reference };
}

export async function verifyPaystackTransaction(reference: string): Promise<PaystackVerification> {
  const payload = await paystackRequest<{ status?: boolean; message?: string; data?: { id?: string | number; reference?: string; amount?: number; currency?: string; status?: string } }>(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (!payload.data?.reference || payload.data.amount === undefined || !payload.data.currency || !payload.data.status) {
    throw new Error(payload.message || "Paystack could not verify this transaction.");
  }
  return {
    transactionId: String(payload.data.id || ""),
    reference: payload.data.reference,
    amountKobo: payload.data.amount,
    currency: payload.data.currency,
    status: payload.data.status,
    payload: JSON.stringify(payload),
  };
}

export async function refundPaystackTransaction(reference: string, amountKobo?: number) {
  const payload = await paystackRequest<{ status?: boolean; message?: string; data?: { amount?: number; currency?: string; status?: string } }>("/refund", {
    method: "POST",
    body: JSON.stringify({ transaction: reference, ...(amountKobo === undefined ? {} : { amount: amountKobo }) }),
  });
  return { reference, amountKobo: Number(payload.data?.amount ?? amountKobo ?? 0), currency: payload.data?.currency ?? "NGN", status: payload.data?.status ?? "processed", payload: JSON.stringify(payload) };
}

export async function listPaystackBanks() {
  const payload = await paystackRequest<{ data?: Array<{ id: number; name: string; code: string; active: boolean }> }>("/bank?currency=NGN&perPage=100");
  return payload.data ?? [];
}

export async function resolvePaystackAccount(input: { accountNumber: string; bankCode: string }) {
  const payload = await paystackRequest<{ data?: { account_number?: string; account_name?: string; bank_id?: number } }>(`/bank/resolve?account_number=${encodeURIComponent(input.accountNumber)}&bank_code=${encodeURIComponent(input.bankCode)}`);
  if (!payload.data?.account_number || !payload.data.account_name) throw new Error("Paystack did not return a verified account name.");
  return { accountNumber: payload.data.account_number, accountName: payload.data.account_name, bankId: payload.data.bank_id };
}

export async function createPaystackTransferRecipient(input: { accountNumber: string; bankCode: string; accountName: string; email?: string }) {
  const payload = await paystackRequest<{ data?: { recipient_code?: string; details?: { account_number?: string; account_name?: string; bank_code?: string; bank_name?: string } } }>("/transferrecipient", {
    method: "POST",
    body: JSON.stringify({
      type: "nuban",
      name: input.accountName,
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      currency: "NGN",
      email: input.email,
    }),
  });
  if (!payload.data?.recipient_code) throw new Error("Paystack did not create a transfer recipient.");
  return { recipientCode: payload.data.recipient_code, details: payload.data.details, payload: JSON.stringify(payload) };
}

export async function getPaystackBalanceKobo() {
  const payload = await paystackRequest<{ data?: Array<{ currency?: string; balance?: number }> }>("/balance");
  return Number(payload.data?.find(entry => entry.currency === "NGN")?.balance ?? 0);
}

export async function initiatePaystackTransfer(input: { amountKobo: number; recipientCode: string; reference: string; reason: string }) {
  const payload = await paystackRequest<{ data?: { id?: number | string; transfer_code?: string; reference?: string; amount?: number; currency?: string; status?: string; recipient?: string | { recipient_code?: string } } }>("/transfer", {
    method: "POST",
    body: JSON.stringify({ source: "balance", amount: input.amountKobo, recipient: input.recipientCode, reference: input.reference, reason: input.reason, currency: "NGN" }),
  });
  const transfer = payload.data;
  if (!transfer?.reference || transfer.amount === undefined || !transfer.currency || !transfer.status) throw new Error("Paystack did not return a transfer status.");
  return {
    id: String(transfer.id ?? ""),
    transferCode: String(transfer.transfer_code ?? ""),
    reference: transfer.reference,
    amountKobo: transfer.amount,
    currency: transfer.currency,
    status: transfer.status,
    recipientCode: typeof transfer.recipient === "object" ? String(transfer.recipient.recipient_code ?? input.recipientCode) : input.recipientCode,
    payload: JSON.stringify(payload),
  } satisfies PaystackTransfer;
}

export async function verifyPaystackTransfer(reference: string): Promise<PaystackTransfer> {
  const payload = await paystackRequest<{ data?: { id?: number | string; transfer_code?: string; reference?: string; amount?: number; currency?: string; status?: string; recipient?: string | { recipient_code?: string } } }>(`/transfer/verify/${encodeURIComponent(reference)}`);
  const transfer = payload.data;
  if (!transfer?.reference || transfer.amount === undefined || !transfer.currency || !transfer.status) throw new Error("Paystack did not return a transfer status.");
  return {
    id: String(transfer.id ?? ""),
    transferCode: String(transfer.transfer_code ?? ""),
    reference: transfer.reference,
    amountKobo: transfer.amount,
    currency: transfer.currency,
    status: transfer.status,
    recipientCode: typeof transfer.recipient === "object" ? String(transfer.recipient.recipient_code ?? "") : String(transfer.recipient ?? ""),
    payload: JSON.stringify(payload),
  } satisfies PaystackTransfer;
}
