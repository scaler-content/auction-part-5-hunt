import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { Pool } from 'pg';
import { openChromeWindows } from './chrome-windows.js';

const origin = 'http://localhost:5105';

test('open auction pages confirm the end and quietly retry a failed status check', async ({ request }) => {
  expect((await request.get(`${origin}/api/health`)).ok(), 'Start the app with npm start first').toBeTruthy();
  const { browser, pages: [regular, retrying] } = await openChromeWindows(2);
  const database = new Pool({ connectionString: process.env.DATABASE_URL });
  let allowRetry: () => void = () => {};
  const retryGate = new Promise<void>((resolve) => { allowRetry = resolve; });

  try {
    expect(await (await regular.goto(`${origin}/api/health`))?.json()).toMatchObject({ ok: true, db: 'ok' });
    const [seller, bidder] = await (await request.get(`${origin}/api/users`)).json() as { id: number }[];
    const published = await request.post(`${origin}/api/auctions`, { data: {
      title: `Auction End ${randomUUID().slice(0, 8)}`, sellerId: seller.id, category: 'GPUs', condition: 'Used',
      description: 'Local deadline demonstration.', openingPrice: '100.00', durationHours: 1,
    } });
    expect(published.status()).toBe(201);
    const { slug } = await published.json() as { slug: string };
    const itemUrl = `${origin}/items/${slug}`;
    const bidUrl = `${origin}/api/auctions/${slug}/bids`;
    expect((await request.post(bidUrl, { data: { bidderId: bidder.id, amount: '101.00' } })).status()).toBe(201);

    let endedReads = 0;
    await retrying.route(bidUrl, async (route) => {
      const response = await route.fetch();
      if (response.ok() && (await response.json() as { ended: boolean }).ended) {
        endedReads += 1;
        if (endedReads === 1) {
          await route.fulfill({ status: 503 });
          return;
        }
        if (endedReads === 2) await retryGate;
      }
      await route.fulfill({ response });
    });

    await database.query("UPDATE auctions SET ends_at = statement_timestamp() + interval '5 seconds' WHERE slug = $1", [slug]);
    const pages = [regular, retrying];
    await Promise.all(pages.map(async (page) => {
      await page.goto(itemUrl);
      await expect(page.getByRole('button', { name: 'Place bid' })).toBeEnabled();
    }));
    const unexpectedNavigation: string[] = [];
    for (const page of pages) page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) unexpectedNavigation.push(frame.url());
    });

    await expect(regular.getByText('Auction ended', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => endedReads).toBe(2);
    await expect(retrying.getByRole('button', { name: 'Place bid' })).toBeDisabled();
    await expect(retrying.getByLabel('Your bid (USD)')).toBeDisabled();
    await expect(retrying.getByRole('alert')).toHaveCount(0);
    await expect(retrying.getByRole('button', { name: /retry/i })).toHaveCount(0);
    await expect(retrying.getByText('Auction ended', { exact: true })).toHaveCount(0);

    allowRetry();
    const late = await request.post(bidUrl, { data: { bidderId: bidder.id, amount: '102.00' } });
    expect(late.status()).toBe(400);
    expect(await late.json()).toMatchObject({ code: 'AUCTION_ENDED', state: { ended: true, bidCount: 1 } });
    for (const page of pages) {
      await expect(page.getByText('Auction ended', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Place bid' })).toHaveCount(0);
      await expect(page.getByRole('listitem').filter({ hasText: '$101.00' })).toHaveCount(1);
    }
    expect(unexpectedNavigation).toEqual([]);
  } finally {
    allowRetry();
    await Promise.all([database.end(), browser.close()]);
  }
});
