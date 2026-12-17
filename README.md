# Auction House

A live auction app. TypeScript, React with Vite, Fastify, PostgreSQL, Redis and Socket.IO.

## What you need

- Node.js, with npm
- Docker Desktop, running
- Google Chrome, for the browser tests

## Install

```sh
npm install
```

## Run

```sh
npm start
```

`npm start` starts PostgreSQL and Redis in Docker, creates the `auction_part_5` database,
applies the migrations and starts the API and the web app. Open <http://localhost:5105>.
The API is on port 3105.

PostgreSQL and Redis use the Compose project name `workshop`, so if the course's workshop
containers are already running, this app uses them.

## Test

In a second terminal, with `npm start` still running:

```sh
npm test
npm run test:bidding-war
```

`npm test` runs the server and web tests. `npm run test:bidding-war` opens four Chrome windows
that bid on one auction at the same time.
