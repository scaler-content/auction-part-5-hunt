import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';

const app = buildApp();
afterAll(() => app.close());

describe('GET /api/health', () => {
  it('reports a healthy database', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ ok: true, db: 'ok' });
  });
});

describe('database-backed catalog', () => {
  it('provides ten distinct seeded identities', async () => {
    const response = await app.inject('/api/users');
    expect(response.statusCode).toBe(200);
    const users = response.json<{ id: number; displayName: string }[]>();
    expect(users).toHaveLength(10);
    expect(new Set(users.map((user) => user.id)).size).toBe(10);
    expect(users).toContainEqual({ id: expect.any(Number), displayName: 'North Loop Compute' });
  });

  it('returns catalog records with cents, seller names, and UTC scheduled ends', async () => {
    const response = await app.inject('/api/auctions');
    expect(response.statusCode).toBe(200);
    const auctions = response.json<{ slug: string; endsAt: string }[]>();
    expect(auctions.length).toBeGreaterThanOrEqual(6);
    expect(auctions.find((auction) => auction.slug === 'nvidia-h100-sxm-80gb')).toMatchObject({
      title: 'NVIDIA H100 SXM 80GB',
      openingPriceCents: 1_845_000,
      seller: 'North Loop Compute',
      specs: expect.arrayContaining([['Memory', '80GB HBM3']]),
    });
    const ends = auctions.map((auction) => {
      expect(auction.endsAt).toBe(new Date(auction.endsAt).toISOString());
      return auction.endsAt;
    });
    expect(ends).toEqual([...ends].sort());
  });
});
