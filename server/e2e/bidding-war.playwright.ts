import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, test, type Page, type Route } from '@playwright/test';
import { Pool } from 'pg';
import { openChromeWindows } from './chrome-windows.js';

const origin = 'http://localhost:5105';
const waves = [
  { second: 2, bidders: [0, 1, 2] },
  { second: 5, bidders: [0] },
  { second: 8, bidders: [0, 1, 2] },
  { second: 11, bidders: [1] },
  { second: 14, bidders: [2] },
  { second: 17, bidders: [0, 1, 2] },
];

async function placeWave(pages: Page[], bidUrl: string, amount: string) {
  let arrived = 0;
  let release = () => {};
  const ready = new Promise<void>((resolve) => { release = resolve; });
  const syncPost = async (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    arrived += 1;
    if (arrived === pages.length) release();
    await ready;
    await route.continue();
  };

  const racingPages = pages.length > 1 ? pages : [];
  await Promise.all(pages.map((page) => page.getByLabel('Your bid (USD)').fill(amount)));
  await Promise.all(racingPages.map((page) => page.route(bidUrl, syncPost)));
  const responses = await Promise.all(pages.map(async (page) => {
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => candidate.url() === bidUrl && candidate.request().method() === 'POST', { timeout: 5_000 }),
      page.getByRole('button', { name: 'Place bid', exact: true }).click({ timeout: 3_000 }),
    ]);
    return response;
  })).finally(release);
  // Removing interception can resume paused requests. Wait for the responses first.
  await Promise.all(racingPages.map((page) => page.unroute(bidUrl, syncPost)));

  const accepted = responses.filter((response) => response.status() === 201).length;
  expect(accepted, `At least one $${amount} bid should be accepted`).toBeGreaterThan(0);
  for (const [index, response] of responses.entries()) {
    if (response.status() === 201) continue;
    expect(response.status()).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringMatching(/^Bid at least /) });
    const page = pages[index];
    const minimum = `$${(Number(amount) + 1).toFixed(2)}`;
    await expect(page.getByRole('alert')).toHaveText(`Bid at least ${minimum}.`);
    await expect(page.getByText('Minimum bid:', { exact: false })).toHaveText(`Minimum bid: ${minimum}`);
    await expect(page.getByLabel('Your bid (USD)')).toHaveValue(amount);
    await expect(page.getByRole('listitem').filter({ hasText: `$${amount}` })).toHaveCount(1);
  }
  console.log(`$${amount}: ${accepted} accepted out of ${pages.length} submitted`);
  return accepted;
}

test('the bidding war', async ({ request }) => {
  expect((await request.get(`${origin}/api/health`)).ok(), 'Start the app with npm start first').toBeTruthy();
  const { browser, pages } = await openChromeWindows();
  const database = new Pool({ connectionString: process.env.DATABASE_URL });
  const [seller, ...bidders] = pages;

  try {
    expect(await (await seller.goto(`${origin}/api/health`))?.json()).toMatchObject({ ok: true, db: 'ok' });
    const title = `The Bidding War ${randomUUID().slice(0, 8)}`;
    await Promise.all(pages.map(async (page, index) => {
      await page.goto(index === 0 ? `${origin}/sell` : origin);
      const user = page.getByRole('combobox', { name: 'Switch user' });
      await expect(user).toBeEnabled();
      await user.selectOption(String(index + 1));
      await expect(user).toHaveValue(String(index + 1));
    }));
    await seller.getByLabel('Title', { exact: true }).fill(title);
    await seller.getByLabel('Category', { exact: true }).selectOption('GPUs');
    await seller.getByLabel('Condition', { exact: true }).fill('Used · Fully tested');
    await seller.getByLabel('Description', { exact: true }).fill('Local bidding concurrency demonstration.');
    await seller.getByLabel('Opening price (USD)', { exact: true }).fill('100.00');
    // Set the short deadline before the publish response opens the seller's detail page.
    const publishUrl = `${origin}/api/auctions`;
    let endsAt = 0;
    await seller.route(publishUrl, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const response = await route.fetch();
      if (response.status() === 201) {
        const { slug } = await response.json() as { slug: string };
        const { rows: [auction] } = await database.query<{ endsAt: Date }>(`
          UPDATE auctions SET ends_at = statement_timestamp() + interval '20 seconds'
          WHERE slug = $1 RETURNING ends_at AS "endsAt"
        `, [slug]);
        endsAt = auction.endsAt.getTime();
      }
      await route.fulfill({ response });
    });
    const [published] = await Promise.all([
      seller.waitForResponse((response) => response.url() === publishUrl && response.request().method() === 'POST'),
      seller.getByRole('button', { name: 'Publish auction' }).click(),
    ]);
    expect(published.status()).toBe(201);
    await seller.unroute(publishUrl);
    await expect(seller).toHaveURL((url) => url.origin === origin && /^\/items\/[a-z0-9-]+$/.test(url.pathname));
    await expect(seller.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const itemUrl = seller.url();
    const slug = new URL(itemUrl).pathname.slice('/items/'.length);
    const bidUrl = `${origin}/api/auctions/${slug}/bids`;
    await Promise.all(bidders.map(async (page) => {
      await page.goto(itemUrl);
      await expect(page.getByRole('button', { name: 'Place bid' })).toBeEnabled();
    }));

    const startsAt = endsAt - 20_000;
    let accepted = 0;
    for (const [index, wave] of waves.entries()) {
      await sleep(Math.max(0, startsAt + wave.second * 1_000 - Date.now()));
      expect(Date.now(), 'Bid waves must start before the scheduled end').toBeLessThan(endsAt);
      accepted += await placeWave(wave.bidders.map((bidder) => bidders[bidder]), bidUrl, `${101 + index}.00`);
    }
    await sleep(Math.max(0, endsAt - Date.now()));

    const { rows } = await database.query<{ amountCents: number; count: number }>(`
      SELECT amount_cents AS "amountCents", count(*)::integer AS count
      FROM bids WHERE auction_slug = $1 GROUP BY amount_cents ORDER BY amount_cents
    `, [slug]);
    expect(rows.reduce((total, row) => total + row.count, 0)).toBe(accepted);
    expect(rows.filter((row) => row.count > 1), 'No two accepted bids on this auction may share an amount').toEqual([]);
  } finally {
    await Promise.all([database.end(), browser.close()]);
  }
});
