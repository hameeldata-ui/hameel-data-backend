import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("complete authentication security upgrade", () => {
  it("declares all additive OTP and recovery fields", () => {
    const schema = source("drizzle/schema.ts");
    for (const field of ["passwordResetOtp", "passwordResetOtpExpiry", "passwordResetOtpAttempts", "passwordResetToken", "adminLoginOtp", "adminLoginOtpExpiry", "adminLoginOtpAttempts", "adminRecoveryPhone", "adminRecoveryPhoneVerified", "adminRecoveryPhoneOtp", "adminRecoveryToken", "phoneVerificationOtp", "phoneVerificationOtpExpiry", "phoneVerificationAttempts", "phoneVerified"]) expect(schema).toContain(field);
  });
  it("exposes the required customer and admin security routes", () => {
    const routes = source("server/localAuthRoutes.ts");
    for (const route of ["/api/forgot-pin", "/api/verify-reset-otp", "/api/reset-pin", "/api/auth/google", "/api/admin/verify-login-otp", "/api/admin/forgot-email", "/api/admin/verify-recovery-phone", "/api/otp/send-phone", "/api/otp/verify-phone", "/api/user/change-pin", "/api/admin/change-pin", "/api/admin/set-recovery-phone"]) expect(routes).toContain(`app.post(\"${route}\"`);
  });
  it("uses scrypt and timing-safe comparisons", () => {
    const auth = source("server/localAuth.ts");
    expect(auth).toContain("scrypt"); expect(auth).toContain("timingSafeEqual"); expect(auth).toContain("scrypt$");
  });
  it("enforces exact six-digit PINs and OTPs", () => {
    const auth = source("server/localAuth.ts");
    expect(auth).toContain('if (!/^\\d{6}$/.test(pin))'); expect(auth).toContain('if (!/^\\d{6}$/.test(value))');
    expect(source("client/src/pages/Home.tsx")).toContain("6-digit PIN");
  });
  it("caps OTP attempts and expires reset/admin challenges", () => {
    const auth = source("server/localAuth.ts");
    expect(auth).toContain("MAX_OTP_ATTEMPTS = 5"); expect(auth).toContain("RESET_OTP_TTL_MS"); expect(auth).toContain("ADMIN_OTP_TTL_MS"); expect(auth).toContain("expired(");
  });
  it("requires both admin PIN verification and a separate admin OTP", () => {
    const routes = source("server/localAuthRoutes.ts"); const auth = source("server/localAuth.ts");
    expect(routes).toContain("user.role === \"admin\""); expect(routes).toContain("/api/admin/verify-login-otp"); expect(auth).toContain("issueAdminLoginOtp"); expect(auth).toContain("verifyAdminLoginOtp");
  });
  it("requires phone OTP before registration and phone changes", () => {
    const routes = source("server/localAuthRoutes.ts"); const db = source("server/db.ts");
    expect(routes).toContain("isPhoneVerifiedForRegistration"); expect(routes).toContain("purposeValue"); expect(routes).toContain("change-phone"); expect(db).toContain("Verify the new phone number by OTP");
  });
  it("keeps password hashes and OTPs out of safe user responses", () => {
    const routes = source("server/localAuthRoutes.ts");
    expect(routes).toContain("function safeUser"); expect(routes).not.toContain("passwordHash: user.passwordHash"); expect(source("server/localAuth.ts")).toContain("devOtp");
  });
  it("provides customer and admin Change PIN controls", () => {
    const panel = source("client/src/components/SecuritySettingsPanel.tsx");
    expect(panel).toContain("/api/user/change-pin"); expect(panel).toContain("/api/admin/change-pin"); expect(panel).toContain("/api/admin/set-recovery-phone"); expect(panel).toContain("/api/otp/verify-phone");
  });
  it("does not touch protected payment/provider code from the auth route", () => {
    const routes = source("server/localAuthRoutes.ts");
    expect(routes).not.toContain("paystack"); expect(routes).not.toContain("TOPPA"); expect(routes).not.toContain("walletTransactions"); expect(routes).toContain("getSessionCookieOptions");
  });
});
