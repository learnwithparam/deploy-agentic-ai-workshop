# Step 2: your own platform, one file

The app is a site assistant. It lists courses and answers questions about them from a database.

The assistant answers while the visitor waits. It needs a web app and a Postgres database with vector search. Coolify runs both from one compose file.

## 1. Hook & Goal

**The problem:** A deploy can look fine while every page fails. The server starts, but a new database has no tables. You would see status 500 on the courses page, with no error at deploy time.

The app needs a web server and Postgres. You can click both together in a dashboard. Nobody can repeat your clicks.

The app also needs its database prepared before the first visitor. For example, a new database has no tables and no vector search. The server still starts, so the deploy looks fine. Every page then fails.

The app has a second surprise. It was only ever run on `localhost`. Its sign-in refuses any other hostname, so every page fails on a real address.

**Your goal:** Describe the web app, the database and a release step in one file. Then anyone can repeat the deploy.

[Coolify](https://coolify.io) is a platform you can run on any Linux server. You build one `compose.yml` file for it that names:

- the web service and its health check page.
- the database.
- every setting the app reads, as a variable the platform keeps.
- a release step that prepares the database before traffic arrives.

On your laptop Coolify runs inside an OrbStack Linux machine called `dw-paas`. It is the real platform, not a stand-in.

## 2. Picture & Mental Model

<!-- canvas -->
![Deploy a web app on a platform.](../images/canvas/deploy-a-web-app-on-a-platform.svg)

> **Shows:** the platform running the compose file. The platform reads the compose file. It then builds and starts the app.
<!-- /canvas -->

```mermaid
sequenceDiagram
    participant You
    participant Registry
    participant Coolify
    participant Release as Release step
    participant DB as Postgres
    participant Web
    You->>Registry: push the image
    You->>Coolify: compose file and variables
    Coolify->>DB: start
    Coolify->>Release: run it once, before any traffic
    Release->>DB: switch on pgvector, make tables, read the site
    Release-->>Coolify: done
    Coolify->>Web: start
    Coolify->>Web: health check
    Web-->>Coolify: 200, now send visitors
```

> **Shows:** Coolify runs the web service and the database from one compose file. The release step runs first.

| Piece | What it does | Why you check it |
| --- | --- | --- |
| `compose.yml` | Names the services, the settings and the release step | Nobody has to repeat your clicks |
| Web | Serves the courses page | Its health check reads the database |
| Db | Postgres with vector search | It is empty until the release step |
| Release | Prepares the database once | It must be safe to run twice |

## 3. Hands-On Steps

### Step 1: Break it first

You need an OpenRouter key and an Anthropic key in your `.env` file. The first run installs Coolify and builds the app, which takes about five minutes. It also needs about 3 GB of free memory in Docker.

First the broken way. The web service starts with no release step.

```bash
NAIVE=1 bun run up paas
NAIVE=1 bun run verify paas
```

The deploy itself goes through. The check then gets status 500 from the courses page. The database is empty, so the app cannot read its own tables.

**Expect:** the check fails. That shows you the fault.

**Fix if stuck:** If `up` stops before the check, read its last line. Step 2 lists the usual causes.

### Step 2: Deploy the fixed way

Take it down, then deploy the fixed way:

```bash
bun run down paas
bun run up paas
```

The release step reads the public course pages into the database. Your embedding provider bills you for reading those pages.

**Expect:** `up` ends with no error and the step is running.

**Fix if stuck:** If a command stops partway, run `bun run down paas`. Then run `up` again.

- `OPENROUTER_API_KEY` is missing: this app uses it to search by meaning. Add it to your settings file.
- Port 8000 or 3102 is busy: stop whatever uses it. The dashboard and the app need them.
- The build stops on a type check: the pinned app version changed. Compare `apps.lock.json`.
- The deploy waits and never finishes: Docker is short of memory. Stop other containers.

### Step 3: Look at the dashboard

Open `http://127.0.0.1:8000`. Use this address and not `localhost`, or live updates fail.

Sign in as `dw@example.com`. This command prints the password, which was made for this machine only:

```bash
orb -m dw-paas -u root cat /root/dw/admin-password
```

Open the project `dw-paas`, then the service. `Web` and `Db` are running and healthy. `Release` shows `Exited` because it runs once and then stops.

![Your service in the Coolify dashboard](../shots/paas-dashboard.png)

> **Shows:** your service in the Coolify dashboard.

**Expect:** the project shows `Web` and `Db` running and healthy.

**Fix if stuck:** If the page does not open, check that `up` finished. Use `127.0.0.1` and not `localhost`.

### Step 4: Prove it

```bash
bun run verify paas
```

It checks that:

- the page lists courses from the database.
- the page also loads under a public hostname.
- the assistant takes a question.
- a real model answers it.

![The courses page served by your platform](../shots/paas-courses.png)

> **Shows:** the courses page served by your platform.

The whole run, from the broken way to a clean laptop:

![The paas run recorded in a terminal](../casts/paas.gif)

> **Shows:** the paas run recorded in a terminal.

**Expect:** every check in the list passes, and the run ends with no error.

**Fix if stuck:** If a check fails, read its line. It names what is wrong. Then run `bun run verify paas` again.

### Step 5: Measure it and clean up

```bash
bun run measure paas
```

The numbers go into [the results table](../results.md). They are from your laptop, not from a rented server.

Finish with:

```bash
bun run down paas
```

**Expect:** `measure` prints your numbers, and `down` leaves your laptop clean.

**Fix if stuck:** If the numbers look odd, run `bun run down paas`. Then run `up` and `measure` again.

### Step 6: Run it on your own platform

The same files deploy to any Coolify you run, on any server. Only your `.env` file changes.

```bash
DEPLOY_TO=cloud
COOLIFY_URL=https://coolify.example.com
COOLIFY_TOKEN=your-api-token
PAAS_IMAGE=ghcr.io/yourname/dw-site-assistant:1
PAAS_SITE_URL=https://assistant.example.com
```

Make the token in the Coolify dashboard under its API settings. Sign Docker in to your registry first. Coolify must be able to pull from it. Set up the name and certificate for your site in Coolify.

Then run the same four commands as before. On your own Coolify, `down` removes the whole project. That takes the service and its data with it. Coolify finishes this in the background, so give it a minute. The image you pushed stays in your registry, so delete it there.

We wrote this path and never ran it against a server on the internet.

If you would rather rent a platform, `render.yaml` describes the same stack as a [Render Blueprint](https://render.com/docs/blueprint-spec). We do not run that file here.

**Expect:** the same four commands behave as they did on your laptop. We wrote this path and never ran it.

**Fix if stuck:** If a command fails, check the values in your settings file. Then run it again.

## 4. Code Pointer

Read these files in `targets/02-paas`:

- `compose.yml` is what you hand to Coolify.
- `target.ts` builds the image and drives the deploy.
- `coolify.ts` holds the few API calls the deploy needs.
- `server/install-coolify.sh` installs Coolify on a new server.
- `image/release.sh` is the release step.
- `image/public-url.ts` lets the sign-in use the real address.

**Watch for:**

- A release step must be safe to run twice. It runs on every deploy.
- A health check page should touch what can break. This one reads the database.
- Keep passwords and keys as variables in the platform. They never go into git.
- Coolify uses memory of its own. A small server spends part of it on the platform.
- Nobody backs up this database yet. Turn backups on for a real server.
- The assistant has a daily spending limit in `compose.yml`. Keep one on any public page that calls a model.

## 5. Self-Check

**Question:** Why does a release step run before traffic arrives?

**Answer:** A new database is empty. Without the step the server starts, but every page fails. The step makes the tables first.

**Next:** The platform made the choices for you. In the next step you own one server and make those choices yourself.
