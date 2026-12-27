import { DEFAULT_COUNTRY } from './phone.js';
/**
 * India market: an address with any part filled in is in India (IN). The country is
 * never taken from the request; an empty address is left as it is.
 */
export function inIndia(a) {
    if (!a)
        return a;
    const parts = [a.line1, a.line2, a.city, a.state, a.postal_code];
    return parts.some((p) => (p ?? '').trim() !== '') ? { ...a, country: DEFAULT_COUNTRY } : a;
}
