import { randomUUID } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, AuthenticatorTransport, RegistrationResponseJSON } from "@simplewebauthn/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "./db";
import { passkeyCredentials, users } from "../drizzle/schema";
import { LocalAuthError } from "./localAuth";

type PendingChallenge = { userId?: number; challenge: string; expiresAt: number };
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const pendingRegistration = new Map<string, PendingChallenge>();
const pendingAuthentication = new Map<string, PendingChallenge>();

function challengeToken() { return randomUUID(); }
function base64url(value: Uint8Array) { return Buffer.from(value).toString("base64url"); }
function fromBase64url(value: string) { return new Uint8Array(Buffer.from(value, "base64url")); }
function activeChallenge(store: Map<string, PendingChallenge>, token: string) {
  const entry = store.get(token);
  if (!entry || entry.expiresAt <= Date.now()) { store.delete(token); return undefined; }
  return entry;
}
export function requestConfig(req: { get(name: string): string | undefined; protocol: string }) {
  const host = req.get("host")?.split(",")[0]?.trim();
  if (!host) throw new LocalAuthError("BAD_REQUEST", "Passkey setup is unavailable on this host.");
  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const originHeader = req.get("origin")?.trim();
  let publicHost = forwardedHost || host;
  let publicProtocol = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto : req.protocol;
  if (originHeader) {
    try {
      const originUrl = new URL(originHeader);
      if (originUrl.hostname) {
        publicHost = originUrl.host;
        if (originUrl.protocol === "https:" || originUrl.protocol === "http:") publicProtocol = originUrl.protocol.slice(0, -1);
      }
    } catch { /* Ignore malformed Origin and use the forwarded/request host. */ }
  }
  const hostname = publicHost.split(":")[0].toLowerCase();
  const configuredRpID = process.env.WEBAUTHN_RP_ID?.trim().toLowerCase();
  const rpID = configuredRpID && (hostname === configuredRpID || hostname.endsWith(`.${configuredRpID}`)) ? configuredRpID : hostname;
  const configuredOrigin = process.env.WEBAUTHN_ORIGIN?.trim();
  let origin = `${publicProtocol}://${publicHost}`;
  if (configuredOrigin) {
    try {
      const configuredUrl = new URL(configuredOrigin);
      if (configuredUrl.hostname.toLowerCase() === hostname) origin = configuredUrl.origin;
    } catch { /* Ignore malformed or stale origin configuration and use the request host. */ }
  }
  return { rpID, origin };
}
function emailValue(value: unknown) {
  if (typeof value !== "string") return undefined;
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;
}
export async function createPasskeyRegistrationOptions(input: { req: { get(name: string): string | undefined; protocol: string }; userId: number; email: string; name: string | null }) {
  const db = await getDb();
  if (!db) throw new LocalAuthError("BAD_REQUEST", "Passkey setup is temporarily unavailable.");
  const existing = await db.select({ credentialId: passkeyCredentials.credentialId, transports: passkeyCredentials.transports }).from(passkeyCredentials).where(eq(passkeyCredentials.userId, input.userId));
  const options = await generateRegistrationOptions({
    ...requestConfig(input.req),
    rpName: "HAMEEL DATA",
    userName: input.email,
    userDisplayName: input.name || input.email,
    userID: new TextEncoder().encode(String(input.userId)),
    attestationType: "none",
    excludeCredentials: existing.map(item => ({ id: item.credentialId, transports: item.transports ? item.transports.split(",") : undefined })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
    preferredAuthenticatorType: "localDevice",
  });
  const requestId = challengeToken();
  pendingRegistration.set(requestId, { userId: input.userId, challenge: options.challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS });
  return { requestId, options };
}

export async function finishPasskeyRegistration(input: { req: { get(name: string): string | undefined; protocol: string }; userId: number; requestId: string; response: unknown }) {
  const pending = activeChallenge(pendingRegistration, input.requestId);
  if (!pending || pending.userId !== input.userId) throw new LocalAuthError("UNAUTHORIZED", "Passkey setup expired. Please try again.");
  pendingRegistration.delete(input.requestId);
  const verified = await verifyRegistrationResponse({
    response: input.response as RegistrationResponseJSON,
    expectedChallenge: pending.challenge,
    expectedOrigin: requestConfig(input.req).origin,
    expectedRPID: requestConfig(input.req).rpID,
    requireUserVerification: true,
  });
  if (!verified.verified || !verified.registrationInfo) throw new LocalAuthError("UNAUTHORIZED", "Fingerprint verification failed.");
  const credential = verified.registrationInfo.credential;
  const db = await getDb();
  if (!db) throw new LocalAuthError("BAD_REQUEST", "Passkey setup is temporarily unavailable.");
  try {
    await db.insert(passkeyCredentials).values({
      userId: input.userId,
      credentialId: credential.id,
      publicKey: base64url(credential.publicKey),
      counter: credential.counter,
      transports: Array.isArray((input.response as RegistrationResponseJSON).response?.transports) ? (input.response as RegistrationResponseJSON).response.transports?.join(",") : null,
    });
  } catch (error) {
    if (String(error).toLowerCase().includes("duplicate") || String(error).toLowerCase().includes("unique")) throw new LocalAuthError("CONFLICT", "This fingerprint is already registered.");
    throw error;
  }
  return { success: true as const };
}

export async function listPasskeyDevices(userId: number) {
  const db = await getDb();
  if (!db) throw new LocalAuthError("BAD_REQUEST", "Passkey management is temporarily unavailable.");
  return db.select({ id: passkeyCredentials.id, createdAt: passkeyCredentials.createdAt, transports: passkeyCredentials.transports })
    .from(passkeyCredentials)
    .where(eq(passkeyCredentials.userId, userId));
}

export async function removePasskeyDevice(userId: number, credentialId: number) {
  const db = await getDb();
  if (!db) throw new LocalAuthError("BAD_REQUEST", "Passkey management is temporarily unavailable.");
  await db.delete(passkeyCredentials).where(and(eq(passkeyCredentials.id, credentialId), eq(passkeyCredentials.userId, userId)));
  return { success: true as const };
}

export async function createPasskeyAuthenticationOptions(input: { req: { get(name: string): string | undefined; protocol: string }; email?: unknown; userId?: number }) {
  const db = await getDb();
  if (!db) throw new LocalAuthError("UNAUTHORIZED", "Fingerprint login is temporarily unavailable.");
  const email = emailValue(input.email);
  let userId: number | undefined = input.userId;
  let allowCredentials: { id: string; transports?: string[] }[] | undefined;
  if (userId === undefined && email) {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (user) {
      userId = user.id;
    }
  }
  if (userId !== undefined) {
    const credentials = await db.select({ credentialId: passkeyCredentials.credentialId, transports: passkeyCredentials.transports }).from(passkeyCredentials).where(eq(passkeyCredentials.userId, userId));
    allowCredentials = credentials.map(item => ({ id: item.credentialId, transports: item.transports ? item.transports.split(",") : undefined }));
  }
  const options = await generateAuthenticationOptions({
    ...requestConfig(input.req),
    allowCredentials: allowCredentials?.length ? allowCredentials : undefined,
    userVerification: "required",
  });
  const requestId = challengeToken();
  pendingAuthentication.set(requestId, { userId, challenge: options.challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS });
  return { requestId, options };
}

export async function finishPasskeyAuthentication(input: { req: { get(name: string): string | undefined; protocol: string }; requestId: string; response: unknown; expectedUserId?: number; allowExistingSession?: boolean }) {
  const pending = activeChallenge(pendingAuthentication, input.requestId);
  if (!pending) throw new LocalAuthError("UNAUTHORIZED", "Fingerprint login expired. Please try again.");
  pendingAuthentication.delete(input.requestId);
  const response = input.response as AuthenticationResponseJSON;
  if (!response || typeof response.id !== "string") throw new LocalAuthError("BAD_REQUEST", "Fingerprint response is invalid.");
  const db = await getDb();
  if (!db) throw new LocalAuthError("UNAUTHORIZED", "Fingerprint login is temporarily unavailable.");
  const [credential] = await db.select().from(passkeyCredentials).where(eq(passkeyCredentials.credentialId, response.id)).limit(1);
  if (!credential || (pending.userId && credential.userId !== pending.userId) || (input.expectedUserId && credential.userId !== input.expectedUserId)) throw new LocalAuthError("UNAUTHORIZED", "Fingerprint login is not available for this account.");
  const verified = await verifyAuthenticationResponse({
    response,
    expectedChallenge: pending.challenge,
    expectedOrigin: requestConfig(input.req).origin,
    expectedRPID: requestConfig(input.req).rpID,
    requireUserVerification: true,
    credential: {
      id: credential.credentialId,
      publicKey: fromBase64url(credential.publicKey),
      counter: credential.counter,
      transports: credential.transports ? credential.transports.split(",") as AuthenticatorTransport[] : undefined,
    },
  });
  if (!verified.verified) throw new LocalAuthError("UNAUTHORIZED", "Fingerprint verification failed.");
  if (verified.authenticationInfo.newCounter < credential.counter) throw new LocalAuthError("UNAUTHORIZED", "Fingerprint security check failed.");
  await db.update(passkeyCredentials).set({ counter: verified.authenticationInfo.newCounter }).where(eq(passkeyCredentials.id, credential.id));
  const [user] = await db.select().from(users).where(eq(users.id, credential.userId)).limit(1);
  if (!user || (user.role !== "user" && user.role !== "admin") || !user.email) throw new LocalAuthError("UNAUTHORIZED", "Fingerprint login is not available for this account.");
  if (!input.allowExistingSession && user.activeSessionId) throw new LocalAuthError("CONFLICT", "This account is already signed in on another device. Please log out there first.");
  await db.update(users).set({ lastSignedIn: new Date() }).where(eq(users.id, user.id));
  return user;
}
