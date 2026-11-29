import { afterEach, describe, expect, it, vi } from "vitest";
import { sendOtpEmail } from "./email";
import { sendTermiiSms } from "./termii";

const originalEnv = { ...process.env };

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe("production OTP delivery safety", () => {
  it("fails closed without a verified Resend sender and never returns an OTP", async () => {
    process.env.NODE_ENV = "production";
    process.env.RESEND_API_KEY = "test-key";
    delete process.env.RESEND_FROM_EMAIL;
    delete process.env.RESEND_VERIFIED_DOMAIN;

    const result = await sendOtpEmail("customer@gmail.com", "123456", "PIN recovery");
    expect(result).toMatchObject({ success: false, code: "UNVERIFIED_SENDER" });
    expect(result).not.toHaveProperty("otp");
    expect(result.error).not.toContain("123456");
  });

  it("uses the mocked Termii transport and parses a successful SMS response", async () => {
    process.env.TERMII_API_KEY = "test-key";
    process.env.TERMII_SENDER_ID = "HAMEELDATA";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: "ok", message_id: "msg-1" }), { status: 200 }));

    const result = await sendTermiiSms({ to: "09132406311", message: "OTP" }, fetchMock);
    expect(result).toMatchObject({ success: true, httpStatus: 200, messageId: "msg-1" });
    expect(fetchMock).toHaveBeenCalledOnce();
    const request = fetchMock.mock.calls[0]?.[1];
    expect(String(request?.body)).toContain('"sms":"OTP"');
    expect(String(request?.body)).toContain('"from":"HAMEELDATA"');
  });

  it("sends the approved registration wording through the DND channel", async () => {
    process.env.TERMII_API_KEY = "test-key";
    process.env.TERMII_SENDER_ID = "OE Alert";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: "ok", message_id: "registration-1" }), { status: 200 }));

    const result = await sendTermiiSms({
      to: "09132406311",
      message: "HAMEEL DATA vendor hub verification code is 123456. This code expires in 10 minutes. Do not share with anyone.",
    }, fetchMock);

    expect(result.success).toBe(true);
    const body = String(fetchMock.mock.calls[0]?.[1]?.body);
    expect(body).toContain('"from":"OE Alert"');
    expect(body).toContain('"channel":"dnd"');
    expect(body).toContain("HAMEEL DATA vendor hub verification code is 123456. This code expires in 10 minutes. Do not share with anyone.");
  });

  it("returns a safe failure for a mocked Termii provider error", async () => {
    process.env.TERMII_API_KEY = "test-key";
    process.env.TERMII_SENDER_ID = "HAMEELDATA";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ message: "insufficient balance" }), { status: 402 }));

    const result = await sendTermiiSms({ to: "09132406311", message: "OTP" }, fetchMock);
    expect(result).toMatchObject({ success: false, httpStatus: 402, insufficientBalance: true });
    expect(result.error).not.toContain("test-key");
  });
});
