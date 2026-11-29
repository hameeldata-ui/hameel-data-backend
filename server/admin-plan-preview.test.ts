import { describe, expect, it } from "vitest";
import { formatProviderPlanId } from "../shared/catalogPreview";

describe("Admin Preview CheapDataHub Plan ID display", () => {
  it("shows the persisted provider Plan ID", () => {
    expect(formatProviderPlanId("44")).toBe("44");
    expect(formatProviderPlanId("81")).toBe("81");
  });

  it("uses a safe placeholder when a legacy row has no provider ID", () => {
    expect(formatProviderPlanId(null)).toBe("—");
    expect(formatProviderPlanId(undefined)).toBe("—");
  });
});
