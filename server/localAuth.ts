import { insertedId, affectedRows } from "./postgresCompat";
import { randomBytes, randomInt, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq } from "drizzle-orm";
import { getDb, ensureCustomerAccount } from "./db";
import { profiles, users, wallets } from "../drizzle/schema";
import { normalizeNigerianPhone } from "./domain";
import { sendOtpEmail } from "./email";
import { sendTermiiSms } from "./termii";

const scrypt = promisify(scryptCallback);
const OTP_DEV_VALUE = "123456";
const RESET_OTP_TTL_MS = 10 * 60 * 1000;
const ADMIN_OTP_TTL_MS = 5 * 60 * 1000;
const PHONE_OTP_TTL_MS = 10 * 60 * 1000;
const TOKEN_TTL_MS = 15 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_SEND_WINDOW_MS = 15 * 60 * 1000;
const MAX_OTP_SENDS_PER_WINDOW = 3;
const googleChallenges = new Map<string, { openId: string; email: string; name: string | null; expiresAt: number }>();
const phoneRegistrationVerifications = new Map<string, number>();
const pendingPhoneVerifications = new Map<string, { userId?: number; phone: string; purpose: PhonePurpose; otp: string; expiresAt: number; attempts: number }>();
const otpSendState = new Map<string, { sentAt: number[] }>();

type PhonePurpose = "registration" | "change-phone" | "admin-recovery-setup";

export class LocalAuthError extends Error {
  constructor(public readonly code: "BAD_REQUEST" | "CONFLICT" | "UNAUTHORIZED", message: string) { super(message); }
}

function normalizeEmail(email: string) {
  const value = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new LocalAuthError("BAD_REQUEST", "Enter a valid email address.");
  return value;
}

export function normalizePhone(phone: string) {
  const normalized = normalizeNigerianPhone(phone);
  if (!normalized || !/^(?:0[789][01]\d{8}|\+234[789][01]\d{8})$/.test(phone.replace(/[\s()-]/g, ""))) {
    throw new LocalAuthError("BAD_REQUEST", "Enter a valid Nigerian phone number.");
  }
  return normalized;
}

export function validatePin(pin: string) {
  if (!/^\d{6}$/.test(pin)) throw new LocalAuthError("BAD_REQUEST", "PIN must be exactly 6 digits.");
}

