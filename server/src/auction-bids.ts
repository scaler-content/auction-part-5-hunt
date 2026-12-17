import { type FastifyInstance } from 'fastify';
import { type Pool, type PoolClient } from 'pg';
import { z } from 'zod';
import { auctionParams, type BidState as PublicBidState } from '../../auction-bid-state.js';
import { type Clock } from './clock.js';
import { usdCents } from './money.js';

const bidIncrementCents = 100;
const endSettlementWindowMs = 2_000;
const bidBody = z.strictObject({
  bidderId: z.int({ error: 'Choose a valid user before bidding.' }).min(1).max(2_147_483_647),
  amount: usdCents('a bid amount'),
});
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

type Bid = { id: number; amountCents: number; bidder: string; createdAt: string };
type BidState = {
  sellerId: number;
  endsAt: Date;
  currentPriceCents: number;
  leadingBidder: string | null;
  bidCount: number;
  recentBids: Bid[];
};

async function readBidState(database: Pool | PoolClient, slug: string) {
  const { rows: [state] } = await database.query<BidState>(`
    SELECT auctions.seller_id AS "sellerId", auctions.ends_at AS "endsAt",
      COALESCE(leader.amount_cents, auctions.opening_price_cents) AS "currentPriceCents",
      leader.bidder AS "leadingBidder",
      (SELECT count(*)::integer FROM bids WHERE auction_slug = auctions.slug) AS "bidCount",
      COALESCE(history.recent, '[]'::jsonb) AS "recentBids"
    FROM auctions
    LEFT JOIN LATERAL (
      SELECT bids.amount_cents, users.display_name AS bidder
      FROM bids JOIN users ON users.id = bids.bidder_id
      WHERE bids.auction_slug = auctions.slug
      ORDER BY bids.amount_cents DESC, bids.id DESC LIMIT 1
    ) AS leader ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'amountCents', amount_cents, 'bidder', bidder,
        'createdAt', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      ) ORDER BY created_at DESC, id DESC) AS recent
      FROM (
        SELECT bids.id, bids.amount_cents, bids.created_at, users.display_name AS bidder
        FROM bids JOIN users ON users.id = bids.bidder_id
        WHERE bids.auction_slug = auctions.slug
        ORDER BY bids.created_at DESC, bids.id DESC LIMIT 10
      ) AS recent_bids
    ) AS history ON true
    WHERE auctions.slug = $1
  `, [slug]);
  if (!state) return null;
  return { ...state, minimumBidCents: state.currentPriceCents + bidIncrementCents };
}

function bidView(state: NonNullable<Awaited<ReturnType<typeof readBidState>>>, now: number) {
  return {
    ...state,
    endsAt: state.endsAt.toISOString(),
    serverNow: new Date(now).toISOString(),
    ended: now >= state.endsAt.getTime(),
  };
}

async function waitForInFlightBids(pool: Pool, slug: string) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '500ms'");
    await client.query('SELECT slug FROM auctions WHERE slug = $1 FOR SHARE', [slug]);
  } finally {
    let reusable = false;
    try {
      await client.query('ROLLBACK');
      reusable = true;
    } finally {
      client.release(!reusable);
    }
  }
}

export function registerAuctionBids(
  app: FastifyInstance,
  pool: Pool,
  clock: Clock,
  publishAcceptedBid?: (slug: string, state: PublicBidState) => void,
) {
  app.get('/api/auctions/:slug/bids', async (request, reply) => {
    const params = auctionParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: 'Auction not found.' });
    const { slug } = params.data;
    const state = await readBidState(pool, slug);
    if (!state) return reply.code(404).send({ error: 'Auction not found.' });
    reply.header('Cache-Control', 'no-store');
    const now = clock.now();
    const view = bidView(state, now);
    if (!view.ended || now - state.endsAt.getTime() >= endSettlementWindowMs) return view;

    try {
      await waitForInFlightBids(pool, slug);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === '55P03')) throw error;
      return reply.code(503).send({ error: 'Auction status temporarily unavailable.' });
    }
    const settledState = await readBidState(pool, slug);
    if (!settledState) return reply.code(404).send({ error: 'Auction not found.' });
    return bidView(settledState, clock.now());
  });

  app.post('/api/auctions/:slug/bids', async (request, reply) => {
    const params = auctionParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: 'Auction not found.' });
    const parsed = bidBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });

    const { slug } = params.data;
    const { bidderId, amount } = parsed.data;
    const client = await pool.connect();
    let accepted: ReturnType<typeof bidView> | undefined;
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      const locked = await client.query('SELECT slug FROM auctions WHERE slug = $1 FOR KEY SHARE', [slug]);
      if (!locked.rowCount) {
        reply.code(404);
        return { error: 'Auction not found.' };
      }

      const now = clock.now();
      const snapshot = await readBidState(client, slug);
      if (!snapshot) throw new Error('Could not read the locked auction.');
      const state = bidView(snapshot, now);
      if (state.ended) {
        reply.code(400);
        return { code: 'AUCTION_ENDED', error: 'Auction ended.', state };
      }
      if (bidderId === state.sellerId) {
        reply.code(400);
        return { error: 'You cannot bid on your own auction.' };
      }
      if (amount < state.minimumBidCents) {
        reply.code(400);
        return { code: 'BID_TOO_LOW', error: `Bid at least ${dollars.format(state.minimumBidCents / 100)}.`, state };
      }

      const inserted = await client.query(`
        INSERT INTO bids (auction_slug, bidder_id, amount_cents, created_at)
        SELECT $1, id, $2, $4 FROM users WHERE id = $3
      `, [slug, amount, bidderId, new Date(now)]);
      if (!inserted.rowCount) {
        reply.code(400);
        return { error: 'That bidder is unavailable. Switch users and try again.' };
      }
      const updatedState = await readBidState(client, slug);
      if (!updatedState) throw new Error('Could not read the updated auction.');
      await client.query('COMMIT');
      accepted = bidView(updatedState, now);
    } finally {
      const reusable = accepted !== undefined || await client.query('ROLLBACK').then(() => true, (error: unknown) => {
        request.log.error({ err: error }, 'bid transaction rollback failed');
        return false;
      });
      client.release(!reusable);
    }

    try {
      publishAcceptedBid?.(slug, accepted);
    } catch (err) {
      request.log.error({ err, slug }, 'could not broadcast accepted bid');
    }
    return reply.code(201).send(accepted);
  });
}
