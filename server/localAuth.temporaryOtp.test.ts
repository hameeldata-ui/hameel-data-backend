import express from "express";
import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { registerLocalAuthRoutes } from "./localAuthRoutes";

describe("temporary authentication OTP configuration", () => {
  const previousCustomer = process.env.CUSTOMER_REGISTRATION_OTP_REQUIRED;
  const previousAdmin = process.env.ADMIN_LOGIN_OTP_REQUIRED;

  afterEach(() => {
    if (previousCustomer === undefined) delete process.env.CUSTOMER_REGISTRATION_OTP_REQUIRED;
    else process.env.CUSTOMER_REGISTRATION_OTP_REQUIRED = previousCustomer;
    if (previousAdmin === undefined) delete process.env.ADMIN_LOGIN_OTP_REQUIRED;
    else process.env.ADMIN_LOGIN_OTP_REQUIRED = previousAdmin;
  });

  it("reports the supplied temporary bypass flags without exposing any secret", async () => {
    process.env.CUSTOMER_REGISTRATION_OTP_REQUIRED = "false";
    process.env.ADMIN_LOGIN_OTP_REQUIRED = "false";
    const app = express();
    registerLocalAuthRoutes(app);
    const server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", () => resolve()));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Test server did not start");
      const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/config`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ customerRegistrationOtpRequired: false, adminLoginOtpRequired: false });
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});
