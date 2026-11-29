import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const clientRoot = resolve(process.cwd(), "client/src");
const readClient = (relativePath: string) => readFileSync(resolve(clientRoot, relativePath), "utf8");

describe("customer information pages", () => {
  it("registers all public information routes", () => {
    const app = readClient("App.tsx");
    for (const path of ["/terms", "/refund-policy", "/privacy-policy", "/faqs", "/contact"]) expect(app).toContain(`path="${path}"`);
  });

  it("exposes information links from the dedicated customer shell footer", () => {
    const layout = readClient("components/CustomerLayout.tsx");
    for (const href of ["/terms", "/refund-policy", "/privacy-policy", "/faqs", "/contact"]) expect(layout).toContain(`href="${href}"`);
    expect(layout).toContain("const showFooter = informationPage");
  });

  it("exposes information links from the authenticated customer Profile", () => {
    const profile = readClient("pages/Profile.tsx");
    for (const href of ["/terms", "/refund-policy", "/privacy-policy", "/faqs"]) expect(profile).toContain(`href=\"${href}\"`);
  });

  it("keeps content grounded in supported payment, fulfillment, and privacy behavior", () => {
    const page = readClient("pages/InfoPage.tsx");
    for (const title of ["Terms & Conditions", "Refund Policy", "Privacy Policy", "Frequently Asked Questions"]) expect(page).toContain(title);
    expect(page).toContain("HAMEEL DATA");
    expect(page).toContain("accepted, pending, or unknown");
    expect(page).toContain("Wallet-paid data orders");
    expect(page).toContain("Paystack payments are verified on the server");
    expect(page).toContain("Server-side credentials and secrets are not intended to be displayed");
    expect(page).not.toContain("guaranteed delivery");
  });
});
