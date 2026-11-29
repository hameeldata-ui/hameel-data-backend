import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { sdk } from "./_core/sdk";
import {
  authenticateLocalCustomer,
  changeUserPin,
  getGoogleChallenge,
  issueAdminLoginOtp,
  issueAdminRecoveryPhoneOtp,
  issuePasswordResetOtp,
  issuePasswordResetOtpByPhone,
  isPhoneVerifiedForRegistration,
  LocalAuthError,
  registerLocalCustomer,
  recoverLocalCustomerSession,
  resetPin,
  sendPhoneOtp,
  verifyAdminLoginOtp,
  verifyAdminRecoveryPhone,
  verifyCurrentPin,
  verifyPasswordResetOtp,
  verifyPasswordResetOtpByPhone,
  verifyPhoneOtp,
  setPaymentPin,
} from "./localAuth";
import { getDb } from "./db";
import { users } from "../drizzle/schema";
import { createPasskeyAuthenticationOptions, createPasskeyRegistrationOptions, finishPasskeyAuthentication, finishPasskeyRegistration, listPasskeyDevices, removePasskeyDevice } from "./passkeyAuth";
import { authorizeWalletPayment } from "./walletPaymentAuth";

type Body = Record<string, unknown>;
function stringValue(value: unknown) { return typeof value === "string" ? value : undefined; }
function requireString(body: Body, key: string, message: string) { const value = stringValue(body[key]); if (!value) throw new LocalAuthError("BAD_REQUEST", message); return value; }
function respondError(res: Response, error: unknown) {
  if (error instanceof LocalAuthError) { const status = error.code === "CONFLICT" ? 409 : error.code === "UNAUTHORIZED" ? 401 : 400; res.status(status).json({ error: error.message }); return; }
  console.error("[LocalAuth] request failed", error); res.status(500).json({ error: "Authentication service temporarily unavailable." });
}
function safeUser(user: { id: number; name: string | null; email: string | null; role: "user" | "admin" }) { return { id: user.id, name: user.name, email: user.email, role: user.role }; }
function customerRegistrationOtpRequired() { return process.env.CUSTOMER_REGISTRATION_OTP_REQUIRED?.trim().toLowerCase() === "true"; }
function adminLoginOtpRequired() { return process.env.ADMIN_LOGIN_OTP_REQUIRED?.trim().toLowerCase() !== "false"; }
export async function setSession(req: Request, res: Response, user: { id: number; openId: string; name: string | null }) {
  const sessionId = randomUUID();
  const db = await getDb();
  if (db) await db.update(users).set({ activeSessionId: sessionId }).where(eq(users.id, user.id));
  const token = await sdk.createSessionToken(user.openId, { name: user.name ?? "", sessionId });
  res.cookie(COOKIE_NAME, token, { ...getSessionCookieOptions(req), maxAge: ONE_YEAR_MS });
}
async function requireUser(req: Request) { try { return await sdk.authenticateRequest(req); } catch { throw new LocalAuthError("UNAUTHORIZED", "Sign in is required."); } }
function purposeValue(value: unknown): "registration" | "change-phone" | "admin-recovery-setup" { if (value === "registration" || value === "change-phone" || value === "admin-recovery-setup") return value; throw new LocalAuthError("BAD_REQUEST", "Invalid phone verification purpose."); }

