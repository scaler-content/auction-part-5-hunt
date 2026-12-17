import Fastify from 'fastify';
import pg from 'pg';
import { registerAuctionBids } from './auction-bids.js';
import { registerBidUpdates } from './bid-updates.js';
import { type Clock, systemClock } from './clock.js';
import { registerPublishAuction } from './publish-auction.js';

const connectionString = process.env.DATABASE_URL ?? 'postgres://auction:auction@localhost:55432/auction_part_5';

export function buildApp({ clock = systemClock, redisUrl }: { clock?: Clock; redisUrl?: string } = {}) {
  const app = Fastify({ logger: true, requestIdHeader: 'x-request-id' });
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 1000 });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  app.get('/api/health', async (request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { ok: true, db: 'ok', requestId: request.id };
    } catch (error) {
      request.log.error({ err: error }, 'database health check failed');
      return reply.code(503).send({ ok: false, db: 'down', requestId: request.id });
    }
  });

  app.get('/api/users', async () => {
    const { rows } = await pool.query('SELECT id, display_name AS "displayName" FROM users ORDER BY display_name');
    return rows;
  });

  app.get('/api/auctions', async () => {
    const { rows } = await pool.query(`
      SELECT auctions.slug, auctions.title, auctions.kicker, auctions.category, auctions.art,
        auctions.opening_price_cents AS "openingPriceCents", auctions.ends_at AS "endsAt",
        users.display_name AS seller, auctions.location, auctions.condition,
        auctions.description, auctions.specs
      FROM auctions JOIN users ON users.id = auctions.seller_id
      ORDER BY auctions.ends_at, auctions.slug
    `);
    return rows;
  });

  registerPublishAuction(app, pool, clock);
  const publishAcceptedBid = redisUrl ? registerBidUpdates(app, redisUrl) : undefined;
  registerAuctionBids(app, pool, clock, publishAcceptedBid);
  app.addHook('onClose', async () => pool.end());
  return app;
}
