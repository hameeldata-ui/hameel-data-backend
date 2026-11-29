import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const serverRoot = new URL("./", import.meta.url);
const read = (relativePath: string) => readFileSync(new URL(relativePath, serverRoot), "utf8");

describe("Ghana data removal safety", () => {
  it("keeps active customer catalogue and payment inputs Nigeria-only", () => {
    const customer = read("./featureRouters/customer.ts");
    const payments = read("./featureRouters/payments.ts");
    const db = read("./db.ts");
    const catalogue = read("../client/src/components/PlanCatalogue.tsx");

    expect(customer).toContain('z.literal("NG")');
    expect(customer).not.toContain('z.enum(["NG", "GH"])');
    expect(payments).toContain('country: z.literal("NG")');
    expect(payments).not.toContain("createJiyuDataMockPendingResult");
    expect(db).toContain('eq(dataPlans.country, "NG")');
    expect(db).not.toContain("listJiyuDataGhanaCatalog");
    expect(catalogue).toContain('const country = "NG" as const');
    expect(catalogue).not.toMatch(/Ghana|Telecel|AirtelTigo|\+233/i);
  });

  it("retires the Ghana provider module so it cannot be called by active code", () => {
    expect(existsSync(new URL("./jiyudata.ts", serverRoot))).toBe(false);
    expect(existsSync(new URL("./jiyudata.credentials.test.ts", serverRoot))).toBe(false);
    expect(existsSync(new URL("./jiyudata.ghana.test.ts", serverRoot))).toBe(false);
  });
});
