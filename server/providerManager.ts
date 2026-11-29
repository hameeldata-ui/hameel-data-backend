import { and, desc, eq } from "drizzle-orm";
import { apiProviderHealthEvents, apiProviders, apiServiceMappingAuditLogs, apiServiceMappings } from "../drizzle/schema";
import { BusinessRuleError, getDb } from "./db";
import { CHEAPDATAHUB_BASE_URL, CHEAPDATAHUB_PROVIDER_NAME, CHEAPDATAHUB_PROVIDER_SLUG, CHEAPDATAHUB_SERVICES } from "./cheapdatahubProvider";

export const UNIVERSAL_PROVIDER_CATALOG = [
  { slug: CHEAPDATAHUB_PROVIDER_SLUG, displayName: CHEAPDATAHUB_PROVIDER_NAME, baseUrl: CHEAPDATAHUB_BASE_URL, credentialSecretName: "CHEAPDATAHUB_API_KEY" },
  { slug: "vtu-ng", displayName: "VTU.ng", baseUrl: "", credentialSecretName: "VTU_NG_API_KEY" },
  { slug: "resellerclub", displayName: "ResellerClub", baseUrl: "", credentialSecretName: "RESELLERCLUB_API_KEY" },
  { slug: "myorderbox", displayName: "MyOrderBox", baseUrl: "", credentialSecretName: "MYORDERBOX_API_KEY" },
] as const;

export const UNIVERSAL_SERVICES = ["data", "airtime", "electricity", "cable", "education"] as const;

function safeError(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 1000) : "Provider connection failed.";
}

export async function listProviderManager() {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const providers = (await db.select().from(apiProviders).orderBy(apiProviders.displayName)).filter(provider => provider.slug !== "toppa" && provider.slug !== "nata-ng");
  const mappings = await db.select().from(apiServiceMappings);
  return providers.map(provider => ({
    ...provider,
    credentialConfigured: Boolean(process.env[provider.credentialSecretName]?.trim()),
    mappings: provider.slug === CHEAPDATAHUB_PROVIDER_SLUG && !mappings.some(mapping => mapping.providerId === provider.id)
      ? CHEAPDATAHUB_SERVICES.map(service => ({ id: 0, providerId: provider.id, service, providerEndpoint: null, enabled: false, createdAt: provider.createdAt, updatedAt: provider.updatedAt, readiness: "awaiting_credentials_and_activation" as const }))
      : mappings.filter(mapping => mapping.providerId === provider.id),
  }));
}

export async function recordCheapDataHubBalance(input: { status: "verified" | "unavailable" | "awaiting_credentials" | "awaiting_authorization"; balance: number | null; lastUpdatedAt: Date | null; error: string | null }) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [provider] = await db.select({ id: apiProviders.id }).from(apiProviders).where(eq(apiProviders.slug, CHEAPDATAHUB_PROVIDER_SLUG)).limit(1);
  if (!provider) throw new BusinessRuleError("CheapDataHub provider metadata is not configured.");
  const checkedAt = input.lastUpdatedAt ?? new Date();
  const healthStatus: "healthy" | "degraded" | "offline" = input.status === "verified" ? "healthy" : input.status === "unavailable" ? "degraded" : "offline";
  await db.insert(apiProviderHealthEvents).values({ providerId: provider.id, status: healthStatus, httpStatus: null, responseMs: null, errorMessage: input.error });
  await db.update(apiProviders).set({ healthStatus, lastCheckedAt: checkedAt, lastError: input.error, lastBalanceKobo: input.balance === null ? null : Math.round(input.balance * 100), lastBalanceCheckedAt: input.balance === null ? null : checkedAt }).where(eq(apiProviders.id, provider.id));
  return { providerId: provider.id, healthStatus, checkedAt };
}

export async function saveProvider(input: { id?: number; slug: string; displayName: string; baseUrl: string; credentialSecretName: string; enabled: boolean; isPrimary: boolean }) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  if (!/^[a-z0-9-]{2,64}$/.test(input.slug)) throw new BusinessRuleError("Provider slug is invalid.");
  if (input.baseUrl && !/^https:\/\//i.test(input.baseUrl)) throw new BusinessRuleError("Provider base URL must use HTTPS.");
  if (!/^[A-Z][A-Z0-9_]{2,119}$/.test(input.credentialSecretName)) throw new BusinessRuleError("Credential must reference a server-side secret name.");
  if (input.id) {
    await db.update(apiProviders).set({ slug: input.slug, displayName: input.displayName.trim(), baseUrl: input.baseUrl.trim(), credentialSecretName: input.credentialSecretName, enabled: input.enabled, isPrimary: input.isPrimary }).where(eq(apiProviders.id, input.id));
  } else {
    await db.insert(apiProviders).values({ slug: input.slug, displayName: input.displayName.trim(), baseUrl: input.baseUrl.trim(), credentialSecretName: input.credentialSecretName, enabled: input.enabled, isPrimary: input.isPrimary });
  }
  const [provider] = await db.select().from(apiProviders).where(eq(apiProviders.slug, input.slug)).limit(1);
  if (!provider) throw new BusinessRuleError("Provider could not be saved.");
  return { ...provider, credentialConfigured: Boolean(process.env[provider.credentialSecretName]?.trim()) };
}

