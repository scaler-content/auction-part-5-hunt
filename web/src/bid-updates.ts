import { io, type Socket } from 'socket.io-client';
import { bidStateSchema, type AuctionBidEvents, type BidState } from '../../auction-bid-state';
import { loadBidState } from './bid-status';

export function watchBidUpdates(slug: string, url: string, onState: (state: BidState) => void) {
  const controller = new AbortController();
  const socket: Socket<AuctionBidEvents> = io({
    auth: { slug },
    autoConnect: false,
    transports: ['websocket'],
  });

  socket.on('bid:accepted', (state) => {
    const parsed = bidStateSchema.safeParse(state);
    if (parsed.success) onState(parsed.data);
  });
  socket.once('auction:joined', async () => {
    try {
      const state = await loadBidState(url, controller.signal);
      if (!controller.signal.aborted) onState(state);
    } catch {
      // The detail page's normal status request handles initial loading.
    }
  });
  socket.connect();

  return () => {
    controller.abort();
    socket.disconnect();
  };
}