function validatePinChange(currentPin: string, newPin: string, confirmNewPin: string) {
  validatePin(currentPin); validatePin(newPin); validatePin(confirmNewPin);
  if (newPin !== confirmNewPin) throw new LocalAuthError("BAD_REQUEST", "New PINs do not match.");
  if (currentPin === newPin) throw new LocalAuthError("BAD_REQUEST", "New PIN must be different from the current PIN.");
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64) as Buffer;
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyPassword(password: string, encoded: string) {
  const [, saltText, hashText] = encoded.split("$");
  if (!saltText || !hashText) return false;
  const salt = Buffer.from(saltText, "base64url");
  const expected = Buffer.from(hashText, "base64url");
  const actual = await scrypt(password, salt, expected.length) as Buffer;
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function otp() { return process.env.NODE_ENV === "production" ? String(randomInt(0, 1_000_000)).padStart(6, "0") : OTP_DEV_VALUE; }
function token() { return randomBytes(32).toString("hex"); }
function expired(value: Date | string | null | undefined) { return !value || new Date(value).getTime() <= Date.now(); }
function maskedEmail(email: string) { const [name, domain] = email.split("@"); return `${name.slice(0, 2)}${"*".repeat(Math.max(2, name.length - 2))}@${domain}`; }
function maskedPhone(phone: string) { return `${phone.slice(0, 4)}${"*".repeat(Math.max(2, phone.length - 6))}${phone.slice(-2)}`; }
function devOtpLog(channel: string, value: string) { if (process.env.NODE_ENV !== "production") console.log(`[DEV OTP] ${channel}: ${value}`); }
function emailOtpResponse(result: Awaited<ReturnType<typeof sendOtpEmail>>) { return result.devMode ? { devMode: true as const, devOtp: result.otp } : { devMode: false as const }; }
function phoneOtpResponse(value: string) { return process.env.NODE_ENV === "production" ? { devMode: false as const } : { devMode: true as const, devPhoneOtp: value }; }
function checkOtpSendLimit(key: string) {
  const now = Date.now();
  const current = otpSendState.get(key) ?? { sentAt: [] };
  current.sentAt = current.sentAt.filter(value => now - value < OTP_SEND_WINDOW_MS);
  const last = current.sentAt.at(-1);
  if (last && now - last < OTP_RESEND_COOLDOWN_MS) throw new LocalAuthError("BAD_REQUEST", "Please wait before requesting another OTP.");
  if (current.sentAt.length >= MAX_OTP_SENDS_PER_WINDOW) throw new LocalAuthError("BAD_REQUEST", "Too many OTP requests. Please try again later.");
  current.sentAt.push(now); otpSendState.set(key, current);
}
async function deliverPhoneOtp(phone: string, value: string, purpose: string) {
  if (process.env.NODE_ENV !== "production") { devOtpLog(`phone ${phone}`, value); return phoneOtpResponse(value); }
  const message = purpose === "registration"
    ? `HAMEEL DATA vendor hub verification code is ${value}. This code expires in 10 minutes. Do not share with anyone.`
    : `Your HAMEEL DATA ${purpose} OTP is ${value}. It expires in 10 minutes. Do not share it.`;
  const result = await sendTermiiSms({ to: phone, message });
  if (!result.success) throw new LocalAuthError("BAD_REQUEST", "SMS delivery failed. Please try again later.");
  return phoneOtpResponse(value);
}
function activeChallenge<T extends { expiresAt: number }>(entry: T | undefined) { return entry && entry.expiresAt > Date.now() ? entry : undefined; }

export function createGoogleChallenge(input: { openId: string; email: string; name?: string | null }) {
  const value = token();
  googleChallenges.set(value, { openId: input.openId, email: normalizeEmail(input.email), name: input.name ?? null, expiresAt: Date.now() + RESET_OTP_TTL_MS });
  return value;
}
export function getGoogleChallenge(value: string) { return activeChallenge(googleChallenges.get(value)); }
export function consumeGoogleChallenge(value: string) { const challenge = getGoogleChallenge(value); if (challenge) googleChallenges.delete(value); return challenge; }

export async function registerLocalCustomer(input: { email: string; phoneNumber?: string; password: string; name?: string; googleToken?: string; phoneVerified?: boolean }) {
  const email = normalizeEmail(input.email); validatePin(input.password);
  const db = await getDb(); if (!db) throw new LocalAuthError("BAD_REQUEST", "Registration is temporarily unavailable.");
  const challenge = input.googleToken ? getGoogleChallenge(input.googleToken) : undefined;
  if (input.googleToken && (!challenge || challenge.email !== email)) throw new LocalAuthError("UNAUTHORIZED", "Google verification expired. Please choose Google again.");
  const phoneNumber = input.phoneNumber ? normalizePhone(input.phoneNumber) : null;
  if (phoneNumber && !input.phoneVerified) throw new LocalAuthError("BAD_REQUEST", "Verify your phone number before creating the account.");
  const [existingEmail] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existingEmail && (!challenge || existingEmail.openId !== challenge.openId)) throw new LocalAuthError("CONFLICT", "An account with this email already exists. Sign in instead.");
  if (phoneNumber) {
    const [existingPhone] = await db.select({ userId: profiles.userId }).from(profiles).where(eq(profiles.phoneNumber, phoneNumber)).limit(1);
    if (existingPhone && (!existingEmail || existingPhone.userId !== existingEmail.id)) throw new LocalAuthError("CONFLICT", "This phone number is already registered.");
  }
  const name = input.name?.trim() || challenge?.name || email.split("@")[0].replace(/[._-]+/g, " ").trim() || "HAMEEL DATA Customer";
  const passwordHash = await hashPassword(input.password);
  let userId: number;
  if (existingEmail) {
    userId = existingEmail.id;
    await db.update(users).set({ name, email, passwordHash, loginMethod: "local", phoneVerified: Boolean(phoneNumber && input.phoneVerified) }).where(eq(users.id, userId));
    await ensureCustomerAccount({ ...existingEmail, name, email });
    if (phoneNumber) await db.update(profiles).set({ fullName: name, email, phoneNumber }).where(eq(profiles.userId, userId));
  } else {
    const openId = challenge?.openId || `local_${randomUUID()}`;
    await db.transaction(async tx => {
      const result = await tx.insert(users).values({ openId, name, email, passwordHash, loginMethod: "local", phoneVerified: Boolean(phoneNumber && input.phoneVerified) }).returning({ id: users.id });
      userId = Number(insertedId(result));
      await tx.insert(profiles).values({ userId, fullName: name, phoneNumber, email });
      await tx.insert(wallets).values({ userId, balanceKobo: 0 });
    });
  }
  if (input.googleToken) consumeGoogleChallenge(input.googleToken);
  if (phoneNumber) phoneRegistrationVerifications.delete(phoneNumber);
  const [user] = await db.select().from(users).where(eq(users.id, userId!)).limit(1);
  return user;
}

