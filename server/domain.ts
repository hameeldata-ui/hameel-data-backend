import { nanoid } from "nanoid";

const NIGERIAN_MOBILE_PATTERN = /^0(?:7[01]|8[01]|9[01])\d{8}$/;

export function normalizeNigerianPhone(value: string): string | null {
  const compact = value.trim().replace(/[\s()-]/g, "");
  const normalized = compact.startsWith("+234")
    ? `0${compact.slice(4)}`
    : compact.startsWith("234")
      ? `0${compact.slice(3)}`
      : compact;

  return NIGERIAN_MOBILE_PATTERN.test(normalized) ? normalized : null;
}

export function createReference(prefix: string): string {
  return `${prefix}-${nanoid(16).toUpperCase()}`;
}

export function toNaira(kobo: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 2,
  }).format(kobo / 100);
}

export function isConfigured(value: string | undefined): value is string {
  return Boolean(value && value.trim());
}
