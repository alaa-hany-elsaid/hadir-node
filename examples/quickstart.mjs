// node examples/quickstart.mjs   (HADIR_KEY and HADIR_SECRET in the environment)
import { Hadir, HadirError } from '../dist/index.js';

const hadir = new Hadir(process.env.HADIR_KEY ?? '', process.env.HADIR_SECRET ?? '', { baseUrl: process.env.HADIR_BASE_URL });
try {
  console.log(await hadir.commerce.commercePing());
  console.log(await hadir.commerce.putOrder('A-1001', {
    number: 'A-1001', status: 'processing', currency: 'SAR', totals: { total: '120.00' },
    payment: { method: 'cod', status: 'unpaid' },
    customer: { id: 'c-9', name: 'سارة العتيبي', phone: '+966555000111' },
    items: [{ id: 'l1', name: 'عطر عود ملكي 100 مل', quantity: 1, price: '100.00' }],
  }, 'order-A-1001-v1'));
} catch (e) {
  if (e instanceof HadirError) { console.error(`${e.status} ${e.code}: ${e.message}`); process.exit(1); }
  throw e;
}
