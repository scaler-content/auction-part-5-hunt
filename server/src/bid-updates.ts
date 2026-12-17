import { createAdapter } from '@socket.io/redis-adapter';
import { type FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { Server } from 'socket.io';
import { auctionParams, type AuctionBidEvents, type BidState } from '../../auction-bid-state.js';

export function registerBidUpdates(app: FastifyInstance, redisUrl: string) {
  const publisher = new Redis(redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  const subscriber = new Redis(redisUrl);
  publisher.on('error', (err) => app.log.warn({ err }, 'bid updates Redis publisher error'));
  subscriber.on('error', (err) => app.log.warn({ err }, 'bid updates Redis subscriber error'));

  const io = new Server<Record<never, never>, AuctionBidEvents>(app.server, {
    serveClient: false,
    transports: ['websocket'],
    adapter: createAdapter(publisher, subscriber, { key: 'auction-part-5' }),
  });

  io.on('connection', async (socket) => {
    const auction = auctionParams.safeParse(socket.handshake.auth);
    if (!auction.success) {
      socket.disconnect();
      return;
    }
    await socket.join(auctionRoom(auction.data.slug));
    socket.emit('auction:joined');
  });

  app.addHook('preClose', async () => io.engine.close());
  app.addHook('onClose', async () => {
    await io.of('/').adapter.close();
    publisher.disconnect();
    subscriber.disconnect();
  });

  return (slug: string, state: BidState) => {
    const room = io.to(auctionRoom(slug));
    const recipients = publisher.status === 'ready' ? room : room.local;
    recipients.emit('bid:accepted', state);
  };
}

function auctionRoom(slug: string) {
  return `auction:${slug}`;
}
