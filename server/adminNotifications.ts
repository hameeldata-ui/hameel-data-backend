type ReceiptNotification = {
  requestId: number;
  amountKobo: number;
  customerName?: string | null;
  customerPhoneNumber?: string | null;
  transferReference: string;
};

function money(kobo: number) {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 2 }).format(kobo / 100);
}

export function formatNewReceiptAdminMessage(receipt: ReceiptNotification) {
  const customer = receipt.customerName || receipt.customerPhoneNumber || `Customer #${receipt.requestId}`;
  return `HAMEEL DATA\nNew wallet receipt received\nAmount: ${money(receipt.amountKobo)}\nCustomer: ${customer}${receipt.customerPhoneNumber ? ` (${receipt.customerPhoneNumber})` : ""}\nTransfer reference: ${receipt.transferReference}\nReview: /admin/receipt-verification`;
}

async function sendTelegram(message: string) {
  const token = process.env.ADMIN_TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.ADMIN_TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) return false;
  const response = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: message, disable_web_page_preview: true }),
  });
  return response.ok;
}

async function sendWhatsApp(message: string) {
  const accessToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const recipient = process.env.ADMIN_WHATSAPP_TO?.trim();
  if (!accessToken || !phoneNumberId || !recipient) return false;
  const response = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: recipient, type: "text", text: { preview_url: false, body: message } }),
  });
  return response.ok;
}

/** Best-effort only: an external notification must never block or undo a receipt submission. */
export async function notifyAdminsOfNewReceipt(receipt: ReceiptNotification) {
  const message = formatNewReceiptAdminMessage(receipt);
  const [telegram, whatsapp] = await Promise.allSettled([sendTelegram(message), sendWhatsApp(message)]);
  if (telegram.status === "rejected") console.warn("[Admin notification] Telegram delivery failed");
  if (whatsapp.status === "rejected") console.warn("[Admin notification] WhatsApp delivery failed");
  return { telegram: telegram.status === "fulfilled" && telegram.value, whatsapp: whatsapp.status === "fulfilled" && whatsapp.value };
}
