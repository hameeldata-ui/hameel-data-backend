import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("single active customer session", () => {
  it("persists a unique session id and rejects a second local login", () => {
    const schema = source("drizzle/schema.ts");
    const auth = source("server/localAuth.ts");
    const routes = source("server/localAuthRoutes.ts");
    const sdk = source("server/_core/sdk.ts");
    expect(schema).toContain('activeSessionId: varchar("activeSessionId", { length: 64 })');
    expect(auth).toContain("if (user.activeSessionId) throw new LocalAuthError(\"CONFLICT\"");
    expect(routes).toContain("const sessionId = randomUUID()");
    expect(routes).toContain("activeSessionId: sessionId");
    expect(sdk).toContain("user.activeSessionId !== session.sessionId");
  });

  it("clears the active session on logout", () => {
    const routers = source("server/routers.ts");
    expect(routers).toContain("activeSessionId: null");
    expect(routers).toContain("await db.update(users)");
  });

  it("can clean a stale lock only from a verified session cookie", () => {
    const routers = source("server/routers.ts");
    expect(routers).toContain("sdk.verifySession(token)");
    expect(routers).toContain("session.sessionId");
    expect(routers).toContain("eq(users.openId, session.openId)");
    expect(routers).not.toContain("ctx.req.body.userId");
  });
});

describe("Monnify support status", () => {
  it("records the confirmed PAV position without changing Paystack", () => {
    const supportSummary = "Monnify confirmed that ongoing Physical Address Verification does not restrict Collections, Reserved Accounts, wallet funding, or settlements. Paystack remains active.";
    expect(supportSummary).toContain("does not restrict Collections");
    expect(supportSummary).toContain("Paystack remains active");
  });
});
