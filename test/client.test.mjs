import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Hadir, HadirError, signWebhook, verifyWebhook, constructEvent } from '../dist/index.js';

function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return new Response(next.body ?? '', { status: next.status, headers: next.headers ?? {} });
  };
  return { fn, calls };
}
const hmac = (s, m) => 'sha256=' + createHmac('sha256', s).update(m).digest('hex');

test('signs the exact bytes it sends, UTF-8 included', async () => {
  const f = fakeFetch([{ status: 201, body: '{"order":{"id":"A-1001","status":"confirmed"}}' }]);
  const hadir = new Hadir('hdr_test_key', 'test-secret', { fetch: f.fn });
  const answer = await hadir.commerce.putOrder('A-1001', { status: 'confirmed', customer: { name: 'سارة', phone: '+966555000111' } });
  const { url, init } = f.calls[0];
  const ts = init.headers['X-Hadir-Timestamp'];
  assert.equal(new URL(url).pathname, '/api/v1/hadir/commerce/orders/A-1001');
  assert.equal(init.headers['X-Hadir-Signature'], hmac('test-secret', `${ts}.PUT./api/v1/hadir/commerce/orders/A-1001.${init.body}`));
  assert.match(init.body, /سارة/);
  assert.match(init.headers['Idempotency-Key'], /^sdk-node-/);
  assert.equal(answer.order.status, 'confirmed');
});

test('query strings are signed; reads carry no idempotency key', async () => {
  const f = fakeFetch([{ status: 200, body: '{"events":[]}' }]);
  await new Hadir('k', 'test-secret', { fetch: f.fn }).commerce.commerceEvents({ limit: 10 });
  const { url, init } = f.calls[0];
  assert.equal(new URL(url).search, '?limit=10');
  assert.equal(init.headers['X-Hadir-Signature'], hmac('test-secret', `${init.headers['X-Hadir-Timestamp']}.GET./api/v1/hadir/commerce/events?limit=10.`));
  assert.equal(init.headers['Idempotency-Key'], undefined);
});

test('retries keep the same idempotency key and sign again', async () => {
  let clock = 1700000000;
  const f = fakeFetch([new TypeError('fetch failed'), { status: 503, body: '{}' }, { status: 429, headers: { 'Retry-After': '1' }, body: '{}' }, { status: 200, body: '{}' }]);
  await new Hadir('k', 's', { fetch: f.fn, sleep: async () => {}, clock: () => clock++ }).commerce.putOrder('A-1', { status: 'shipped' }, 'order-A-1-v2');
  assert.equal(f.calls.length, 4);
  assert.deepEqual([...new Set(f.calls.map((c) => c.init.headers['Idempotency-Key']))], ['order-A-1-v2']);
  assert.equal(new Set(f.calls.map((c) => c.init.headers['X-Hadir-Signature'])).size, 4);
});

test('refusals become HadirError without retrying 4xx', async () => {
  const f = fakeFetch([{ status: 422, body: '{"error":{"code":"outside_window","message":"x","message_en":"The reply window has closed.","details":{"conversation_id":1842}}}' }]);
  await assert.rejects(new Hadir('k', 's', { fetch: f.fn }).messaging.sendMessage({ conversation_id: 1842, text: 'مرحبا' }), (e) => {
    assert.ok(e instanceof HadirError);
    assert.equal(e.code, 'outside_window');
    assert.equal(e.status, 422);
    assert.deepEqual(e.details, { conversation_id: 1842 });
    return true;
  });
  assert.equal(f.calls.length, 1);
});

test('webhook verification', () => {
  const body = '{"event":"order.cod_confirmed","data":{"note":"تم"}}';
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = signWebhook('cb', ts, body);
  assert.equal(verifyWebhook(body, ts, sig, 'cb'), true);
  assert.equal(verifyWebhook(body + ' ', ts, sig, 'cb'), false);
  const old = String(Number(ts) - 600);
  assert.equal(verifyWebhook(body, old, signWebhook('cb', old, body), 'cb'), false);
  assert.equal(constructEvent(body, ts, sig, 'cb').event, 'order.cod_confirmed');
  assert.throws(() => constructEvent(body, ts, 'sha256=00', 'cb'), HadirError);
});

test('accounting: a payment is signed under /accounting and keeps the caller\'s idempotency key', async () => {
  const f = fakeFetch([{ status: 201, body: '{"payment":{"id":"PBNK1/2026/00004","number":"PBNK1/2026/00004","duplicate":false}}' }]);
  const hadir = new Hadir('hdr_test_key', 'test-secret', { fetch: f.fn });
  const answer = await hadir.accounting.recordAccountingPayment(7, 'INV/2026/00013', { amount_minor: 35000, currency: 'SAR', reference: 'FT1' }, 'bank-FT1');
  const { url, init } = f.calls[0];
  assert.equal(new URL(url).pathname, '/api/v1/hadir/accounting/connections/7/invoices/INV%2F2026%2F00013/payments');
  assert.equal(init.headers['Idempotency-Key'], 'bank-FT1');
  assert.equal(init.headers['X-Hadir-Signature'], hmac('test-secret', `${init.headers['X-Hadir-Timestamp']}.POST./api/v1/hadir/accounting/connections/7/invoices/INV%2F2026%2F00013/payments.${init.body}`));
  assert.equal(answer.payment.duplicate, false);
});

test('accounting: a customer search sends exactly the one filter given', async () => {
  const f = fakeFetch([{ status: 200, body: '{"customers":[]}' }]);
  await new Hadir('k', 's', { fetch: f.fn }).accounting.findAccountingCustomers(7, { phone: '+966500000009' });
  assert.equal(new URL(f.calls[0].url).search, '?phone=%2B966500000009');
});

// 0.2.0: an automation key («مفتاح الأتمتة») is bearer only — no secret, no signature headers.
test('an automation key sends the bearer alone, with or without options', async () => {
  for (const make of [(fn) => new Hadir('hdr_test_auto', { fetch: fn }), (fn) => new Hadir('hdr_test_auto', null, { fetch: fn }), (fn) => new Hadir('hdr_test_auto', undefined, { fetch: fn })]) {
    const f = fakeFetch([{ status: 201, body: JSON.stringify({ message: { id: 1 } }) }]);
    await make(f.fn).messaging.sendMessage({ conversation_id: 7, text: 'hi' });
    const h = f.calls[0].init.headers;
    assert.equal(h.Authorization, 'Bearer hdr_test_auto');
    assert.equal(h['X-Hadir-Signature'], undefined);
    assert.equal(h['X-Hadir-Timestamp'], undefined);
    assert.ok(h['Idempotency-Key']);
  }
});

test('a signed key still signs every call', async () => {
  const f = fakeFetch([{ status: 200, body: JSON.stringify({ ok: true }) }]);
  await new Hadir('hdr_test_key', 'test-secret', { fetch: f.fn }).messaging.messagingPing();
  assert.match(f.calls[0].init.headers['X-Hadir-Signature'], /^sha256=[0-9a-f]{64}$/);
});
