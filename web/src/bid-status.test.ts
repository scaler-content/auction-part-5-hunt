import { afterEach, expect, it, vi } from 'vitest';
import { type BidState, watchBidStatus } from './bid-status';
import { formatScheduledEnd } from './catalog';

const url = '/api/auctions/fixture/bids';
const open: BidState = {
  endsAt: '2030-01-01T00:00:02.000Z', serverNow: '2030-01-01T00:00:00.000Z', ended: false,
  currentPriceCents: 10_000, minimumBidCents: 10_100, leadingBidder: null, bidCount: 0, recentBids: [],
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('schedules from server time, disables during a failed check, and retries only status', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  vi.setSystemTime(new Date('2040-01-01T00:00:00.000Z'));
  const ended = { ...open, ended: true, serverNow: open.endsAt };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(open))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json(ended));
  vi.stubGlobal('fetch', fetch);
  const callbacks = { onState: vi.fn(), onCountdown: vi.fn(), onCheckingEnd: vi.fn(), onLoadError: vi.fn() };
  const stop = watchBidStatus(url, callbacks);

  await vi.advanceTimersByTimeAsync(1999);
  expect(callbacks.onState.mock.calls).toEqual([[open]]);
  expect(callbacks.onCheckingEnd).toHaveBeenLastCalledWith(false);
  expect(fetch).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1000);
  expect(callbacks.onCheckingEnd).toHaveBeenLastCalledWith(true);
  expect(callbacks.onState.mock.calls).toEqual([[open]]);
  expect(callbacks.onLoadError).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(2);

  await vi.advanceTimersByTimeAsync(1001);
  expect(callbacks.onState.mock.calls).toEqual([[open], [ended]]);
  expect(fetch.mock.calls.map(([path, options]) => [path, options.method ?? 'GET'])).toEqual([
    [url, 'GET'], [url, 'GET'], [url, 'GET'],
  ]);
  stop();
});

it('updates the minutes left from server time without fetching again', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  vi.setSystemTime(new Date('2040-01-01T00:00:00.000Z'));
  const endsAt = '2030-01-01T00:03:00.000Z';
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ...open, endsAt }));
  vi.stubGlobal('fetch', fetch);
  const labels: string[] = [];
  const stop = watchBidStatus(url, {
    onState: vi.fn(), onCheckingEnd: vi.fn(), onLoadError: vi.fn(),
    onCountdown: (now) => labels.push(formatScheduledEnd(endsAt, now)),
  });

  await vi.advanceTimersByTimeAsync(0);
  expect(labels).toEqual(['3m left']);
  await vi.advanceTimersByTimeAsync(70_000);
  expect(labels).toEqual(['3m left', '2m left']);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(labels).toEqual(['3m left', '2m left', '1m left']);
  expect(fetch).toHaveBeenCalledTimes(1);
  stop();
});
