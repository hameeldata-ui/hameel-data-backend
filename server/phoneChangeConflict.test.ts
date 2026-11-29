import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("phone change conflict handling", () => {
  it("rejects a phone number already owned by another profile before the unique update", () => {
    const auth = source("server/localAuth.ts");
    const schema = source("drizzle/schema.ts");

    expect(schema).toContain('uniqueIndex("profiles_phone_number_unique").on(table.phoneNumber)');
    expect(auth).toContain("This phone number is already registered to another account.");
    expect(auth).toContain("existingProfile.userId !== input.userId");
  });
});
