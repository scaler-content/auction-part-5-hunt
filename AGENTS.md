# Auction House

- `server/` contains the Fastify API and PostgreSQL migrations.
- `web/` contains the React + Vite UI.
- PostgreSQL runs from `docker-compose.yml`. This app uses the `auction_part_5` database on
  host port 55432. The API runs on 3105 and the web app on 5105.
- Redis runs from the same Compose file on host port 56379. Use
  `npm run redis:up` when starting services separately.

Stable root commands: `npm run db:up`, `npm run db:down`, `npm run db:reset`,
`npm run migrate`, `npm run dev`, `npm start`, and `npm test`.

Run `npm run db:up`, `npm run migrate`, and `npm test`. Before claiming a change
done, verify its user-facing behavior and `/api/health` in a browser.
For bid concurrency changes, also run `npm run test:bidding-war` with `npm start` running.
For deadline changes, run `npm run test:auction-end` with `npm start` running.
For live bid changes, run `npm run test:live-bids` with `npm start` running.
