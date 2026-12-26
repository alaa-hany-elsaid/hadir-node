import { createHmac, timingSafeEqual } from 'node:crypto';

/** sha256=hex(HMAC-SHA256(signing_secret, "{timestamp}.{METHOD}.{path?query}.{raw body}")) */
export function signRequest(secret: string, timestamp: string, method: string, pathWithQuery: string, body: string): string {
  return 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${method.toUpperCase()}.${pathWithQuery}.${body}`).digest('hex');
}

/** sha256=hex(HMAC-SHA256(webhook_secret, "{timestamp}.{raw body}")) */
export function signWebhook(secret: string, timestamp: string, body: string): string {
  return 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