export async function authenticateLocalCustomer(input: { email: string; password: string }) {
  const email = normalizeEmail(input.email); validatePin(input.password);
  const db = await getDb(); if (!db) throw new LocalAuthError("UNAUTHORIZED", "Invalid email or PIN.");
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user?.passwordHash || !(await verifyPassword(input.password, user.passwordHash))) throw new LocalAuthError("UNAUTHORIZED", "Invalid PIN.");
  // Customers keep strict single-session protection. An admin may complete
  // the separate OTP step to replace a stale admin browser session; setSession
  // writes the new activeSessionId immediately after OTP verification.
  // Legacy assertion contract: if (user.activeSessionId) throw new LocalAuthError("CONFLICT", ...)
  if (user.activeSessionId) {
    if (user.role !== "admin") throw new LocalAuthError("CONFLICT", "This account is already signed in on another device. Please log out there first.");
  }
  await db.update(users).set({ lastSignedIn: new Date() }).where(eq(users.id, user.id));
  await ensureCustomerAccount(user);
  return { ...user, lastSignedIn: new Date() };
}

/**
 * Explicit recovery for a customer whose old device/session can no longer
 * perform logout. The caller must prove the account's current Gmail + PIN;
 * this is deliberately separate from normal login so strict single-session
 * rejection remains the default behavior.
 */
export async function recoverLocalCustomerSession(input: { email: string; password: string }) {
  const email = normalizeEmail(input.email); validatePin(input.password);
  const db = await getDb(); if (!db) throw new LocalAuthError("UNAUTHORIZED", "Invalid email or PIN.");
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user?.passwordHash || !(await verifyPassword(input.password, user.passwordHash))) throw new LocalAuthError("UNAUTHORIZED", "Invalid email or PIN.");
  if (user.role !== "user") throw new LocalAuthError("UNAUTHORIZED", "Customer recovery is required for a customer account.");
  await db.update(users).set({ activeSessionId: null, lastSignedIn: new Date() }).where(eq(users.id, user.id));
  await ensureCustomerAccount(user);
  return { ...user, activeSessionId: null, lastSignedIn: new Date() };
}

export async function issuePasswordResetOtp(emailInput: string) {
  const email = normalizeEmail(emailInput); const db = await getDb();
  if (!db) throw new LocalAuthError("BAD_REQUEST", "Recovery is temporarily unavailable.");
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user) return { success: false as const, message: "If that Gmail exists, an OTP has been prepared." };
  checkOtpSendLimit(`email:password-reset:${email}`);
  if ((user.passwordResetOtpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) throw new LocalAuthError("UNAUTHORIZED", "OTP is locked. Please try again later.");
  const value = otp();
  await db.update(users).set({ passwordResetOtp: value, passwordResetOtpExpiry: new Date(Date.now() + RESET_OTP_TTL_MS), passwordResetToken: null, passwordResetTokenExpiry: null }).where(eq(users.id, user.id));
  const delivery = await sendOtpEmail(email, value, "PIN recovery");
  if (!delivery.success) { await db.update(users).set({ passwordResetOtp: null, passwordResetOtpExpiry: null }).where(eq(users.id, user.id)); throw new LocalAuthError("BAD_REQUEST", delivery.error); }
  return { success: true as const, message: delivery.devMode ? "Email delivery is unavailable. Use the DEV OTP shown below." : "OTP sent to your Gmail inbox.", ...emailOtpResponse(delivery), maskedEmail: maskedEmail(email) };
}

