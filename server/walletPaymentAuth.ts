const authorizations = new Map<number, number>();
const AUTHORIZATION_TTL_MS = 2 * 60 * 1000;

export function authorizeWalletPayment(userId: number) {
  authorizations.set(userId, Date.now() + AUTHORIZATION_TTL_MS);
}

export function consumeWalletPaymentFingerprintAuthorization(userId: number) {
  const expiresAt = authorizations.get(userId);
  authorizations.delete(userId);
  return Boolean(expiresAt && expiresAt > Date.now());
}
