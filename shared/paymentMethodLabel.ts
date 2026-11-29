export type PaymentMethod = "wallet" | "paystack" | "monnify";

export function paymentStatusLabel(paymentMethod: PaymentMethod, paymentStatus: string): string {
  const methodLabel = paymentMethod === "paystack" ? "Paystack" : paymentMethod === "monnify" ? "Monnify" : "Wallet";
  return `${methodLabel} payment ${paymentStatus}`;
}
