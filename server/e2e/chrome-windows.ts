import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';

export async function openChromeWindows(count: 1 | 2 | 4 = 4) {
  const executable = process.env.CHROME_PATH ?? (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : process.platform === 'win32'
      ? join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe')
      : '/usr/bin/google-chrome');
  const profile = await mkdtemp(join(tmpdir(), 'auction-bidding-war-chrome-'));
  const chrome = spawn(executable, [
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run',
    '--no-default-browser-check', '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows', 'about:blank',
  ], { detached: true, stdio: 'ignore' });
  let launchError: Error | undefined;
  chrome.on('error', (error) => { launchError = error; });
  chrome.unref();

  try {
    let port = '';
    await expect.poll(async () => {
      if (launchError) throw launchError;
      if (chrome.exitCode !== null || chrome.signalCode !== null) throw new Error('Google Chrome exited during launch.');
      const file = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
      [port] = file.split('\n');
      return port;
    }, { timeout: 10_000 }).toMatch(/^\d+$/);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { noDefaults: true });
    const context = browser.contexts()[0];
    const [firstPage] = context.pages();
    if (count === 1) return { browser, pages: [firstPage] };
    const browserSession = await browser.newBrowserCDPSession();
    const screen = await firstPage.evaluate(() => {
      const display = window.screen as Screen & { availLeft?: number; availTop?: number };
      return { left: display.availLeft ?? 0, top: display.availTop ?? 0, width: display.availWidth, height: display.availHeight };
    });
    const width = Math.floor(screen.width / 2);
    const height = Math.floor(screen.height / (count / 2));
    const pages = [firstPage];
    for (let index = 1; index < count; index += 1) {
      const [page] = await Promise.all([
        context.waitForEvent('page'),
        browserSession.send('Target.createTarget', { url: 'about:blank', newWindow: true }),
      ]);
      pages.push(page);
    }
    const windowIds = new Set<number>();
    for (const [index, page] of pages.entries()) {
      const session = await context.newCDPSession(page);
      const { windowId } = await session.send('Browser.getWindowForTarget');
      windowIds.add(windowId);
      const bounds = { left: screen.left + index % 2 * width, top: screen.top + Math.floor(index / 2) * height, width, height };
      await session.send('Browser.setWindowBounds', { windowId, bounds });
      await expect.poll(async () => (await session.send('Browser.getWindowBounds', { windowId })).bounds, {
        message: `Chrome window ${index + 1} must fit in its grid cell`,
      }).toMatchObject(bounds);
      await session.detach();
    }
    expect(windowIds.size, 'The demo requires separate Chrome windows').toBe(count);
    return { browser, pages };
  } catch (error) {
    chrome.kill();
    throw new Error(`Could not ${count === 1 ? 'open a headed Google Chrome window' : `open and tile ${count} headed Google Chrome windows`}. No headless fallback was used.`, { cause: error });
  }
}
