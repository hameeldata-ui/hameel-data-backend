import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("HAMEEL readable light theme", () => {
  it("keeps normal surfaces white and normal text black while preserving status colors", () => {
    const css = readFileSync(resolve(process.cwd(), "client/src/index.css"), "utf8");

    expect(css).toContain("--background: #FFFFFF");
    expect(css).toContain("background-color: #FFFFFF !important");
    expect(css).toContain("color: #111111 !important");
    expect(css).toContain("background: #FEE2E2 !important");
    expect(css).toContain("background: #FEF3C7 !important");
    expect(css).toContain("background: #DCFCE7 !important");
    expect(css).toContain("color: #B91C1C !important");
    expect(css).toContain("color: #166534 !important");
    expect(css).toContain("color: #92400E !important");
    expect(css).toContain(".registration-modal input {");
    expect(css).toContain("background-color: #1E9E50 !important;");
    expect(css).toContain("-webkit-text-fill-color: #FFFFFF !important;");
  });
});
