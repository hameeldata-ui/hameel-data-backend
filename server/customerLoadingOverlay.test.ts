import { describe, expect, it } from "vitest";
import { isValidElement } from "react";
import CustomerLoadingOverlay from "../client/src/components/CustomerLoadingOverlay";

describe("CustomerLoadingOverlay", () => {
  it("renders nothing when loading is complete", () => {
    expect(CustomerLoadingOverlay({ visible: false })).toBeNull();
  });

  it("renders the unified full-screen H loading screen", () => {
    const element = CustomerLoadingOverlay({ visible: true });
    expect(isValidElement(element)).toBe(true);
    if (!isValidElement(element)) return;
    expect(element.type.name).toBe("HLoadingScreen");
    expect(element.props.visible).toBe(true);
    expect(element.props.label).toBe("Loading...");
  });
});
