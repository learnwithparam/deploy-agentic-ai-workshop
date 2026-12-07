# Step 1: a page and a small Worker at the edge

The app is a morning news page. You swipe through cards about new AI research.

The page itself is plain files and needs no server. Only the daily model call needs code. So a small Cloudflare Worker serves the files and makes that call.

## Problem

The page is only files. It still needs a model to write the cards. The quick idea is to call the model from the page.

For example, `VITE_ANTHROPIC_API_KEY` looks private. A build tool copies every value the page uses into its script. Anyone can open the script and read your key.

## What you build

One Cloudflare Worker with three jobs:

- serve the built page.
- keep each day's cards in a small key-value store (KV).
- write new cards when someone with a token asks.

The model key stays inside the Worker as a secret.

## How it works

<!-- canvas -->
![Keep the model key behind a Worker.](../images/canvas/keep-the-model-key-behind-a-worker.svg)

> **Shows:** Cloudflare running the Worker and its store. The Worker guards the model key.
<!-- /canvas -->

```mermaid
sequenceDiagram
    participant Reader
    participant Worker
    participant KV
    participant Feed as Paper feed
    participant Model
    Reader->>Worker: POST /api/publish with no token
    Worker-->>Reader: 401, refused
    Reader->>Worker: POST /api/publish with the token
    Worker->>Feed: read today's papers
    Worker->>Model: write one card for each paper
    Worker->>KV: store the cards
    Reader->>Worker: GET /data/today.json
    Worker->>KV: read
    Worker-->>Reader: the cards
```

Read these three files in `targets/01-edge`:

- `worker.ts` serves the page and guards the publish route.
- `edition.ts` asks the model for cards. The code adds the link to each paper, so the model cannot invent one.
- `wrangler.jsonc` names the page files, the KV store and the secret keys.

## Build it

First the broken way:

```bash
NAIVE=1 bun run up edge
NAIVE=1 bun run verify edge
```

The check fails because it finds a model key inside the page script. This build uses a made-up key, so nothing real leaks. Open the page, view its script and search for `sk-ant-`.

Take it down, then deploy the fixed way:

```bash
bun run down edge
bun run up edge
```

`up` prints an address on your laptop. `wrangler dev` runs [Miniflare](https://developers.cloudflare.com/workers/testing/miniflare/) there. Miniflare runs the same engine that Cloudflare runs, with a local store.

## Prove it

```bash
bun run verify edge
```

It checks that the page script holds no key and that a stranger cannot publish. Then it publishes real cards and reads them back with the page's own rules.

![The news page showing today's first card](../shots/edge-news.png)

> **Shows:** the news page showing today's first card.

The whole run, from the broken way to a clean laptop:

![The edge run recorded in a terminal](../casts/edge.gif)

> **Shows:** the edge run recorded in a terminal.

## Stuck points

- `ANTHROPIC_API_KEY` is missing: run `bun run keys`, then add it to your settings file.
- "Another step is still up": run `bun run down` for that step first.
- The page says there is no news: nothing is published yet. `verify` publishes for you.

## Watch for

- A secret is safe only on the server. Any value starting with `VITE_` ends up in the page.
- A public route that calls a model needs a token, or strangers spend your money.
- The store on Cloudflare can take up to a minute to show a new value everywhere.

## Results

```bash
bun run measure edge
```

The numbers go into [the results table](../results.md). Start time and memory belong to the local dev server. Cloudflare does not charge you for idle memory.

You can also deploy for real. First add your Cloudflare values to `.env`. They are `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. We wrote this path and never ran it on Cloudflare.

```bash
DEPLOY_TO=cloud bun run up edge
DEPLOY_TO=cloud bun run verify edge
DEPLOY_TO=cloud bun run down edge
```

Finish with `bun run down edge` on your laptop.

## Next

This Worker keeps no database of your own and no long jobs. The next step is an app that needs both a web server and Postgres.
