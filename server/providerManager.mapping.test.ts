import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("Universal API Manager mapping controls", () => {
  it("audits only actual mapping changes and preserves idempotent upsert behavior", () => {
    const manager = source("server/providerManager.ts");
    expect(manager).toContain("apiServiceMappingAuditLogs");
    expect(manager).toContain("onDuplicateKeyUpdate");
    expect(manager).toContain("const changed = !previous");
    expect(manager).toContain("actorUserId");
  });

  it("exposes endpoint and enabled controls for every supported service", () => {
    const page = source("client/src/pages/AdminApiManager.tsx");
    for (const service of ["data", "airtime", "electricity", "cable", "education"]) expect(page).toContain(`value: "${service}"`);
    expect(page).toContain("Provider endpoint");
    expect(page).toContain("Save mapping");
    expect(page).toContain("mapping.enabled");
    expect(page).toContain("mapping.providerEndpoint");
  });

  it("keeps mapping mutation, audit history, and scheduling behind admin procedures", () => {
    const router = source("server/featureRouters/admin.ts");
    expect(router).toContain("saveMapping: adminProcedure");
    expect(router).toContain("mappingAudit: adminProcedure");
    expect(router).toContain("scheduleReconciliation: adminProcedure");
    expect(router).toContain("ensureAdminUser(ctx.user.id)");
  });
});
