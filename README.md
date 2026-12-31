# Hadir Chat Node.js SDK

Official Node.js SDK for the [Hadir Chat API v1](https://hadir.chat/en/developers), with TypeScript types for every
request and answer. It signs every request, retries writes safely with the same `Idempotency-Key`, and verifies the
callbacks and events Hadir sends you. No runtime dependencies (Node 18+ `fetch` and `crypto`).

- Docs: <https://hadir.chat/en/developers> (Arabic: <https://hadir.chat/ar/developers>)
- Contract: `spec/hadir-v1.openapi.yaml` (the frozen `api-v1` contract; methods and types are generated from it)

## Install

```bash
npm install hadirchat
```

## Use

```ts
import { Hadir } from 'hadirchat';

const hadir = new Hadir(process.env.HADIR_KEY!, process.env.HADIR_SECRET!);

await hadir.commerce.commercePing();

const { order, warnings } = await hadir.commerce.putOrder('A-1001', {
  status: 'processing',
  payment: { method: 'cod', status: 'unpaid' },
  customer: { name: 'سارة العتيبي', phone: '+966555000111' },
  items: [{ name: 'عطر عود ملكي 100 مل', quantity: 1, price: '100.00' }],
}, 'order-A-1001-v1');

await hadir.messaging.sendMessage({ conversation_id: 1842, text: 'أهلًا سارة، طلبك خرج للتوصيل اليوم.' });
```

## Automation key or signed key

```ts
// An automation key («مفتاح الأتمتة», Settings → API keys): bearer only, nothing is signed.
const auto = new Hadir(process.env.HADIR_KEY!);

// A messaging, commerce or accounting key with its signing secret: every call is signed.
const signed = new Hadir(process.env.HADIR_KEY!, process.env.HADIR_SECRET!);
```

## Fallback send and transfer messages

```ts
// When WhatsApp's 24-hour window is closed and there is no template, ask for another channel.
await hadir.messaging.sendMessage({ conversation_id: 1842, text: 'طلبك جاهز.', fallback: true });

// Bank-transfer messages read by Hadir (needs the transfer_messages permission on the key).
const { transfer_messages } = await hadir.messaging.listTransferMessages({ limit: 20 });
```

## Accounting

Read invoices, balances and payments from the accounting systems connected to Hadir (Odoo, ERPNext, Daftra, Qoyod, Zoho Books) with an **accounting** key, and record a payment on an invoice with a write key. **Writes work for Odoo and ERPNext only, for now.**

```ts
const { connections } = await hadir.accounting.listAccountingConnections();
const odoo = connections!.find((c) => c.system === 'odoo')!;
const { customers } = await hadir.accounting.findAccountingCustomers(odoo.id!, { phone: '+966555000111' });
const { balance } = await hadir.accounting.getAccountingBalance(odoo.id!, customers![0].id!);

// Always pass your own idempotency key for a payment, and reuse it on a retry:
// a 503 system_unavailable means it may have been written.
await hadir.accounting.recordAccountingPayment(odoo.id!, '881',
  { amount_minor: 35000, currency: 'SAR', reference: 'FT2612300001' }, 'bank-FT2612300001');
```

A payment may be any part of the open amount: more than it is refused as `payment_refused` with `details.reason` `amount_exceeds_due` and the open amount in `details.amount_due`. The answer also carries the invoice after the payment (`status`, `amount_due`). A retry with the same key returns the first answer unchanged. Events: `after` to page on from where you stopped, or `latest` for the newest N. Odoo, Zoho Books, Qoyod and Daftra ids are digits; an ERPNext id is the document name.

Docs: <https://hadir.chat/en/developers/accounting>

## Errors

Refusals throw `HadirError`. Branch on `error.code` (`validation_failed`, `outside_window`, `template_daily_cap`, …);
`details`, `messageAr`, `messageEn` and `retryAfter` carry the rest. Every code: <https://hadir.chat/en/developers/errors>.

## Retries

Writes always carry an `Idempotency-Key` (yours, or one per call). Network errors, `409`, `429` and `5xx` are retried up
to 3 times (`maxRetries`), with growing waits and `Retry-After`, signed again each time with the same key.

## Webhooks

```ts
import express from 'express';
import { constructEvent } from 'hadirchat';

app.post('/hadir/events', express.raw({ type: 'application/json' }), (req, res) => {
  const event = constructEvent(req.body, req.get('X-Hadir-Timestamp'), req.get('X-Hadir-Signature'), process.env.HADIR_WEBHOOK_SECRET!);
  // Drop repeats by req.get('X-Hadir-Delivery'), answer fast, work in the background.
  res.sendStatus(200);
});
```

## بالعربية

مكتبة رسمية لواجهة حاضر البرمجية (الإصدار الأول): التجارة (متجرك أو نظامك الخاص) والمراسلة (الأتمتة) والمحاسبة (الفواتير والأرصدة والدفعات؛ الكتابة حاليًا في Odoo وERPNext فقط). توقّع كل استدعاء،
وتعيد محاولة عمليات الكتابة بأمان بقيمة `Idempotency-Key` نفسها، وتتحقق من الإشعارات الراجعة والأحداث التي يرسلها حاضر.

- التوثيق بالعربية: <https://hadir.chat/ar/developers>
- كل رموز الأخطاء وطريقة حلها: <https://hadir.chat/ar/developers/errors>

## License

MIT
