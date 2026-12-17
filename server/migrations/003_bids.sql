CREATE TABLE bids (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  auction_slug text NOT NULL REFERENCES auctions (slug),
  bidder_id integer NOT NULL REFERENCES users (id),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE INDEX bids_auction_recent_idx ON bids (auction_slug, created_at DESC, id DESC);
CREATE INDEX bids_auction_leading_idx ON bids (auction_slug, amount_cents DESC, id DESC);
