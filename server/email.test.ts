import { describe, expect, it } from "vitest";
import { sendOtpEmail } from "./email";

describe("OTP email adapter", () => {
  it("keeps login usable with a DEV fallback when Resend is not configured", async () => {
    const previous = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    const result = await sendOtpEmail("customer@example.com", "123456", "PIN recovery");
    expect(result).toMatchObject({ success: true, devMode: true, otp: "123456" });
    if (previous === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = previous;
  });
});
