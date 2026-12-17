import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, test } from '@playwright/test';
import { Pool } from 'pg';
import { openChromeWindows } from './chrome-windows.js';

const origin = 'http://localhost:5105';

test('the server rejects a late bid from a stale auction page', async ({ request }) => {
  expect((await request.get(`${origin}/api/health`)).ok(), 'Start the app with npm start first').toBeTruthy();
  const { pages: [page] } = await openChromeWindows(1);
  const database = new Pool({ connectionString: process.env.DATABASE_URL });

  try {
    expect(await (await page.goto(`${origin}/api/health`))?.json()).toMatchObject({ ok: true, db: 'ok' });
    const users = await request.get(`${origin}/api/users`);
    expect(users.ok()).toBeTruthy();
    const [seller, bidder] = await users.json() as { id: number }[];
    const published = await request.post(`${origin}/api/auctions`, { data: {
      title: `Late Bid ${randomUUID().slice(0, 8)}`, sellerId: seller.id, category: 'GPUs', condition: 'Used',
      description: 'Late bid rejection demonstration.', openingPrice: '100.00', durationHours: 1,
    } });
    expect(published.status()).toBe(201);
    const { slug } = await published.json() as { slug: string };
    const bidUrl = `${origin}/api/auctions/${slug}/bids`;
    const accepted = await request.post(bidUrl, { data: { bidderId: bidder.id, amount: '101.00' } });
    expect(accepted.status()).toBe(201);
    const { bidCount } = await accepted.json() as { bidCount: number };
    expect(bidCount).toBe(1);

    const freezeTime = Date.now();
    await page.clock.install({ time: freezeTime });
    await page.clock.pauseAt(freezeTime + 1_000);
    const { rows: [auction] } = await database.query<{ endsAt: Date }>(`
      UPDATE auctions SET ends_at = statement_timestamp() + interval '5 seconds'
      WHERE slug = $1 RETURNING ends_at AS "endsAt"
    `, [slug]);
    const endsAt = auction.endsAt.getTime();
    await page.goto(`${origin}/items/${slug}`);
    await page.getByRole('combobox', { name: 'Switch user' }).selectOption(String(bidder.id));
    const placeBid = page.getByRole('button', { name: 'Place bid', exact: true });
    await expect(placeBid).toBeEnabled();
    await page.getByLabel('Your bid (USD)').fill('102.00');
    expect(Date.now(), 'The stale page must be ready before the scheduled end').toBeLessThan(endsAt);

    await sleep(endsAt + 1_000 - Date.now());
    await expect(placeBid).toBeEnabled();
    const [late] = await Promise.all([
      page.waitForResponse((response) => response.url() === bidUrl && response.request().method() === 'POST'),
      placeBid.click(),
    ]);
    expect(late.request().postDataJSON()).toEqual({ bidderId: bidder.id, amount: '102.00' });
    expect(late.status()).toBe(400);
    expect(await late.json()).toMatchObject({ code: 'AUCTION_ENDED', error: 'Auction ended.', state: { ended: true, bidCount } });
    await expect(page.getByText('Auction ended', { exact: true })).toBeVisible();
    await expect(placeBid).toHaveCount(0);
    await expect(page.getByRole('listitem').filter({ hasText: '$101.00' })).toHaveCount(1);

    const persisted = await request.get(bidUrl);
    expect(persisted.ok()).toBeTruthy();
    expect(await persisted.json()).toMatchObject({ ended: true, bidCount });
  } finally {
    await database.end();
  }
});
