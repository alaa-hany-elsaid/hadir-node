import { randomBytes } from 'node:crypto';
import { HadirError } from './errors.js';
import { signRequest } from './signer.js';
import { Commerce } from './commerce.js';
import { Messaging } from './messaging.js';
import { Accounting } from './accounting.js';

export const VERSION = '0.2.0';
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
 * The Hadir API v1 client. With a signing secret every call is signed; with an
 * automation key («مفتاح الأتمتة», bearer only) pass no secret and nothing is
 * signed. Every write carries an Idempotency-Key and is retried on network
 * errors, 409, 429 and 5xx with the SAME key, so a retry never runs twice.
 *
 *   new Hadir('hdr_live_…', 'hsk_…')        // a signed key
 *   new Hadir('hdr_live_…')                 // an automation key
 *   new Hadir('hdr_live_…', { baseUrl })    // an automation key with options
 */
export class Hadir {
  readonly commerce: Commerce;
  readonly messaging: Messaging;
  /** Invoices, balances and payments from the connected accounting systems; writes work for Odoo and ERPNext only. */
  readonly accounting: Accounting;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  private readonly secret: string | undefined;
  private readonly options: HadirOptions;

  constructor(private readonly key: string, secretOrOptions?: string | null | HadirOptions, options: HadirOptions = {}) {
    if (typeof secretOrOptions === 'object' && secretOrOptions !== null) {
      options = secretOrOptions;
      secretOrOptions = undefined;
    }
    this.secret = secretOrOptions ? secretOrOptions : undefined;
    this.options = options;
    this.fetchImpl = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.commerce = new Commerce(this);
    this.messaging = new Messaging(this);
    this.accounting = new Accounting(this);
  }

  /** One call (signed when the client has a secret). `path` is relative to /api/v1/hadir, e.g. "/commerce/orders/A-1001". */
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
        Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': `hadir-node/${VERSION}`,
      };
      // An automation key is bearer only; every other key signs each attempt.
      if (this.secret) {
        headers['X-Hadir-Timestamp'] = ts;
        headers['X-Hadir-Signature'] = signRequest(this.secret, ts, method, full, raw);
      }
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