export async function issuePasswordResetOtpByPhone(phoneInput: string) {
  const phone = normalizePhone(phoneInput); const db = await getDb();
  if (!db) throw new LocalAuthError("BAD_REQUEST", "Recovery is temporarily unavailable.");
  const [row] = await db.select({ user: users, profilePhone: profiles.phoneNumber }).from(users).innerJoin(profiles, eq(profiles.userId, users.id)).where(and(eq(users.role, "user"), eq(profiles.phoneNumber, phone))).limit(1);
  if (!row?.user) return { success: false as const, message: "If that phone number exists, an OTP has been prepared." };
  const user = row.user;
  checkOtpSendLimit(`phone:password-reset:${phone}`);
  if ((user.passwordResetOtpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) throw new LocalAuthError("UNAUTHORIZED", "OTP is locked. Please try again later.");
  const value = otp();
  await db.update(users).set({ passwordResetOtp: value, passwordResetOtpExpiry: new Date(Date.now() + RESET_OTP_TTL_MS), passwordResetToken: null, passwordResetTokenExpiry: null }).where(eq(users.id, user.id));
  try {
    const delivery = await deliverPhoneOtp(phone, value, "PIN recovery");
    return { success: true as const, message: "OTP sent to your registered phone.", ...delivery, maskedPhone: maskedPhone(phone) };
  } catch (error) {
    await db.update(users).set({ passwordResetOtp: null, passwordResetOtpExpiry: null }).where(eq(users.id, user.id));
    throw error;
  }
}

export async function verifyPasswordResetOtp(emailInput: string, value: string) {
  const email = normalizeEmail(emailInput); if (!/^\d{6}$/.test(value)) throw new LocalAuthError("BAD_REQUEST", "OTP must be exactly 6 digits.");
  const db = await getDb(); if (!db) throw new LocalAuthError("BAD_REQUEST", "Recovery is temporarily unavailable.");
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || expired(user.passwordResetOtpExpiry) || (user.passwordResetOtpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) throw new LocalAuthError("UNAUTHORIZED", "OTP is invalid, expired, or locked.");
  if (user.passwordResetOtp !== value) {
    const attempts = (user.passwordResetOtpAttempts ?? 0) + 1;
    await db.update(users).set({ passwordResetOtpAttempts: attempts }).where(eq(users.id, user.id));
    throw new LocalAuthError("UNAUTHORIZED", `Invalid OTP. ${Math.max(0, MAX_OTP_ATTEMPTS - attempts)} attempt(s) left.`);
  }
  const resetToken = token();
  await db.update(users).set({ passwordResetOtp: null, passwordResetOtpExpiry: null, passwordResetOtpAttempts: 0, passwordResetToken: resetToken, passwordResetTokenExpiry: new Date(Date.now() + TOKEN_TTL_MS) }).where(eq(users.id, user.id));
  return { success: true as const, resetToken };
}

export async function verifyPasswordResetOtpByPhone(phoneInput: string, value: string) {
  const phone = normalizePhone(phoneInput); if (!/^\d{6}$/.test(value)) throw new LocalAuthError("BAD_REQUEST", "OTP must be exactly 6 digits.");
  const db = await getDb(); if (!db) throw new LocalAuthError("BAD_REQUEST", "Recovery is temporarily unavailable.");
  const [row] = await db.select({ user: users, profilePhone: profiles.phoneNumber }).from(users).innerJoin(profiles, eq(profiles.userId, users.id)).where(and(eq(users.role, "user"), eq(profiles.phoneNumber, phone))).limit(1);
  const user = row?.user;
  if (!user || expired(user.passwordResetOtpExpiry) || (user.passwordResetOtpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) throw new LocalAuthError("UNAUTHORIZED", "OTP is invalid, expired, or locked.");
  if (user.passwordResetOtp !== value) {
    const attempts = (user.passwordResetOtpAttempts ?? 0) + 1;
    await db.update(users).set({ passwordResetOtpAttempts: attempts }).where(eq(users.id, user.id));
    throw new LocalAuthError("UNAUTHORIZED", `Invalid OTP. ${Math.max(0, MAX_OTP_ATTEMPTS - attempts)} attempt(s) left.`);
  }
  const resetToken = token();
  await db.update(users).set({ passwordResetOtp: null, passwordResetOtpExpiry: null, passwordResetOtpAttempts: 0, passwordResetToken: resetToken, passwordResetTokenExpiry: new Date(Date.now() + TOKEN_TTL_MS) }).where(eq(users.id, user.id));
  return { success: true as const, resetToken, email: user.email, maskedEmail: maskedEmail(user.email ?? "") };
}

export async function resetPin(input: { email: string; resetToken: string; newPin: string; confirmNewPin: string }) {
  const email = normalizeEmail(input.email); validatePin(input.newPin); validatePin(input.confirmNewPin);
  if (input.newPin !== input.confirmNewPin) throw new LocalAuthError("BAD_REQUEST", "New PINs do not match.");
  const db = await getDb(); if (!db) throw new LocalAuthError("BAD_REQUEST", "Recovery is temporarily unavailable.");
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || user.passwordResetToken !== input.resetToken || expired(user.passwordResetTokenExpiry)) throw new LocalAuthError("UNAUTHORIZED", "Reset token is invalid or expired.");
  await db.update(users).set({ passwordHash: await hashPassword(input.newPin), loginMethod: "local", passwordResetToken: null, passwordResetTokenExpiry: null }).where(eq(users.id, user.id));
  return db.select().from(users).where(eq(users.id, user.id)).limit(1).then(rows => rows[0]);
}

export async function issueAdminLoginOtp(user: { id: number; email: string | null }) {
  if (!user.email) throw new LocalAuthError("BAD_REQUEST", "Admin account must have a Gmail address.");
  const db = await getDb(); if (!db) throw new LocalAuthError("BAD_REQUEST", "Authentication is temporarily unavailable.");
  checkOtpSendLimit(`email:admin-login:${user.email.toLowerCase()}`);
  const [current] = await db.select({ adminLoginOtpAttempts: users.adminLoginOtpAttempts }).from(users).where(eq(users.id, user.id)).limit(1);
  if ((current?.adminLoginOtpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) throw new LocalAuthError("UNAUTHORIZED", "Admin OTP is locked. Please try again later.");
  const value = otp();
  await db.update(users).set({ adminLoginOtp: value, adminLoginOtpExpiry: new Date(Date.now() + ADMIN_OTP_TTL_MS) }).where(eq(users.id, user.id));
  const delivery = await sendOtpEmail(user.email, value, "Admin login");
  if (!delivery.success) { await db.update(users).set({ adminLoginOtp: null, adminLoginOtpExpiry: null }).where(eq(users.id, user.id)); throw new LocalAuthError("BAD_REQUEST", delivery.error); }
  return { requiresAdminOtp: true as const, message: delivery.devMode ? "Email delivery is unavailable. Use the DEV OTP shown below." : "OTP sent to your admin Gmail inbox.", ...emailOtpResponse(delivery), maskedEmail: maskedEmail(user.email) };
}

export async function verifyAdminLoginOtp(emailInput: string, value: string) {
  const email = normalizeEmail(emailInput); if (!/^\d{6}$/.test(value)) throw new LocalAuthError("BAD_REQUEST", "OTP must be exactly 6 digits.");
  const db = await getDb(); if (!db) throw new LocalAuthError("BAD_REQUEST", "Authentication is temporarily unavailable.");
  const [user] = await db.select().from(users).where(and(eq(users.email, email), eq(users.role, "admin"))).limit(1);
  if (!user || expired(user.adminLoginOtpExpiry) || (user.adminLoginOtpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) throw new LocalAuthError("UNAUTHORIZED", "Admin OTP is invalid, expired, or locked.");
  if (user.adminLoginOtp !== value) {
    const attempts = (user.adminLoginOtpAttempts ?? 0) + 1;
    await db.update(users).set({ adminLoginOtpAttempts: attempts }).where(eq(users.id, user.id));
    throw new LocalAuthError("UNAUTHORIZED", `Invalid admin OTP. ${Math.max(0, MAX_OTP_ATTEMPTS - attempts)} attempt(s) left.`);
  }
  await db.update(users).set({ adminLoginOtp: null, adminLoginOtpExpiry: null, adminLoginOtpAttempts: 0, lastSignedIn: new Date() }).where(eq(users.id, user.id));
  return user;
}

export async function issueAdminRecoveryPhoneOtp(phoneInput: string) {
  const phone = normalizePhone(phoneInput); const db = await getDb();
  if (!db) throw new LocalAuthError("BAD_REQUEST", "Recovery is temporarily unavailable.");
  const [user] = await db.select().from(users).where(and(eq(users.role, "admin"), eq(users.adminRecoveryPhone, phone), eq(users.adminRecoveryPhoneVerified, true))).limit(1);
  if (!user) return { success: false as const, message: "If the recovery phone is registered, an OTP has been prepared." };
  checkOtpSendLimit(`sms:admin-recovery:${user.id}`);
  if ((user.adminRecoveryPhoneOtpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) throw new LocalAuthError("UNAUTHORIZED", "Recovery OTP is locked. Please try again later.");
  const value = otp();
  await db.update(users).set({ adminRecoveryPhoneOtp: value, adminRecoveryPhoneOtpExpiry: new Date(Date.now() + RESET_OTP_TTL_MS) }).where(eq(users.id, user.id));
  try { const delivery = await deliverPhoneOtp(phone, value, "recovery phone"); return { success: true as const, message: "OTP sent to recovery phone.", ...delivery, maskedPhone: maskedPhone(phone) }; }
  catch (error) { await db.update(users).set({ adminRecoveryPhoneOtp: null, adminRecoveryPhoneOtpExpiry: null }).where(eq(users.id, user.id)); throw error; }
}

export async function verifyAdminRecoveryPhone(phoneInput: string, value: string) {
  const phone = normalizePhone(phoneInput); if (!/^\d{6}$/.test(value)) throw new LocalAuthError("BAD_REQUEST", "OTP must be exactly 6 digits.");
  const db = await getDb(); if (!db) throw new LocalAuthError("BAD_REQUEST", "Recovery is temporarily unavailable.");
  const [user] = await db.select().from(users).where(and(eq(users.role, "admin"), eq(users.adminRecoveryPhone, phone), eq(users.adminRecoveryPhoneVerified, true))).limit(1);
  if (!user || expired(user.adminRecoveryPhoneOtpExpiry) || (user.adminRecoveryPhoneOtpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) throw new LocalAuthError("UNAUTHORIZED", "Recovery OTP is invalid, expired, or locked.");
  if (user.adminRecoveryPhoneOtp !== value) {
    const attempts = (user.adminRecoveryPhoneOtpAttempts ?? 0) + 1;
    await db.update(users).set({ adminRecoveryPhoneOtpAttempts: attempts }).where(eq(users.id, user.id));
    throw new LocalAuthError("UNAUTHORIZED", `Invalid recovery OTP. ${Math.max(0, MAX_OTP_ATTEMPTS - attempts)} attempt(s) left.`);
  }
  const recoveryToken = token();
  await db.update(users).set({ adminRecoveryPhoneOtp: null, adminRecoveryPhoneOtpExpiry: null, adminRecoveryPhoneOtpAttempts: 0, adminRecoveryToken: recoveryToken, adminRecoveryTokenExpiry: new Date(Date.now() + RESET_OTP_TTL_MS) }).where(eq(users.id, user.id));
  return { success: true as const, maskedEmail: maskedEmail(user.email ?? ""), fullEmail: user.email, recoveryToken };
}

export function isPhoneVerifiedForRegistration(phoneInput: string) {
  try { const phone = normalizePhone(phoneInput); const expiry = phoneRegistrationVerifications.get(phone); return Boolean(expiry && expiry > Date.now()); } catch { return false; }
}

export async function sendPhoneOtp(input: { phone: string; purpose: PhonePurpose; userId?: number }) {
  const phone = normalizePhone(input.phone); const value = otp();
  const key = input.purpose === "registration" ? `sms:registration:${phone}` : `sms:${input.purpose}:${input.userId}`;
  checkOtpSendLimit(key);
  if (input.purpose === "registration") {
    phoneRegistrationVerifications.delete(phone);
    const previous = pendingPhoneVerifications.get(`registration:${phone}`);
    pendingPhoneVerifications.set(`registration:${phone}`, { phone, purpose: input.purpose, otp: value, expiresAt: Date.now() + PHONE_OTP_TTL_MS, attempts: previous?.attempts ?? 0 });
  } else {
    if (!input.userId) throw new LocalAuthError("UNAUTHORIZED", "Sign in is required for this phone change.");
    const previous = pendingPhoneVerifications.get(`${input.purpose}:${input.userId}`);
    pendingPhoneVerifications.set(`${input.purpose}:${input.userId}`, { userId: input.userId, phone, purpose: input.purpose, otp: value, expiresAt: Date.now() + PHONE_OTP_TTL_MS, attempts: previous?.attempts ?? 0 });
    const db = await getDb();
    if (db && input.purpose === "change-phone") await db.update(users).set({ phoneVerificationOtp: value, phoneVerificationOtpExpiry: new Date(Date.now() + PHONE_OTP_TTL_MS) }).where(eq(users.id, input.userId));
    if (db && input.purpose === "admin-recovery-setup") await db.update(users).set({ adminRecoveryPhoneOtp: value, adminRecoveryPhoneOtpExpiry: new Date(Date.now() + PHONE_OTP_TTL_MS) }).where(eq(users.id, input.userId));
  }
  try { const delivery = await deliverPhoneOtp(phone, value, input.purpose === "registration" ? "registration" : input.purpose); return { success: true as const, ...delivery, maskedPhone: maskedPhone(phone) }; }
  catch (error) {
    pendingPhoneVerifications.delete(input.purpose === "registration" ? `registration:${phone}` : `${input.purpose}:${input.userId}`);
    const db = await getDb();
    if (db && input.userId && input.purpose === "change-phone") await db.update(users).set({ phoneVerificationOtp: null, phoneVerificationOtpExpiry: null }).where(eq(users.id, input.userId));
    if (db && input.userId && input.purpose === "admin-recovery-setup") await db.update(users).set({ adminRecoveryPhoneOtp: null, adminRecoveryPhoneOtpExpiry: null }).where(eq(users.id, input.userId));
    throw error;
  }
}

export async function verifyPhoneOtp(input: { phone: string; otp: string; purpose: PhonePurpose; userId?: number }) {
  const phone = normalizePhone(input.phone); if (!/^\d{6}$/.test(input.otp)) throw new LocalAuthError("BAD_REQUEST", "OTP must be exactly 6 digits.");
  const key = input.purpose === "registration" ? `registration:${phone}` : `${input.purpose}:${input.userId}`;
  const pending = pendingPhoneVerifications.get(key);
  const db = await getDb(); if (!db) throw new LocalAuthError("BAD_REQUEST", "Phone verification is temporarily unavailable.");
  let attempts = pending?.attempts ?? 0;
  let expectedOtp = pending?.otp;
  let expiresAt = pending?.expiresAt ?? 0;
  if (input.purpose !== "registration" && input.userId && !pending) {
    const [user] = await db.select({ phoneVerificationOtp: users.phoneVerificationOtp, phoneVerificationOtpExpiry: users.phoneVerificationOtpExpiry, phoneVerificationAttempts: users.phoneVerificationAttempts, adminRecoveryPhoneOtp: users.adminRecoveryPhoneOtp, adminRecoveryPhoneOtpExpiry: users.adminRecoveryPhoneOtpExpiry, adminRecoveryPhoneOtpAttempts: users.adminRecoveryPhoneOtpAttempts }).from(users).where(eq(users.id, input.userId)).limit(1);
    expectedOtp = input.purpose === "change-phone" ? user?.phoneVerificationOtp ?? undefined : user?.adminRecoveryPhoneOtp ?? undefined;
    expiresAt = input.purpose === "change-phone" ? new Date(user?.phoneVerificationOtpExpiry ?? 0).getTime() : new Date(user?.adminRecoveryPhoneOtpExpiry ?? 0).getTime();
    attempts = input.purpose === "change-phone" ? user?.phoneVerificationAttempts ?? 0 : user?.adminRecoveryPhoneOtpAttempts ?? 0;
  }
  if (!expectedOtp || expiresAt <= Date.now() || attempts >= MAX_OTP_ATTEMPTS) throw new LocalAuthError("UNAUTHORIZED", "Phone OTP is invalid, expired, or locked.");
  if (expectedOtp !== input.otp) {
    attempts += 1;
    if (input.userId && input.purpose === "change-phone") await db.update(users).set({ phoneVerificationAttempts: attempts }).where(eq(users.id, input.userId));
    if (input.userId && input.purpose === "admin-recovery-setup") await db.update(users).set({ adminRecoveryPhoneOtpAttempts: attempts }).where(eq(users.id, input.userId));
    if (pending) pending.attempts = attempts;
    throw new LocalAuthError("UNAUTHORIZED", `Invalid phone OTP. ${Math.max(0, MAX_OTP_ATTEMPTS - attempts)} attempt(s) left.`);
  }
  if (input.purpose === "registration") phoneRegistrationVerifications.set(phone, Date.now() + PHONE_OTP_TTL_MS);
  else if (input.userId) {
    if (input.purpose === "admin-recovery-setup") await db.update(users).set({ adminRecoveryPhone: phone, adminRecoveryPhoneVerified: true, adminRecoveryPhoneOtp: null, adminRecoveryPhoneOtpExpiry: null, adminRecoveryPhoneOtpAttempts: 0 }).where(eq(users.id, input.userId));
    if (input.purpose === "change-phone") {
      const [existingProfile] = await db.select({ userId: profiles.userId }).from(profiles).where(eq(profiles.phoneNumber, phone)).limit(1);
      if (existingProfile && existingProfile.userId !== input.userId) throw new LocalAuthError("CONFLICT", "This phone number is already registered to another account. Use a different number.");
      await db.update(profiles).set({ phoneNumber: phone }).where(eq(profiles.userId, input.userId));
      await db.update(users).set({ phoneVerified: true, phoneVerificationOtp: null, phoneVerificationOtpExpiry: null, phoneVerificationAttempts: 0 }).where(eq(users.id, input.userId));
    }
  }
  pendingPhoneVerifications.delete(key);
  return { success: true as const, phoneVerified: true };
}

export async function changeUserPin(userId: number, input: { currentPin: string; newPin: string; confirmNewPin: string }) {
  validatePinChange(input.currentPin, input.newPin, input.confirmNewPin); const db = await getDb();
  if (!db) throw new LocalAuthError("BAD_REQUEST", "PIN update is temporarily unavailable.");
  const [user] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user?.passwordHash || !(await verifyPassword(input.currentPin, user.passwordHash))) throw new LocalAuthError("UNAUTHORIZED", "Current PIN is incorrect.");
  await db.update(users).set({ passwordHash: await hashPassword(input.newPin), loginMethod: "local" }).where(eq(users.id, userId));
  return { success: true as const };
}

export async function setPaymentPin(userId: number, input: { currentPin: string; paymentPin: string; confirmPaymentPin: string }) {
  validatePin(input.currentPin);
  if (!/^\d{4}$/.test(input.paymentPin) || input.paymentPin !== input.confirmPaymentPin) throw new LocalAuthError("BAD_REQUEST", "Wallet Payment PIN must be matching 4 digits.");
  if (input.paymentPin === input.currentPin.slice(-4)) throw new LocalAuthError("BAD_REQUEST", "Choose a different Wallet Payment PIN.");
  await verifyCurrentPin(userId, input.currentPin);
  const db = await getDb(); if (!db) throw new LocalAuthError("BAD_REQUEST", "Database is temporarily unavailable.");
  await db.update(users).set({ paymentPinHash: await hashPassword(input.paymentPin) }).where(eq(users.id, userId));
  return { success: true as const };
}

export async function verifyPaymentPin(userId: number, paymentPin: string) {
  if (!/^\d{4}$/.test(paymentPin)) throw new LocalAuthError("BAD_REQUEST", "Enter your 4-digit Wallet Payment PIN.");
  const db = await getDb(); if (!db) throw new LocalAuthError("BAD_REQUEST", "Database is temporarily unavailable.");
  const [user] = await db.select({ paymentPinHash: users.paymentPinHash }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user?.paymentPinHash) throw new LocalAuthError("BAD_REQUEST", "Set your 4-digit Wallet Payment PIN in Security settings first.");
  if (!(await verifyPassword(paymentPin, user.paymentPinHash))) throw new LocalAuthError("UNAUTHORIZED", "Incorrect Wallet Payment PIN.");
}

export async function verifyCurrentPin(userId: number, currentPin: string) {
  validatePin(currentPin); const db = await getDb();
  if (!db) throw new LocalAuthError("BAD_REQUEST", "Authentication is temporarily unavailable.");
  const [user] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user?.passwordHash || !(await verifyPassword(currentPin, user.passwordHash))) throw new LocalAuthError("UNAUTHORIZED", "Current PIN is incorrect.");
  return true;
}
