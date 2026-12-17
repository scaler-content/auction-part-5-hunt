CREATE TABLE users (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  display_name text NOT NULL UNIQUE
);

CREATE TABLE auctions (
  slug text PRIMARY KEY,
  title text NOT NULL,
  kicker text NOT NULL DEFAULT '',
  category text NOT NULL,
  art text NOT NULL CHECK (art IN ('gpu', 'cpu', 'memory', 'chassis', 'switch', 'cooling')),
  opening_price_cents integer NOT NULL CHECK (opening_price_cents >= 0),
  ends_at timestamptz NOT NULL,
  seller_id integer NOT NULL REFERENCES users (id),
  location text NOT NULL DEFAULT '',
  condition text NOT NULL,
  description text NOT NULL,
  specs jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(specs) = 'array')
);
