import { afterEach, expect, it, vi } from 'vitest';
import { formatCurrency, formatScheduledEnd } from './catalog';

afterEach(() => vi.useRealTimers());

it('displays opening prices without dropping cents', () => {
  expect(formatCurrency(123_456)).toBe('$1,234.56');
});

it('distinguishes a future scheduled end from one that has passed', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-07T10:00:00.000Z'));
  expect(formatScheduledEnd('2026-12-07T10:15:00.000Z')).toBe('15m left');
  expect(formatScheduledEnd('2026-12-07T10:00:00.000Z')).toBe('Scheduled end passed');
});
