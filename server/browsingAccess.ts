import { and, eq, gt } from "drizzle-orm";
import { browsingAccessWindows } from "../drizzle/schema";
import { getDb } from "./db";

export const BROWSING_ACCESS_SCOPE = "hameel-data-guest-browsing";
export const BROWSING_ACCESS_HOURS = 336;
export const BROWSING_ACCESS_MS = BROWSING_ACCESS_HOURS * 60 * 60 * 1000;

export type BrowsingAccessWindow = {
  activatedAt: Date;
  expiresAt: Date;
  active: boolean;
};

export function isBrowsingAccessWindowActive(window: { activatedAt: Date; expiresAt: Date }, now = new Date()): boolean {
  return window.activatedAt <= now && now < window.expiresAt;
}

export async function getBrowsingAccessWindow(now = new Date()): Promise<BrowsingAccessWindow | null> {
  const database = await getDb();
  if (!database) return null;
  const [window] = await database
    .select({ activatedAt: browsingAccessWindows.activatedAt, expiresAt: browsingAccessWindows.expiresAt })
    .from(browsingAccessWindows)
    .where(and(eq(browsingAccessWindows.scope, BROWSING_ACCESS_SCOPE), gt(browsingAccessWindows.expiresAt, now)))
    .limit(1);
  if (!window) return null;
  return { ...window, active: isBrowsingAccessWindowActive(window, now) };
}

export async function isGuestBrowsingAccessActive(now = new Date()): Promise<boolean> {
  const window = await getBrowsingAccessWindow(now);
  return Boolean(window?.active);
}

export function calculateBrowsingExpiry(activatedAt: Date): Date {
  return new Date(activatedAt.getTime() + BROWSING_ACCESS_MS);
}
