import { randomBytes } from 'node:crypto';
import { HadirError } from './errors.js';
import { signRequest } from './signer.js';
import { Commerce } from './commerce.js';
import { Messaging } from './messaging.js';
import { Accounting } from './accounting.js';

export const VERSION = '0.1.1';
export const BASE_URL = 'https://app.hadir.chat';

export interface HadirOptions {
  baseUrl?: string;
  maxRetries?: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  clock?: () => number;
}

type Query = Record<string, string | number | boolean | undefined>;

/**
 * The Hadir API v1 client. Every call is signed; every write carries an
 * Idempotency-Key and is retried on network errors, 409, 429 and 5xx, signed
 * again each time with the SAME key, so a retry never runs twice.
 */
export class Hadir {
  readonly commerce: Commerce;
  readonly messaging: Messaging;
  /** Invoices, balances and payments from the connected accounting systems; writes work for Odoo and ERPNext only. */
  readonly accounting: Accounting;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly key: string, private readonly secret: string, private readonly options: HadirOptions = {}) {
    this.fetchImpl = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.commerce = new Commerce(this);
    this.messaging = new Messaging(this);
    this.accounting = new Accounting(this);
  }

  /** One signed call. `path` is relative to /api/v1/hadir, e.g. "/commerce/orders/A-1001". */
  async request<T = Record<string, unknown>>(method: string, path: string, body?: unknown, query: Query = {}, idempotencyKey?: string): Promise<T> {
    method = method.toUpperCase();
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString();
    const full = `/api/v1/hadir${path}${qs ? `?${qs}` : ''}`;
    const raw = body === undefined ? '' : JSON.stringify(body);
    const write = ['POST', 'PUT', 'PATCH'].includes(method);
    const key = idempotencyKey ?? (write ? `sdk-node-${randomBytes(12).toString('hex')}` : undefined);
    const attempts = Math.max(1, (this.options.maxRetries ?? 3) + 1);

    for (let attempt = 1; ; attempt++) {
      const ts = String(this.options.clock ? this.options.clock() : Math.floor(Date.now() / 1000));
      const headers: Record<string, string> = {
        Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json', Accept: 'application/json',
        'User-Agent': `hadir-node/${VERSION}`, 'X-Hadir-Timestamp': ts, 'X-Hadir-Signature': signRequest(this.secret, ts, method, full, raw),
      };
      if (key) headers['Idempotency-Key'] = key;

      let res: Response;
      try {
        res = await this.fetchImpl(`${(this.options.baseUrl ?? BASE_URL).replace(/\/$/, '')}${full}`, {
          method, headers, body: raw === '' ? undefined : raw, signal: AbortSignal.timeout(this.options.timeoutMs ?? 30_000),
        });
      } catch (error) {
        if (attempt >= attempts) throw new HadirError('network', 0, `Could not reach the Hadir API: ${String(error)}`);
        await this.sleep(this.backoff(attempt));
        continue;
      }

      if (res.status < 400) {
        const text = await res.text();
        return (text ? JSON.parse(text) : {}) as T;
      }
      const retryAfter = /^\d+$/.test(res.headers.get('Retry-After') ?? '') ? Number(res.headers.get('Retry-After')) : undefined;
      if (attempt < attempts && (res.status === 409 || res.status === 429 || res.status >= 500)) {
        await this.sleep(this.backoff(attempt, retryAfter));
        continue;
      }
      const json = (await res.json().catch(() => ({}))) as { error?: Record<string, unknown> };
      const e = json.error ?? {};
      throw new HadirError(String(e.code ?? `http_${res.status}`), res.status, String(e.message ?? e.message_en ?? `HTTP ${res.status}`),
        e.message_ar as string | undefined, e.message_en as string | undefined, e.details as Record<string, unknown> | undefined, retryAfter);
    }
  }

  private backoff(attempt: number, retryAfter?: number): number {
    return retryAfter !== undefined ? Math.min(retryAfter, 60) * 1000 : Math.min(2 ** (attempt - 1), 30) * 1000 + Math.floor(Math.random() * 250);
  }
}
