import pg from 'pg';
import { afterAll, expect, it } from 'vitest';
import { buildApp } from './app.js';

const now = Date.parse('2030-01-01T00:00:00.000Z');
const app = buildApp({ clock: { now: () => now } });
const cleanupPool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://auction:auction@localhost:55432/auction_part_5' });
const createdSlugs: string[] = [];
const payload = {
  sellerId: 1,
  title: '  Test listing: GPU riser  ',
  description: '  A spare PCIe GPU riser.  ',
  category: 'GPUs',
  condition: 'Used',
  openingPrice: '125.07',
  durationHours: 72,
};

afterAll(async () => {
  try {
    if (createdSlugs.length) await cleanupPool.query('DELETE FROM auctions WHERE slug = ANY($1)', [createdSlugs]);
  } finally {
    await Promise.all([app.close(), cleanupPool.end()]);
  }
});

it('publishes as the selected seller and makes the auction immediately available in the catalog', async () => {
  const users = (await app.inject('/api/users')).json<{ id: number; displayName: string }[]>();
  const seller = users.find((user) => user.displayName === 'Heap & Sons')!;
  const posted = await app.inject({ method: 'POST', url: '/api/auctions', payload: { ...payload, sellerId: seller.id } });
  const { slug, endsAt } = posted.json<{ slug: string; endsAt: string }>();
  if (slug) createdSlugs.push(slug);
  expect(posted.statusCode, posted.body).toBe(201);
  expect(endsAt).toBe(new Date(now + payload.durationHours * 3_600_000).toISOString());

  const catalog = (await app.inject('/api/auctions')).json<{ slug: string }[]>();
  expect(catalog.find((auction) => auction.slug === slug)).toMatchObject({
    title: 'Test listing: GPU riser', description: 'A spare PCIe GPU riser.',
    category: 'GPUs', art: 'gpu', condition: 'Used', openingPriceCents: 12_507,
    seller: 'Heap & Sons', endsAt,
  });
});

it.each([
  { title: '   ' }, { condition: '' }, { description: '' }, { category: 'Other' },
  { openingPrice: '125.071' }, { openingPrice: '-1.00' }, { openingPrice: '21474836.48' },
  { durationHours: 2 }, { sellerId: undefined }, { sellerId: 2_147_483_647 },
])('rejects invalid publish fields: %j', async (invalid) => {
  const response = await app.inject({ method: 'POST', url: '/api/auctions', payload: { ...payload, ...invalid } });
  const { slug, error } = response.json<{ slug?: string; error?: string }>();
  if (slug) createdSlugs.push(slug);
  expect(response.statusCode).toBe(400);
  expect(error).toEqual(expect.any(String));
});
