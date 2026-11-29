import { describe, expect, it } from "vitest";
import { authorizeWalletPayment, consumeWalletPaymentFingerprintAuthorization } from "./walletPaymentAuth";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("Wallet payment authorization", () => {
  it("consumes fingerprint authorization exactly once", () => {
    const userId = 900001;
    authorizeWalletPayment(userId);
    expect(consumeWalletPaymentFingerprintAuthorization(userId)).toBe(true);
    expect(consumeWalletPaymentFingerprintAuthorization(userId)).toBe(false);
  });

  it("requires a separate four-digit payment PIN and never stores it directly", () => {
    const auth = source("server/localAuth.ts");
    expect(auth).toContain("paymentPinHash");
    expect(auth).toContain("/^\\d{4}$/");
    expect(auth).toContain("hashPassword(input.paymentPin)");
    expect(auth).toContain("verifyPaymentPin");
    expect(auth).toContain("Incorrect Wallet Payment PIN.");
    expect(auth).not.toContain("paymentPin: input.paymentPin");
  });

  it("rejects missing or invalid PINs at the wallet authorization boundary", () => {
    const router = source("server/featureRouters/customer.ts");
    expect(router).toContain('if (!input.paymentPin) throw new TRPCError({ code: "BAD_REQUEST"');
    expect(router).toContain('paymentPin: z.string().regex(/^\\d{4}$/).optional()');
    expect(router).toContain('paymentMethod: z.enum(["pin", "fingerprint"])');
    expect(router).toContain("await verifyWalletPayment(ctx.user.id, input)");
  });

  it("wires both Data and bill wallet checkouts to PIN or fingerprint", () => {
    expect(source("client/src/pages/BuyData.tsx")).toContain('paymentMethod: "fingerprint"');
    expect(source("client/src/pages/BuyData.tsx")).toContain('paymentMethod: "pin"');
    expect(source("client/src/pages/BillCheckout.tsx")).toContain('paymentMethod: "fingerprint"');
    expect(source("client/src/pages/BillCheckout.tsx")).toContain('paymentMethod: "pin"');
  });

  it("wires TikTok wallet checkout to PIN or fingerprint authorization", () => {
    const router = source("server/featureRouters/tiktok.ts");
    const page = source("client/src/pages/TikTokBoosting.tsx");
    expect(router).toContain('paymentMethod: z.enum(["pin", "fingerprint"])');
    expect(router).toContain("verifyTikTokWalletPayment");
    expect(page).toContain('paymentMethod: "fingerprint"');
    expect(page).toContain('paymentMethod: "pin"');
    expect(page).toContain("authorizeWalletPaymentWithFingerprint");
  });

  it("debits TikTok orders from the HAMEEL DATA Wallet, never the Monnify bucket", () => {
    const tiktok = source("server/tiktok.ts");
    expect(tiktok).toContain("walletBalanceBuckets");
    expect(tiktok).toContain('eq(walletBalanceBuckets.source, "user_transfer")');
    expect(tiktok).toContain('source: "user_transfer"');
    expect(tiktok).toContain("HAMEEL DATA Wallet");
    expect(tiktok).not.toContain("wallets.balanceKobo");
  });

  it("allows long TikTok links to persist so successful orders reach TikTok Admin", () => {
    const router = source("server/featureRouters/tiktok.ts");
    const schema = source("drizzle/schema.ts");
    const page = source("client/src/pages/TikTokBoosting.tsx");
    expect(router).toContain("target: z.string().trim().min(3).max(2000)");
    expect(schema).toContain('target: varchar("target", { length: 2000 })');
    expect(page).toContain("maxLength={2000}");
    expect(source("server/tiktok.ts")).toContain("tiktokOrders");
  });
});
