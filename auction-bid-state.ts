import { z } from 'zod';

export const auctionParams = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,128}$/) });

export const bidStateSchema = z.object({
  endsAt: z.iso.datetime(),
  serverNow: z.iso.datetime(),
  ended: z.boolean(),
  currentPriceCents: z.int().nonnegative(),
  minimumBidCents: z.int().nonnegative(),
  leadingBidder: z.string().nullable(),
  bidCount: z.int().nonnegative(),
  recentBids: z.array(z.object({
    id: z.int().positive(),
    amountCents: z.int().nonnegative(),
    bidder: z.string(),
    createdAt: z.iso.datetime(),
  })),
});

export type BidState = z.infer<typeof bidStateSchema>;
export type AuctionBidEvents = {
  'auction:joined': () => void;
  'bid:accepted': (state: BidState) => void;
};
