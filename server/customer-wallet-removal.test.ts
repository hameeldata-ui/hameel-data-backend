import { describe, expect, it } from "vitest";
import { isCustomerWalletDisabled } from "./customerWalletAccess";
import { informationPages } from "../client/src/pages/InfoPage";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("customer Wallet operational policy", () => {
  it("keeps the Wallet enabled and preserves the existing storage model", () => {
    expect(isCustomerWalletDisabled()).toBe(false);
    const schema = readFileSync(resolve(process.cwd(), "drizzle/schema.ts"), "utf8");
    expect(schema).toContain("walletTransactions");
    expect(schema).toContain('type: mysqlEnum("type", ["topup", "purchase", "refund", "adjustment"])');
  });

  it("exposes both Wallet funding and Wallet data checkout", () => {
    const customerRouter = readFileSync(resolve(process.cwd(), "server/featureRouters/customer.ts"), "utf8");
    const paymentRouter = readFileSync(resolve(process.cwd(), "server/featureRouters/payments.ts"), "utf8");
    const buyData = readFileSync(resolve(process.cwd(), "client/src/pages/BuyData.tsx"), "utf8");
    const home = readFileSync(resolve(process.cwd(), "client/src/pages/Home.tsx"), "utf8");
    const layout = readFileSync(resolve(process.cwd(), "client/src/components/CustomerLayout.tsx"), "utf8");
    const app = readFileSync(resolve(process.cwd(), "client/src/App.tsx"), "utf8");
    expect(customerRouter).toContain("payWithWallet");
    expect(paymentRouter).toContain("initializeWalletTopup");
    expect(paymentRouter).toContain("verifyWalletTopup");
    expect(buyData).toContain("Pay with Wallet");
    expect(buyData).toContain("payWithWallet");
    expect(home).toContain("Available Balance");
    expect(layout).toContain('{ label: "Wallet"');
    expect(app).toContain('path="/wallet"');
    expect(app).toContain('path="/wallet/add-money"');
  });

  it("keeps legal information aligned with the restored Wallet policy", () => {
    expect(informationPages.terms.sections[2].body).not.toContain("not currently available");
    expect(informationPages.refund.sections[0].body).toContain("refunded directly to that Wallet");
    expect(informationPages.faqs.sections[3].body).not.toContain("not currently available");
    expect(informationPages.privacy.intro).toContain("preserved historical records");
  });
});
