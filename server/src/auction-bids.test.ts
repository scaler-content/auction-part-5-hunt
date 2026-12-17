import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { buildApp } from './app.js';

const scheduledEnd = Date.parse('2030-01-01T00:00:00.000Z');
let now: number;
const app = buildApp({ clock: { now: () => now } });
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://auction:auction@localhost:55432/auction_part_5' });
const fixtures: string[] = [];
let seller: { id: number; displayName: string };
let bidder: { id: number; displayName: string };
let otherBidder: { id: number; displayName: string };

beforeAll(async () => {
  const { rows } = await pool.query<{ id: number; displayName: string }>('SELECT id, display_name AS "displayName" FROM users ORDER BY id LIMIT 3');
  [seller, bidder, otherBidder] = rows;
});

beforeEach(() => { now = scheduledEnd - 60_000; });

async function auction() {
  const slug = randomUUID();
  await pool.query(`
    INSERT INTO auctions (slug, title, category, art, opening_price_cents, ends_at, seller_id, condition, description)
    VALUES ($1, 'Bid test fixture', 'GPUs', 'gpu', 10000, $2, $3, 'Used', 'Test fixture')
  `, [slug, new Date(scheduledEnd), seller.id]);
  fixtures.push(slug);
  const url = `/api/auctions/${slug}/bids`;
  return {
    slug,
    read: () => app.inject(url),
    bid: (amount: string, bidderId = bidder.id) => app.inject({ method: 'POST', url, payload: { amount, bidderId } }),
  };
}

afterAll(async () => {
  try {
    await pool.query('DELETE FROM bids WHERE auction_slug = ANY($1)', [fixtures]);
    await pool.query('DELETE FROM auctions WHERE slug = ANY($1)', [fixtures]);
  } finally {
    await Promise.all([pool.end(), app.close()]);
  }
});

it('enforces the $1 minimum on first and later bids and persists the updated leader', async () => {
  const fixture = await auction();
  expect((await fixture.read()).json()).toMatchObject({
    currentPriceCents: 10_000, minimumBidCents: 10_100, bidCount: 0, leadingBidder: null, recentBids: [],
  });
  for (const amount of ['100.00', '100.99']) {
    const rejected = await fixture.bid(amount);
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toMatchObject({ code: 'BID_TOO_LOW', error: 'Bid at least $101.00.', state: { minimumBidCents: 10_100 } });
  }
  const accepted = await fixture.bid('101.00');
  expect(accepted.statusCode, accepted.body).toBe(201);
  expect(accepted.json()).toMatchObject({ currentPriceCents: 10_100, minimumBidCents: 10_200, bidCount: 1, leadingBidder: bidder.displayName });

  expect((await fixture.bid('101.99', otherBidder.id)).statusCode).toBe(400);
  const next = await fixture.bid('102.25', otherBidder.id);
  expect(next.statusCode, next.body).toBe(201);
  expect((await fixture.read()).json()).toMatchObject({
    currentPriceCents: 10_225, minimumBidCents: 10_325, bidCount: 2, leadingBidder: otherBidder.displayName,
    recentBids: [
      { amountCents: 10_225, bidder: otherBidder.displayName, createdAt: expect.stringMatching(/Z$/) },
      { amountCents: 10_100, bidder: bidder.displayName, createdAt: expect.stringMatching(/Z$/) },
    ],
  });
});

it('rejects self-bids, nonexistent bidders, and amounts with more than two decimals', async () => {
  const fixture = await auction();
  const selfBid = await fixture.bid('101.00', seller.id);
  expect(selfBid.statusCode).toBe(400);
  expect(selfBid.json()).toEqual({ error: 'You cannot bid on your own auction.' });
  expect((await fixture.bid('101.00', 2_147_483_647)).statusCode).toBe(400);
  expect((await fixture.bid('101.001')).statusCode).toBe(400);
  expect((await fixture.read()).json()).toMatchObject({ bidCount: 0, recentBids: [] });
});

it('only returns the latest ten accepted bids in history', async () => {
  const fixture = await auction();
  for (let amount = 101; amount <= 112; amount++) {
    const accepted = await fixture.bid(String(amount));
    expect(accepted.statusCode, accepted.body).toBe(201);
  }
  const snapshot = (await fixture.read()).json<{ bidCount: number; recentBids: { amountCents: number }[] }>();
  expect(snapshot.bidCount).toBe(12);
  expect(snapshot.recentBids.map((bid) => bid.amountCents)).toEqual(Array.from({ length: 10 }, (_, index) => (112 - index) * 100));
});

it('accepts a bid just before the end and rejects bids exactly at or after the end', async () => {
  const fixture = await auction();
  now = scheduledEnd - 1;
  const accepted = await fixture.bid('101.00');
  expect(accepted.statusCode, accepted.body).toBe(201);
  expect(accepted.json()).toMatchObject({
    ended: false, serverNow: new Date(now).toISOString(), endsAt: new Date(scheduledEnd).toISOString(),
    recentBids: [{ amountCents: 10_100, createdAt: new Date(now).toISOString() }],
  });

  now = scheduledEnd;
  const atEnd = await fixture.bid('101.00');
  expect(atEnd.statusCode).toBe(400);
  expect(atEnd.json()).toMatchObject({ code: 'AUCTION_ENDED', error: 'Auction ended.', state: { ended: true, bidCount: 1 } });

  now = scheduledEnd + 1;
  const afterEnd = await fixture.bid('102.00', otherBidder.id);
  expect(afterEnd.statusCode).toBe(400);
  expect(afterEnd.json()).toMatchObject({ code: 'AUCTION_ENDED', state: { ended: true, currentPriceCents: 10_100, bidCount: 1 } });

  const read = await fixture.read();
  expect(read.headers['cache-control']).toBe('no-store');
  expect(read.json()).toEqual(afterEnd.json().state);
  const catalog = (await app.inject('/api/auctions')).json<{ slug: string }[]>();
  expect(catalog.some((item) => item.slug === fixture.slug)).toBe(true);
});

it('times out a contended settlement read and skips the lock once the auction has been ended for two seconds', async () => {
  const fixture = await auction();
  const blocker = await pool.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT slug FROM auctions WHERE slug = $1 FOR NO KEY UPDATE', [fixture.slug]);
    now = scheduledEnd + 1;
    const pending = fixture.read();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const read = await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Settlement read did not time out')), 1500);
      }),
    ]).finally(() => clearTimeout(timeout));
    expect(read.statusCode).toBe(503);

    now = scheduledEnd + 2000;
    const ended = await fixture.read();
    expect(ended.statusCode).toBe(200);
    expect(ended.json()).toMatchObject({ ended: true, bidCount: 0 });
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
});

it('returns not found when the auction does not exist', async () => {
  const url = `/api/auctions/${randomUUID()}/bids`;
  expect((await app.inject(url)).statusCode).toBe(404);
  expect((await app.inject({ method: 'POST', url, payload: { amount: '101.00', bidderId: bidder.id } })).statusCode).toBe(404);
});
