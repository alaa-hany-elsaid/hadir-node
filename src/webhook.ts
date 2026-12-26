import { HadirError } from './errors.js';
import { safeEqual, signWebhook } from './signer.js';

export const WEBHOOK_TOLERANCE_SECONDS = 300;

/** Verify a callback or event from Hadir. Use the raw body exactly as received. */
export function verifyWebhook(rawBody: string | Buffer, timestamp: string | undefined | null, signature: string | undefined | null,
  secret: string, tolerance = WEBHOOK_TOLERANCE_SECONDS, now = Math.floor(Date.now() / 1000)): boolean {
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now - Number(timestamp)) > tolerance) return false;
  const body = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  return safeEqual(signWebhook(secret, timestamp, body), signature);
}

/** Verify, then parse. Drop repeats by the `X-Hadir-Delivery` header. */
export function constructEvent<T = Record<string, unknown>>(rawBody: string | Buffer, timestamp: string | undefined | null,
  signature: string | undefined | null, secret: string, tolerance = WEBHOOK_TOLERANCE_SECONDS): T {
  if (!verifyWebhook(rawBody, timestamp, signature, secret, tolerance)) {
    throw new HadirError('signature_invalid', 401, 'The webhook signature does not match.');
  }
  try {
    return JSON.parse(typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8')) as T;
  } catch {
    throw new HadirError('invalid_json', 400, 'The webhook body is not valid JSON.');
  }
}
