import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("local customer authentication", () => {
  it("exposes separate registration and login endpoints", () => {
    const routes = source("server/localAuthRoutes.ts");
    expect(routes).toContain('app.post("/api/register"');
    expect(routes).toContain('requireString(body, "firstName"');
    expect(routes).toContain('requireString(body, "lastName"');
    expect(routes).toContain('requireString(body, "phoneNumber"');
    expect(routes).toContain('isPhoneVerifiedForRegistration(phoneNumber)');
    expect(routes).toContain('app.post("/api/login"');
    expect(routes).toContain('app.post("/api/session/recover"');
    expect(routes).toContain('app.post("/api/forgot-pin"');
    expect(routes).toContain('app.post("/api/forgot-pin-phone"');
    expect(routes).toContain('app.post("/api/verify-reset-phone-otp"');
    expect(routes).toContain('app.post("/api/reset-pin"');
    expect(routes).toContain('app.post("/api/auth/google"');
    expect(routes).toContain('res.cookie(COOKIE_NAME');
  });

  it("requires an exact six-digit PIN and preserves scrypt hashing", () => {
    const auth = source("server/localAuth.ts");
    expect(auth).toContain('if (!/^\\d{6}$/.test(pin))');
    expect(auth).toContain("scrypt$");
    expect(auth).toContain("timingSafeEqual");
    expect(source("client/src/pages/Home.tsx")).toContain("Forgot PIN? / Ka manta PIN?");
    expect(source("client/src/pages/Home.tsx")).toContain("Registered phone number");
    expect(source("client/src/pages/Home.tsx")).toContain("Enter the OTP sent to your registered phone");
    expect(source("client/src/pages/Home.tsx")).toContain("Canza lambar waya");
    expect(source("client/src/pages/Home.tsx")).toContain("Sign in to HAMEEL DATA with your Gmail and 6-digit PIN");
    expect(source("client/src/pages/Home.tsx")).not.toContain("Continue with Google");
  });

  it("stores only a server-side password hash and creates a normal customer account", () => {
    const schema = source("drizzle/schema.ts");
    const auth = source("server/localAuth.ts");
    expect(schema).toContain('passwordHash: varchar("passwordHash", { length: 255 })');
    expect(auth).toContain('loginMethod: "local"');
    expect(auth).toContain('await tx.insert(wallets).values({ userId, balanceKobo: 0 })');
    expect(schema).toContain('role: mysqlEnum("role", ["user", "admin"]).default("user").notNull()');
    expect(auth).not.toContain('role: "admin"');
  });

  it("keeps the managed OAuth callback isolated from customer login UI", () => {
    expect(source("client/src/pages/Home.tsx")).not.toContain("Continue with Google");
    expect(source("client/src/pages/Home.tsx")).not.toContain("startLogin()");
    expect(source("server/_core/oauth.ts")).toContain('app.get("/api/oauth/callback"');
    expect(source("server/_core/oauth.ts")).toContain("googleMode");
  });

  it("uses the approved ten-minute Termii registration message without exposing OTPs in production", () => {
    const auth = source("server/localAuth.ts");
    expect(auth).toContain("HAMEEL DATA vendor hub verification code is ${value}. This code expires in 10 minutes. Do not share with anyone.");
    expect(auth).toContain('process.env.NODE_ENV !== "production"');
  });

  it("does not expose password hashes in API responses", () => {
    const routes = source("server/localAuthRoutes.ts");
    expect(routes).toContain("function safeUser");
    expect(routes).toContain("return { id: user.id, name: user.name, email: user.email, role: user.role }");
    expect(routes).not.toContain("passwordHash: user.passwordHash");
  });

  it("keeps stale-session recovery credential-verified and customer-only", () => {
    const auth = source("server/localAuth.ts");
    const routes = source("server/localAuthRoutes.ts");
    expect(auth).toContain("recoverLocalCustomerSession");
    expect(auth).toContain('if (user.role !== "user") throw new LocalAuthError("UNAUTHORIZED"');
    expect(auth).toContain("activeSessionId: null");
    expect(routes).toContain('requireString(req.body ?? {}, "password"');
    expect(routes).toContain("await setSession(req, res, user)");
  });
});
