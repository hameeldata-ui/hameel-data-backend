import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (file: string) =>
  readFileSync(resolve(process.cwd(), file), "utf8");

describe("TikTok Admin mobile layout and order link actions", () => {
  it("keeps the admin content full-width and prevents long links from overflowing on mobile", () => {
    const page = source("client/src/pages/TikTokAdmin.tsx");
    const layout = source("client/src/components/DashboardLayout.tsx");

    expect(page).toContain("mx-auto w-full min-w-0 max-w-7xl overflow-x-hidden");
    expect(page).toContain("w-full min-w-0 overflow-hidden rounded-xl");
    expect(page).toContain("break-all text-sm leading-5");
    expect(layout).toContain('className="w-full min-w-0 overflow-x-hidden bg-[#f5f7fb]"');
    expect(layout).toContain("min-h-screen w-full min-w-0 flex-1");
  });

  it("provides a copy-link action that copies the customer target and shows feedback", () => {
    const page = source("client/src/pages/TikTokAdmin.tsx");

    expect(page).toContain('await navigator.clipboard.writeText(target)');
    expect(page).toContain('setCopiedReference(reference)');
    expect(page).toContain('"Copy Link"');
    expect(page).toContain('"Copied"');
    expect(page).toContain("copyLink(order.reference, order.target)");
  });

  it("keeps the existing manual status controls and five-second admin refresh", () => {
    const page = source("client/src/pages/TikTokAdmin.tsx");

    expect(page).toContain("refetchInterval: 5000");
    expect(page).toContain('status: "pending"');
    expect(page).toContain('status: "in_progress"');
    expect(page).toContain('status: "completed"');
    expect(page).toContain('status: "cancelled"');
  });

  it("keeps note saving and customer context visible for manual processing", () => {
    const page = source("client/src/pages/TikTokAdmin.tsx");
    const backend = source("server/tiktok.ts");

    expect(page).toContain("Save Note");
    expect(page).toContain("saveNote(order)");
    expect(page).toContain("View full link/details");
    expect(page).toContain("Customer:");
    expect(page).toContain("customer name, phone number");
    expect(page).toContain("Search order ID, customer name, phone, or link");
    expect(page).toContain("Clear search");
    expect(page).toContain('onClick={() => setSearch("")}');
    expect(page).toContain("Recent searches");
    expect(page).toContain("Clear history");
    expect(page).toContain("localStorage");
    expect(page).toContain('event.key === "Enter"');
    expect(backend).toContain("customerName: profiles.fullName");
    expect(backend).toContain("customerPhone: profiles.phoneNumber");
  });
});
