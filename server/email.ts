import { Resend } from "resend";

export type OtpEmailResult =
  | { success: true; devMode: false }
  | { success: true; devMode: true; otp: string; error?: string };

const OTP_FROM_FALLBACK = "HAMEEL DATA <onboarding@resend.dev>";

export type OtpEmailFailure = { success: false; devMode: false; error: string; code: "NOT_CONFIGURED" | "UNVERIFIED_SENDER" | "DELIVERY_FAILED" };
export type OtpEmailDeliveryResult = OtpEmailResult | OtpEmailFailure;

function escapeHtml(value: string) {
  return value.replace(/[&<>\"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

function productionEmailConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  const verifiedDomain = process.env.RESEND_VERIFIED_DOMAIN?.trim().toLowerCase();
  if (!apiKey) return { ok: false as const, code: "NOT_CONFIGURED" as const, message: "Email delivery is not configured." };
  if (!from || !verifiedDomain || !from.includes("@") || from.split("@").pop()!.replace(/>$/, "").toLowerCase() !== verifiedDomain) {
    return { ok: false as const, code: "UNVERIFIED_SENDER" as const, message: "Email delivery is not available until a verified sender domain is configured." };
  }
  return { ok: true as const, apiKey, from: from.includes("<") ? from : `HAMEEL DATA <${from}>` };
}

export async function sendOtpEmail(to: string, otp: string, purpose: string): Promise<OtpEmailDeliveryResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey && process.env.NODE_ENV !== "production") {
    console.log(`[DEV OTP FALLBACK] ${to} - ${purpose}: ${otp}`);
    return { success: true, devMode: true, otp };
  }
  const devFallback = () => {
    if (process.env.NODE_ENV !== "production") {
      console.log(`[DEV OTP FALLBACK - EMAIL FAILED] ${to} - ${purpose}: ${otp}`);
      return { success: true as const, devMode: true as const, otp, error: "Email delivery failed in development." };
    }
    return { success: false as const, devMode: false as const, code: "DELIVERY_FAILED" as const, error: "Email delivery failed. Please try again later." };
  };
  if (process.env.NODE_ENV === "production") {
    const config = productionEmailConfig();
    if (!config.ok) return { success: false, devMode: false, code: config.code, error: config.message };
    try {
      const resend = new Resend(config.apiKey);
      const result = await resend.emails.send({
        from: config.from,
        to: [to],
        subject: `Your HAMEEL DATA ${purpose} OTP`,
        html: `<div style="font-family:Arial,sans-serif;padding:20px;background:#f0fdf4;border-radius:12px;color:#17202b"><h2 style="color:#15803d">HAMEEL DATA</h2><p>Your OTP for ${escapeHtml(purpose)}:</p><h1 style="letter-spacing:8px;color:#15803d;font-size:32px">${escapeHtml(otp)}</h1><p>Expires in 5 minutes. Do not share this code.</p></div>`,
      });
      if (result.error) return { success: false, devMode: false, code: "DELIVERY_FAILED", error: "Email delivery failed. Please try again later." };
      return { success: true, devMode: false };
    } catch {
      return { success: false, devMode: false, code: "DELIVERY_FAILED", error: "Email delivery failed. Please try again later." };
    }
  }

  try {
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL?.trim() || OTP_FROM_FALLBACK,
      to: [to],
      subject: `Your HAMEEL DATA ${purpose} OTP`,
      html: `<div style="font-family:Arial,sans-serif;padding:20px;background:#f0fdf4;border-radius:12px;color:#17202b"><h2 style="color:#15803d">HAMEEL DATA</h2><p>Your OTP for ${escapeHtml(purpose)}:</p><h1 style="letter-spacing:8px;color:#15803d;font-size:32px">${escapeHtml(otp)}</h1><p>Expires in 5 minutes. Do not share this code.</p></div>`,
    });
    if (result.error) return devFallback();
    return { success: true, devMode: false };
  } catch {
    return devFallback();
  }
}
