import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("Admin mobile input accessibility", () => {
  it("does not expose retired TOPPA checks or controls", () => {
    for (const file of [
      "client/src/pages/AdminDashboard.tsx",
      "client/src/pages/AdminRemaining.tsx",
      "client/src/pages/AdminPhase1.tsx",
    ]) {
      expect(source(file)).not.toContain("Authorize 1 read-only GET /balance");
      expect(source(file)).not.toContain("toppaMonitoring");
    }
    expect(source("client/src/pages/AdminDashboard.tsx")).toContain("CheapDataHub Balance");
  });

  it("keeps amount fields numeric, text fields editable, and mobile-scrollable", () => {
    const dashboard = source("client/src/pages/AdminDashboard.tsx");
    const remaining = source("client/src/pages/AdminRemaining.tsx");
    const phaseOne = source("client/src/pages/AdminPhase1.tsx");
    const review = source("client/src/components/RefundReviewPanel.tsx");
    expect(dashboard).toContain('inputMode="numeric" autoComplete="off" tabIndex={0}');
    expect(dashboard).toContain('inputMode="text" autoComplete="off" tabIndex={0}');
    expect(remaining).toContain('inputMode="text" autoComplete="off" tabIndex={0}');
    expect(remaining).toContain("CheapDataHub provider balance is not verified yet");
    expect(phaseOne).toContain('inputMode="numeric" autoComplete="off" tabIndex={0} onFocus');
    expect(review).toContain('<textarea inputMode="text" autoComplete="off" tabIndex={0}');
  });

  it("shows CheapDataHub as disabled until credentials and authorization are supplied", () => {
    const dashboard = source("client/src/pages/AdminDashboard.tsx");
    const settings = source("client/src/pages/AdminRemaining.tsx");
    expect(dashboard).toContain("CheapDataHub activation is pending");
    expect(settings).toContain("CheapDataHub provider balance is not verified yet");
    expect(settings).toContain("CheapDataHub credentials");
  });

  it("uses the mobile keyboard resize viewport and has no input-blocking overlay styles in Admin sources", () => {
    expect(source("client/index.html")).toContain("interactive-widget=resizes-content");
    for (const file of [
      "client/src/pages/AdminDashboard.tsx",
      "client/src/pages/AdminRemaining.tsx",
      "client/src/pages/AdminPhase1.tsx",
      "client/src/components/RefundReviewPanel.tsx",
    ]) {
      expect(source(file)).not.toContain("pointer-events-none");
      expect(source(file)).not.toContain("user-select-none");
    }
  });
});