export async function saveServiceMapping(input: { providerId: number; service: string; providerEndpoint: string; enabled: boolean }, actorUserId: number) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  if (!UNIVERSAL_SERVICES.includes(input.service as typeof UNIVERSAL_SERVICES[number])) throw new BusinessRuleError("Unsupported service mapping.");
  if (!input.providerEndpoint.trim().startsWith("/") && input.providerEndpoint.trim() !== "PENDING_OFFICIAL_DOCUMENTATION") throw new BusinessRuleError("Provider endpoint must be a relative path or the documentation-pending placeholder.");
  const [previous] = await db.select().from(apiServiceMappings).where(and(eq(apiServiceMappings.providerId, input.providerId), eq(apiServiceMappings.service, input.service))).limit(1);
  await db.insert(apiServiceMappings).values({ providerId: input.providerId, service: input.service, providerEndpoint: input.providerEndpoint.trim(), enabled: input.enabled }).onConflictDoUpdate({ target: [apiServiceMappings.providerId, apiServiceMappings.service], set: { providerEndpoint: input.providerEndpoint.trim(), enabled: input.enabled } });
  const [mapping] = await db.select().from(apiServiceMappings).where(and(eq(apiServiceMappings.providerId, input.providerId), eq(apiServiceMappings.service, input.service))).limit(1);
  if (!mapping) throw new BusinessRuleError("Service mapping could not be saved.");
  const changed = !previous || previous.providerEndpoint !== mapping.providerEndpoint || previous.enabled !== mapping.enabled;
  if (changed) {
    await db.insert(apiServiceMappingAuditLogs).values({ providerId: input.providerId, service: input.service, previousEndpoint: previous?.providerEndpoint ?? null, newEndpoint: mapping.providerEndpoint, previousEnabled: previous?.enabled ?? null, newEnabled: mapping.enabled, actorUserId });
  }
  return mapping;
}

export async function listMappingAuditLogs(providerId: number) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  return db.select().from(apiServiceMappingAuditLogs).where(eq(apiServiceMappingAuditLogs.providerId, providerId)).orderBy(desc(apiServiceMappingAuditLogs.createdAt)).limit(50);
}

export async function testProviderConnection(providerId: number) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  const [provider] = await db.select().from(apiProviders).where(eq(apiProviders.id, providerId)).limit(1);
  if (!provider) throw new BusinessRuleError("Provider not found.");
  const token = process.env[provider.credentialSecretName]?.trim();
  const startedAt = Date.now();
  if (!token) {
    const errorMessage = `Secret ${provider.credentialSecretName} is not configured.`;
    await db.insert(apiProviderHealthEvents).values({ providerId, status: "offline", httpStatus: null, responseMs: 0, errorMessage });
    await db.update(apiProviders).set({ healthStatus: "offline", lastCheckedAt: new Date(), lastError: errorMessage }).where(eq(apiProviders.id, providerId));
    return { providerId, status: "offline" as const, httpStatus: null, responseMs: 0, errorMessage, credentialConfigured: false };
  }
  if (!provider.baseUrl) throw new BusinessRuleError("Provider base URL is not configured.");
  try {
    const endpoint = provider.baseUrl;
    const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}`, "X-API-KEY": token, Accept: "application/json" } });
    const responseMs = Date.now() - startedAt;
    const status = response.ok ? "healthy" : response.status >= 500 ? "offline" : "degraded";
    const errorMessage = response.ok ? null : `HTTP ${response.status}`;
    await db.insert(apiProviderHealthEvents).values({ providerId, status, httpStatus: response.status, responseMs, errorMessage });
    await db.update(apiProviders).set({ healthStatus: status, lastCheckedAt: new Date(), lastError: errorMessage }).where(eq(apiProviders.id, providerId));
    return { providerId, status, httpStatus: response.status, responseMs, errorMessage, credentialConfigured: true };
  } catch (error) {
    const responseMs = Date.now() - startedAt;
    const errorMessage = safeError(error);
    await db.insert(apiProviderHealthEvents).values({ providerId, status: "offline", httpStatus: null, responseMs, errorMessage });
    await db.update(apiProviders).set({ healthStatus: "offline", lastCheckedAt: new Date(), lastError: errorMessage }).where(eq(apiProviders.id, providerId));
    return { providerId, status: "offline" as const, httpStatus: null, responseMs, errorMessage, credentialConfigured: true };
  }
}

export async function listProviderHealth(providerId: number) {
  const db = await getDb();
  if (!db) throw new BusinessRuleError("The database is not available.");
  return db.select().from(apiProviderHealthEvents).where(eq(apiProviderHealthEvents.providerId, providerId)).orderBy(desc(apiProviderHealthEvents.checkedAt)).limit(20);
}
