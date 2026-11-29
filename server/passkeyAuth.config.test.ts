import { describe, expect, it } from "vitest";
import { requestConfig } from "./passkeyAuth";

describe("WebAuthn request configuration", () => {
  it("uses the forwarded public HTTPS origin behind the production proxy", () => {
    const headers: Record<string, string> = {
      host: "127.0.0.1:3000",
      "x-forwarded-host": "datavendor-ddfkgsz7.manus.space",
      "x-forwarded-proto": "https",
    };
    const result = requestConfig({ protocol: "http", get: name => headers[name.toLowerCase()] });
    expect(result).toEqual({
      rpID: "datavendor-ddfkgsz7.manus.space",
      origin: "https://datavendor-ddfkgsz7.manus.space",
    });
  });

  it("prefers a valid browser Origin host when supplied", () => {
    const headers: Record<string, string> = {
      host: "127.0.0.1:3000",
      "x-forwarded-host": "stale.internal.example",
      "x-forwarded-proto": "http",
      origin: "https://datavendor-ddfkgsz7.manus.space",
    };
    const result = requestConfig({ protocol: "http", get: name => headers[name.toLowerCase()] });
    expect(result).toEqual({
      rpID: "datavendor-ddfkgsz7.manus.space",
      origin: "https://datavendor-ddfkgsz7.manus.space",
    });
  });
});
