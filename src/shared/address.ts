import { DEFAULT_COUNTRY } from './phone.js';

type AddressIn = {
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  country?: string | null;
};

/**
 * India market: an address with any part filled in is in India (IN). The country is
 * never taken from the request; an empty address is left as it is.
 */
export function inIndia<T extends AddressIn | null | undefined>(a: T): T {
  if (!a) return a;
  const parts = [a.line1, a.line2, a.city, a.state, a.postal_code];
  return parts.some((p) => (p ?? '').trim() !== '') ? { ...a, country: DEFAULT_COUNTRY } : a;
}
