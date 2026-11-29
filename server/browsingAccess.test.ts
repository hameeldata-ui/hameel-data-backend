import { describe, expect, it } from "vitest";
import { calculateBrowsingExpiry, isBrowsingAccessWindowActive, BROWSING_ACCESS_HOURS } from "./browsingAccess";
import { readFileSync } from "node:fs";

const projectRoot = process.cwd();
const source = (relativePath: string) => readFileSync(`${projectRoot}/${relativePath}`, "utf8");

describe("HAMEEL DATA guest browsing access", () => {
  it("uses exactly 336 hours", () => {
    const activatedAt = new Date("2026-11-03T11:03:32.000Z");
    const expiresAt = calculateBrowsingExpiry(activatedAt);
    expect(BROWSING_ACCESS_HOURS).toBe(336);
    expect(expiresAt.toISOString()).toBe("2026-11-17T11:03:32.000Z");
  });

  it("is active only inside the server-recorded interval", () => {
    const activatedAt = new Date("2026-11-03T11:03:32.000Z");
    const expiresAt = calculateBrowsingExpiry(activatedAt);
    expect(isBrowsingAccessWindowActive({ activatedAt, expiresAt }, activatedAt)).toBe(true);
    expect(isBrowsingAccessWindowActive({ activatedAt, expiresAt }, new Date(expiresAt.getTime() - 1))).toBe(true);
    expect(isBrowsingAccessWindowActive({ activatedAt, expiresAt }, expiresAt)).toBe(false);
    expect(isBrowsingAccessWindowActive({ activatedAt, expiresAt }, new Date(expiresAt.getTime() + 1))).toBe(false);
  });

  it("gates only guest catalogue browsing and leaves purchase procedures protected", () => {
    const customerRouter = source("server/featureRouters/customer.ts");
    expect(customerRouter).toContain("if (!ctx.user && !(await isGuestBrowsingAccessActive()))");
    expect(customerRouter).toContain('payWithWallet: protectedProcedure');
    expect(source("server/featureRouters/payments.ts")).toContain("initializeDataOrder: protectedProcedure");
    expect(source("server/featureRouters/payments.ts")).toContain("initializeWalletTopup: protectedProcedure");
    expect(source("server/featureRouters/payments.ts")).toContain("initializeBillOrder: protectedProcedure");
  });

  it("keeps the guest catalogue limited to Nigeria networks", () => {
    const catalogue = source("client/src/components/PlanCatalogue.tsx");
    expect(catalogue).toContain('const nigeriaNetworks = ["All", "MTN", "Airtel", "Glo", "9mobile"]');
    expect(catalogue).not.toContain("Telecel");
    expect(catalogue).not.toContain("AirtelTigo");
  });
});
