import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './server/e2e',
  testMatch: ['bidding-war.playwright.ts', 'auction-end.playwright.ts', 'late-bid.playwright.ts', 'live-bids.playwright.ts'],
  timeout: 60_000,
  outputDir: join(tmpdir(), 'auction-part-5-playwright'),
  use: { channel: 'chrome', headless: false },
});
