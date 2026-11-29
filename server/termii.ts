import { normalizeNigerianPhone } from "./domain";

export type TermiiSmsResult = { success: boolean; httpStatus: number; messageId: string | null; error?: string; insufficientBalance: boolean };

function termiiBaseUrl() {
  return process.env.TERMII_BASE_URL?.trim() || "https://api.ng.termii.com";
}

export function toTermiiRecipient(phoneNumber: string) {
  const normalized = normalizeNigerianPhone(phoneNumber);
  if (!normalized) throw new Error("A valid Nigerian SMS recipient is required.");
  return `234${normalized.slice(1)}`;
}

export function isTermiiInsufficientBalance(payload: unknown, rawText = "") {
  const serialized = `${rawText} ${JSON.stringify(payload)}`.toLowerCase();
  return /insufficient\s+(?:funds|balance)|balance\s+(?:is\s+)?insufficient|not\s+enough\s+(?:funds|balance)/i.test(serialized);
}

export async function sendTermiiSms(input: { to: string; message: string }, fetchImpl: typeof fetch = fetch): Promise<TermiiSmsResult> {
  const apiKey = process.env.TERMII_API_KEY?.trim();
  const senderId = process.env.TERMII_SENDER_ID?.trim();
  if (!apiKey) throw new Error("TERMII_API_KEY is not configured.");
  if (!senderId) throw new Error("TERMII_SENDER_ID is not configured.");
  if (senderId.length < 3 || senderId.length > 11) throw new Error("TERMII_SENDER_ID must be between 3 and 11 characters.");

  const response = await fetchImpl(`${termiiBaseUrl().replace(/\/$/, "")}/api/sms/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      to: toTermiiRecipient(input.to),
      from: senderId,
      sms: input.message,
      type: "plain",
      channel: "dnd",
    }),
  });
  const rawText = await response.text();
  let parsed: unknown = {};
  try { parsed = JSON.parse(rawText); } catch { /* retain the generic failure below */ }
  const payload = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  const insufficientBalance = isTermiiInsufficientBalance(payload, rawText);
  const code = typeof payload.code === "string" ? payload.code.toLowerCase() : "";
  const success = response.ok && (code === "ok" || payload.message === "Successfully Sent" || payload.message === "Message sent successfully");
  const messageId = typeof payload.message_id === "string" ? payload.message_id : null;
  if (success) return { success: true, httpStatus: response.status, messageId, insufficientBalance: false };
  const error = insufficientBalance ? "Termii reported insufficient balance." : `Termii SMS failed (HTTP ${response.status}).`;
  return { success: false, httpStatus: response.status, messageId, error, insufficientBalance };
}