export function registerLocalAuthRoutes(app: Express) {
  app.get("/api/auth/config", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ customerRegistrationOtpRequired: customerRegistrationOtpRequired(), adminLoginOtpRequired: adminLoginOtpRequired() });
  });

  app.post("/api/user/unlock", async (req: Request, res: Response) => {
    try {
      const user = await requireUser(req);
      if (user.role !== "user") throw new LocalAuthError("UNAUTHORIZED", "Customer access is required.");
      await verifyCurrentPin(user.id, requireString(req.body ?? {}, "pin", "Enter your 6-digit PIN."));
      res.status(200).json({ success: true as const });
    } catch (error) { respondError(res, error); }
  });

  app.post("/api/user/payment-fingerprint/options", async (req: Request, res: Response) => {
    try { const user = await requireUser(req); if (user.role !== "user") throw new LocalAuthError("UNAUTHORIZED", "Customer access is required."); res.status(200).json(await createPasskeyAuthenticationOptions({ req, userId: user.id })); } catch (error) { respondError(res, error); }
  });
  app.post("/api/user/payment-fingerprint/verify", async (req: Request, res: Response) => {
    try { const user = await requireUser(req); if (user.role !== "user") throw new LocalAuthError("UNAUTHORIZED", "Customer access is required."); const requestId = requireString(req.body ?? {}, "requestId", "Fingerprint payment request is required."); const response = req.body?.response; if (!response || typeof response !== "object") throw new LocalAuthError("BAD_REQUEST", "Fingerprint response is required."); await finishPasskeyAuthentication({ req, requestId, response, expectedUserId: user.id, allowExistingSession: true }); authorizeWalletPayment(user.id); res.status(200).json({ success: true as const }); } catch (error) { respondError(res, error); }
  });
  app.post("/api/user/unlock-fingerprint/options", async (req: Request, res: Response) => {
    try {
      const user = await requireUser(req);
      if (user.role !== "user") throw new LocalAuthError("UNAUTHORIZED", "Customer access is required.");
      res.status(200).json(await createPasskeyAuthenticationOptions({ req, userId: user.id }));
    } catch (error) { respondError(res, error); }
  });
  app.post("/api/user/unlock-fingerprint/verify", async (req: Request, res: Response) => {
    try {
      const user = await requireUser(req);
      if (user.role !== "user") throw new LocalAuthError("UNAUTHORIZED", "Customer access is required.");
      const requestId = requireString(req.body ?? {}, "requestId", "Fingerprint unlock request is required.");
      const response = req.body?.response;
      if (!response || typeof response !== "object") throw new LocalAuthError("BAD_REQUEST", "Fingerprint response is required.");
      await finishPasskeyAuthentication({ req, requestId, response, expectedUserId: user.id, allowExistingSession: true });
      res.status(200).json({ success: true as const });
    } catch (error) { respondError(res, error); }
  });

  app.get("/api/passkeys", async (req: Request, res: Response) => {
    try {
      const user = await requireUser(req);
      if (user.role !== "user" && user.role !== "admin") throw new LocalAuthError("UNAUTHORIZED", "Account access is required.");
      res.status(200).json({ devices: await listPasskeyDevices(user.id) });
    } catch (error) { respondError(res, error); }
  });
  app.delete("/api/passkeys/:id", async (req: Request, res: Response) => {
    try {
      const user = await requireUser(req);
      if (user.role !== "user" && user.role !== "admin") throw new LocalAuthError("UNAUTHORIZED", "Account access is required.");
      const deviceId = Number(req.params.id);
      if (!Number.isSafeInteger(deviceId) || deviceId <= 0) throw new LocalAuthError("BAD_REQUEST", "Invalid passkey device.");
      res.status(200).json(await removePasskeyDevice(user.id, deviceId));
    } catch (error) { respondError(res, error); }
  });

  app.post("/api/passkeys/register/options", async (req: Request, res: Response) => {
    try {
      const user = await requireUser(req);
      if (user.role !== "user" && user.role !== "admin" || !user.email) throw new LocalAuthError("UNAUTHORIZED", "Account access is required.");
      res.status(200).json(await createPasskeyRegistrationOptions({ req, userId: user.id, email: user.email, name: user.name }));
    } catch (error) { respondError(res, error); }
  });
  app.post("/api/passkeys/register/verify", async (req: Request, res: Response) => {
    try {
      const user = await requireUser(req);
      if (user.role !== "user" && user.role !== "admin") throw new LocalAuthError("UNAUTHORIZED", "Account access is required.");
      const requestId = requireString(req.body ?? {}, "requestId", "Passkey setup request is required.");
      const response = req.body?.response;
      if (!response || typeof response !== "object") throw new LocalAuthError("BAD_REQUEST", "Passkey response is required.");
      res.status(200).json(await finishPasskeyRegistration({ req, userId: user.id, requestId, response }));
    } catch (error) { respondError(res, error); }
  });
  app.post("/api/passkeys/auth/options", async (req: Request, res: Response) => {
    try { res.status(200).json(await createPasskeyAuthenticationOptions({ req, email: req.body?.email })); }
    catch (error) { respondError(res, error); }
  });
  app.post("/api/passkeys/auth/verify", async (req: Request, res: Response) => {
    try {
      const requestId = requireString(req.body ?? {}, "requestId", "Fingerprint login request is required.");
      const response = req.body?.response;
      if (!response || typeof response !== "object") throw new LocalAuthError("BAD_REQUEST", "Fingerprint response is required.");
      const user = await finishPasskeyAuthentication({ req, requestId, response });
      await setSession(req, res, user);
      res.status(200).json({ user: safeUser(user), role: user.role });
    } catch (error) { respondError(res, error); }
  });

  app.post("/api/register", async (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const firstName = requireString(body, "firstName", "First name is required.").trim();
      const lastName = requireString(body, "lastName", "Last name is required.").trim();
      const email = requireString(body, "email", "Gmail and 6-digit PIN are required.");
      const password = requireString(body, "password", "Gmail and 6-digit PIN are required.");
      const phoneNumber = requireString(body, "phoneNumber", "Phone number is required.");
      const otpRequired = customerRegistrationOtpRequired();
      if (otpRequired && phoneNumber && !isPhoneVerifiedForRegistration(phoneNumber)) throw new LocalAuthError("BAD_REQUEST", "Verify your phone number before creating the account.");
      const user = await registerLocalCustomer({ email, phoneNumber, password, name: `${firstName} ${lastName}`, googleToken: stringValue(body.googleToken), phoneVerified: !otpRequired || Boolean(phoneNumber) });
      await setSession(req, res, user); res.status(201).json({ user: safeUser(user) });
    } catch (error) { respondError(res, error); }
  });

  app.post("/api/login", async (req: Request, res: Response) => {
    try {
      const email = requireString(req.body ?? {}, "email", "Email and 6-digit PIN are required.");
      const password = requireString(req.body ?? {}, "password", "Email and 6-digit PIN are required.");
      const user = await authenticateLocalCustomer({ email, password });
      if (user.role === "admin" && adminLoginOtpRequired()) { res.status(200).json(await issueAdminLoginOtp(user)); return; }
      await setSession(req, res, user); res.status(200).json({ user: safeUser(user), role: user.role });
    } catch (error) { respondError(res, error); }
  });

  app.post("/api/session/recover", async (req: Request, res: Response) => {
    try {
      const user = await recoverLocalCustomerSession({
        email: requireString(req.body ?? {}, "email", "Email and 6-digit PIN are required."),
        password: requireString(req.body ?? {}, "password", "Email and 6-digit PIN are required."),
      });
      await setSession(req, res, user);
      res.status(200).json({ user: safeUser(user), role: user.role });
    } catch (error) { respondError(res, error); }
  });

  app.post("/api/admin/verify-login-otp", async (req: Request, res: Response) => {
    try { const user = await verifyAdminLoginOtp(requireString(req.body ?? {}, "email", "Admin Gmail is required."), requireString(req.body ?? {}, "otp", "Admin OTP is required.")); await setSession(req, res, user); res.status(200).json({ user: safeUser(user), role: "admin" }); }
    catch (error) { respondError(res, error); }
  });

  app.post("/api/forgot-pin", async (req: Request, res: Response) => { try { res.status(200).json(await issuePasswordResetOtp(requireString(req.body ?? {}, "email", "Gmail is required."))); } catch (error) { respondError(res, error); } });
  app.post("/api/verify-reset-otp", async (req: Request, res: Response) => { try { res.status(200).json(await verifyPasswordResetOtp(requireString(req.body ?? {}, "email", "Gmail is required."), requireString(req.body ?? {}, "otp", "OTP is required."))); } catch (error) { respondError(res, error); } });
  app.post("/api/forgot-pin-phone", async (req: Request, res: Response) => { try { res.status(200).json(await issuePasswordResetOtpByPhone(requireString(req.body ?? {}, "phone", "Registered phone number is required."))); } catch (error) { respondError(res, error); } });
  app.post("/api/verify-reset-phone-otp", async (req: Request, res: Response) => { try { res.status(200).json(await verifyPasswordResetOtpByPhone(requireString(req.body ?? {}, "phone", "Registered phone number is required."), requireString(req.body ?? {}, "otp", "OTP is required."))); } catch (error) { respondError(res, error); } });
  app.post("/api/reset-pin", async (req: Request, res: Response) => {
    try {
      const body = req.body ?? {}; const email = requireString(body, "email", "Gmail is required.");
      const resetToken = stringValue(body.resetToken) ?? stringValue(body.token); const newPin = stringValue(body.newPin) ?? stringValue(body.newPassword); const confirmNewPin = stringValue(body.confirmNewPin) ?? newPin;
      if (!resetToken || !newPin || !confirmNewPin) throw new LocalAuthError("BAD_REQUEST", "Reset token, new PIN, and confirmation are required.");
      const user = await resetPin({ email, resetToken, newPin, confirmNewPin }); await setSession(req, res, user); res.status(200).json({ user: safeUser(user) });
    } catch (error) { respondError(res, error); }
  });

  app.post("/api/admin/forgot-email", async (req: Request, res: Response) => { try { res.status(200).json(await issueAdminRecoveryPhoneOtp(requireString(req.body ?? {}, "recoveryPhone", "Recovery phone is required."))); } catch (error) { respondError(res, error); } });
  app.post("/api/admin/verify-recovery-phone", async (req: Request, res: Response) => { try { res.status(200).json(await verifyAdminRecoveryPhone(requireString(req.body ?? {}, "recoveryPhone", "Recovery phone is required."), requireString(req.body ?? {}, "otp", "Phone OTP is required."))); } catch (error) { respondError(res, error); } });

  app.post("/api/otp/send-phone", async (req: Request, res: Response) => {
    try {
      const body = req.body ?? {}; const purpose = purposeValue(body.purpose); let userId: number | undefined;
      if (purpose !== "registration") { const user = await requireUser(req); userId = user.id; if (purpose === "admin-recovery-setup") { if (user.role !== "admin") throw new LocalAuthError("UNAUTHORIZED", "Admin access is required."); await verifyCurrentPin(user.id, requireString(body, "currentPin", "Current admin PIN is required.")); } }
      res.status(200).json(await sendPhoneOtp({ phone: requireString(body, "phone", "Phone number is required."), purpose, userId }));
    } catch (error) { respondError(res, error); }
  });
  app.post("/api/otp/verify-phone", async (req: Request, res: Response) => {
    try {
      const body = req.body ?? {}; const purpose = purposeValue(body.purpose); let userId: number | undefined;
      if (purpose !== "registration") { const user = await requireUser(req); userId = user.id; }
      res.status(200).json(await verifyPhoneOtp({ phone: requireString(body, "phone", "Phone number is required."), otp: requireString(body, "otp", "Phone OTP is required."), purpose, userId }));
    } catch (error) { respondError(res, error); }
  });

  app.post("/api/user/change-pin", async (req: Request, res: Response) => { try { const user = await requireUser(req); res.status(200).json(await changeUserPin(user.id, { currentPin: requireString(req.body ?? {}, "currentPin", "Current PIN is required."), newPin: requireString(req.body ?? {}, "newPin", "New PIN is required."), confirmNewPin: requireString(req.body ?? {}, "confirmNewPin", "PIN confirmation is required.") })); } catch (error) { respondError(res, error); } });
  app.post("/api/user/set-payment-pin", async (req: Request, res: Response) => { try { const user = await requireUser(req); res.status(200).json(await setPaymentPin(user.id, { currentPin: requireString(req.body ?? {}, "currentPin", "Current PIN is required."), paymentPin: requireString(req.body ?? {}, "paymentPin", "Wallet Payment PIN is required."), confirmPaymentPin: requireString(req.body ?? {}, "confirmPaymentPin", "Wallet Payment PIN confirmation is required.") })); } catch (error) { respondError(res, error); } });
  app.post("/api/admin/change-pin", async (req: Request, res: Response) => { try { const user = await requireUser(req); if (user.role !== "admin") throw new LocalAuthError("UNAUTHORIZED", "Admin access is required."); res.status(200).json(await changeUserPin(user.id, { currentPin: requireString(req.body ?? {}, "currentPin", "Current PIN is required."), newPin: requireString(req.body ?? {}, "newPin", "New PIN is required."), confirmNewPin: requireString(req.body ?? {}, "confirmNewPin", "PIN confirmation is required.") })); } catch (error) { respondError(res, error); } });
  app.post("/api/admin/set-recovery-phone", async (req: Request, res: Response) => { try { const user = await requireUser(req); if (user.role !== "admin") throw new LocalAuthError("UNAUTHORIZED", "Admin access is required."); await verifyCurrentPin(user.id, requireString(req.body ?? {}, "currentPin", "Current admin PIN is required.")); res.status(200).json(await sendPhoneOtp({ phone: requireString(req.body ?? {}, "newRecoveryPhone", "New recovery phone is required."), purpose: "admin-recovery-setup", userId: user.id })); } catch (error) { respondError(res, error); } });

  app.post("/api/auth/google", async (req: Request, res: Response) => {
    try {
      const token = requireString(req.body ?? {}, "googleToken", "Google verification is missing."); const challenge = getGoogleChallenge(token); if (!challenge) throw new LocalAuthError("UNAUTHORIZED", "Google verification is missing or expired.");
      const { getDb } = await import("./db"); const { eq } = await import("drizzle-orm"); const { users } = await import("../drizzle/schema"); const database = await getDb(); const [user] = database ? await database.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.email, challenge.email)).limit(1) : [];
      res.status(200).json({ isNew: !user?.passwordHash, email: challenge.email, googleToken: token });
    } catch (error) { respondError(res, error); }
  });
}
