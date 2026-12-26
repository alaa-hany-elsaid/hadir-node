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

مكتبة رسمية لواجهة حاضر البرمجية (الإصدار الأول): التجارة (متجرك أو نظامك الخاص) والمراسلة (الأتمتة). توقّع كل استدعاء،
وتعيد محاولة عمليات الكتابة بأمان بقيمة `Idempotency-Key` نفسها، وتتحقق من الإشعارات الراجعة والأحداث التي يرسلها حاضر.

- التوثيق بالعربية: <https://hadir.chat/ar/developers>
- كل رموز الأخطاء وطريقة حلها: <https://hadir.chat/ar/developers/errors>

## License

MIT
