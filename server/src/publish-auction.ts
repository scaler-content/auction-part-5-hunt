import { randomUUID } from 'node:crypto';
import { type FastifyInstance } from 'fastify';
import { type Pool } from 'pg';
import { z } from 'zod';
import { auctionCategories, auctionDurations } from '../../auction-options.js';
import { type Clock } from './clock.js';
import { usdCents } from './money.js';

const artwork = {
  GPUs: 'gpu',
  CPUs: 'cpu',
  Memory: 'memory',
  Chassis: 'chassis',
  Networking: 'switch',
  Cooling: 'cooling',
} satisfies Record<(typeof auctionCategories)[number], string>;

const publishBody = z.strictObject({
  sellerId: z.int({ error: 'Choose a valid user before publishing.' }).min(1).max(2_147_483_647),
  title: z.string().trim().min(1, 'Enter a title.').max(120, 'Use at most 120 characters for the title.'),
  description: z.string().trim().min(1, 'Enter a description.').max(4000, 'Use at most 4,000 characters for the description.'),
  category: z.enum(auctionCategories, { error: 'Choose an equipment category.' }),
  condition: z.string().trim().min(1, 'Enter an item condition.').max(120, 'Use at most 120 characters for the condition.'),
  openingPrice: usdCents('an opening price'),
  durationHours: z.number().refine((hours) => auctionDurations.some((duration) => duration.hours === hours), 'Choose a supported duration.'),
});

export function registerPublishAuction(app: FastifyInstance, pool: Pool, clock: Clock) {
  app.post('/api/auctions', async (request, reply) => {
    const parsed = publishBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });

    const { sellerId, title, description, category, condition, openingPrice, durationHours } = parsed.data;
    const endsAt = new Date(clock.now() + durationHours * 3_600_000);
    const { rows: [auction] } = await pool.query<{ slug: string; endsAt: Date }>(`
      INSERT INTO auctions (slug, title, description, category, condition, art, opening_price_cents, ends_at, seller_id)
      SELECT $1, $2, $3, $4, $5, $6, $7, $8, users.id
      FROM users WHERE users.id = $9
      RETURNING slug, ends_at AS "endsAt"
    `, [randomUUID(), title, description, category, condition, artwork[category], openingPrice, endsAt, sellerId]);

    if (!auction) return reply.code(400).send({ error: 'That seller is unavailable. Switch users and try again.' });
    return reply.code(201).send(auction);
  });
}
