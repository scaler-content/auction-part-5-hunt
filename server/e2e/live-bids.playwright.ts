import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openChromeWindows } from './chrome-windows.js';

const origin = 'http://localhost:5105';

test('an accepted bid updates both open auction windows and preserves the watcher’s draft', async ({ request }) => {
  expect((await request.get(`${origin}/api/health`)).ok(), 'Start the app with npm start first').toBeTruthy();
  const { browser, pages: [bidderWindow, watcherWindow] } = await openChromeWindows(2);

  try {
    expect(await (await bidderWindow.goto(`${origin}/api/health`))?.json()).toMatchObject({ ok: true, db: 'ok' });
    const [seller, bidder] = await (await request.get(`${origin}/api/users`)).json() as {
      id: number;
      displayName: string;
    }[];
    const published = await request.post(`${origin}/api/auctions`, { data: {
      title: `Live Bid ${randomUUID().slice(0, 8)}`,
      sellerId: seller.id,
      category: 'GPUs',
      condition: 'Used',
      description: 'Auction for the two-window live bidding check.',
      openingPrice: '100.00',
      durationHours: 1,
    } });
    expect(published.status()).toBe(201);
    const { slug } = await published.json() as { slug: string };
    const itemUrl = `${origin}/items/${slug}`;
    const bidUrl = `${origin}/api/auctions/${slug}/bids`;

    // Wait for both the ordinary detail read and the read after joining the room.
    let watcherReads = 0;
    watcherWindow.on('response', (response) => {
      if (response.url() === bidUrl && response.request().method() === 'GET' && response.ok()) watcherReads += 1;
    });
    await Promise.all([bidderWindow.goto(itemUrl), watcherWindow.goto(itemUrl)]);
    await bidderWindow.getByLabel('Switch user').selectOption(String(bidder.id));
    await watcherWindow.getByLabel('Switch user').selectOption(String(seller.id));
    await expect.poll(() => watcherReads).toBe(2);
    await expect(watcherWindow.locator('.current-price strong')).toHaveText('$100.00');

    const navigations: string[] = [];
    watcherWindow.on('framenavigated', (frame) => {
      if (frame === watcherWindow.mainFrame()) navigations.push(frame.url());
    });
    const watcherDraft = watcherWindow.getByLabel('Your bid (USD)');
    await watcherDraft.fill('105.00');
    await bidderWindow.getByLabel('Your bid (USD)').fill('110.00');
    await bidderWindow.getByRole('button', { name: 'Place bid' }).click();

    for (const page of [bidderWindow, watcherWindow]) {
      await expect(page.locator('.current-price strong')).toHaveText('$110.00');
      await expect(page.locator('.current-price small')).toHaveText('1 bid');
      await expect(page.locator('#minimum-bid strong')).toHaveText('$111.00');
      await expect(page.locator('.bidder strong')).toHaveText(bidder.displayName);
      const history = page.locator('.bid-history li');
      await expect(history).toHaveCount(1);
      await expect(history.first()).toContainText(bidder.displayName);
      await expect(history.first()).toContainText('$110.00');
    }
    await expect(bidderWindow.getByText('Bid placed.', { exact: true })).toBeVisible();
    await expect(watcherWindow.getByText('Bid placed.', { exact: true })).toHaveCount(0);
    await expect(watcherDraft).toHaveValue('105.00');
    expect(navigations).toEqual([]);
    expect(watcherReads).toBe(2);
  } finally {
    await browser.close();
  }
});
