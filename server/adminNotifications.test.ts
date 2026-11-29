import { describe, expect, it } from "vitest";
import { formatNewReceiptAdminMessage, notifyAdminsOfNewReceipt } from "./adminNotifications";

describe("admin receipt notifications", () => {
  it("formats a short useful receipt message", () => {
    const message = formatNewReceiptAdminMessage({ requestId: 12, amountKobo: 100000, customerName: "Yayana", customerPhoneNumber: "09054801440", transferReference: "TRF-123" });
    expect(message).toContain("HAMEEL DATA");
    expect(message).toContain("₦1,000.00");
    expect(message).toContain("Yayana");
    expect(message).toContain("TRF-123");
  });

  it("does not attempt external delivery when credentials are absent", async () => {
    const saved = {
      telegramToken: process.env.ADMIN_TELEGRAM_BOT_TOKEN,
      telegramChat: process.env.ADMIN_TELEGRAM_CHAT_ID,
      whatsappToken: process.env.WHATSAPP_CLOUD_ACCESS_TOKEN,
      whatsappPhone: process.env.WHATSAPP_PHONE_NUMBER_ID,
      whatsappTo: process.env.ADMIN_WHATSAPP_TO,
    };
    delete process.env.ADMIN_TELEGRAM_BOT_TOKEN;
    delete process.env.ADMIN_TELEGRAM_CHAT_ID;
    delete process.env.WHATSAPP_CLOUD_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.ADMIN_WHATSAPP_TO;
    try {
      await expect(notifyAdminsOfNewReceipt({ requestId: 1, amountKobo: 1000, transferReference: "TRF-1" })).resolves.toEqual({ telegram: false, whatsapp: false });
    } finally {
      if (saved.telegramToken !== undefined) process.env.ADMIN_TELEGRAM_BOT_TOKEN = saved.telegramToken;
      if (saved.telegramChat !== undefined) process.env.ADMIN_TELEGRAM_CHAT_ID = saved.telegramChat;
      if (saved.whatsappToken !== undefined) process.env.WHATSAPP_CLOUD_ACCESS_TOKEN = saved.whatsappToken;
      if (saved.whatsappPhone !== undefined) process.env.WHATSAPP_PHONE_NUMBER_ID = saved.whatsappPhone;
      if (saved.whatsappTo !== undefined) process.env.ADMIN_WHATSAPP_TO = saved.whatsappTo;
    }
  });
});
