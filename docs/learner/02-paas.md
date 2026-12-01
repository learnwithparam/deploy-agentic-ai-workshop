# Step 2: one file that describes the whole platform

The app is a site assistant. It lists courses and answers questions about them from a database.

## Problem

The app needs a web server and Postgres. On a managed platform you can click both together by hand. Nobody can repeat your clicks.

The app also needs its database prepared before the first visitor. For example, a new database has no tables and no vector search. The server still starts, so the deploy looks fine. Every page then fails.

The app has a second surprise. It was only ever run on `localhost`. Its sign-in refuses any other hostname, so every page fails on a real address.

## What you build

One `render.yaml` file that names:

- the web service and how to build it.
- the database.
- every setting the app reads.
- a release command that prepares the database before traffic arrives.
- a health check page.

Render calls this a Blueprint. On your laptop a small script turns the same file into a compose file.

## How it works

```mermaid
sequenceDiagram
    participant You
    participant Platform
    participant Release as Release command
    participant DB as Postgres
    participant Web
    You->>Platform: render.yaml
    Platform->>DB: create the database
    Platform->>Platform: build the image
    Platform->>Release: run it once, before any traffic
    Release->>DB: switch on pgvector, make tables, read the site
    Release-->>Platform: done
    Platform->>Web: start
    Platform->>Web: health check
    Web-->>Platform: 200, now send visitors
```

Read these files in `targets/02-paas`:

- `render.yaml` is the one source of truth.
- `Dockerfile` builds the app at a pinned version.
- `image/release.sh` is the release command.
- `image/public-url.ts` lets the sign-in use the real address.
- `blueprint.ts` turns `render.yaml` into a compose file.

## Build it

First the broken way. The web service starts with no release command.

```bash
NAIVE=1 bun run up paas
NAIVE=1 bun run verify paas
```

The deploy itself succeeds. The check then gets status 500 from the courses page. The database is empty, so the app cannot read its own tables.

Take it down, then deploy the fixed way:

```bash
bun run down paas
bun run up paas
```

The first build takes a few minutes. The release command reads the public course pages into the database. This costs a very small amount at your embedding provider.

## Prove it

```bash
bun run verify paas
```

It checks four things:

- the page lists courses from the database.
- the page also loads under a public hostname.
- the assistant takes a question.
- a real model answers it.

![The courses page served from your laptop](../shots/paas-courses.png)

[The whole run, recorded in a terminal](../casts/paas.cast). Play it with `asciinema play docs/casts/paas.cast`.

## Stuck points

- `OPENROUTER_API_KEY` is missing: this app uses it to search by meaning. Run `bun run keys`.
- Port 3102 is busy: stop whatever uses it. The sign-in only knows that port on your laptop.
- The build stops on a type check: the pinned app version changed. Compare `apps.lock.json`.

## Watch for

- A release command must be safe to run twice. It runs on every deploy.
- Render runs a release command only on paid plans.
- A health check page should touch what can break. This one reads the database.
- A setting marked `sync: false` is typed once in the dashboard. It never goes into git.
- The assistant has a daily spending limit in `render.yaml`. Keep one on any public page that calls a model.

## Results

```bash
bun run measure paas
```

The numbers go into [the results table](../results.md). They are from your laptop, not from Render.

You can also deploy for real. This costs money until you delete it.

```bash
DEPLOY_TO=cloud bun run up paas
```

The command prints the Blueprint link and the steps. When the site is live, check it with its address:

```bash
RENDER_URL=https://your-service.onrender.com DEPLOY_TO=cloud bun run verify paas
DEPLOY_TO=cloud bun run down paas
```

Finish with `bun run down paas` on your laptop.

## Next

The platform made the choices for you. In the next step you own one server and make those choices yourself.
