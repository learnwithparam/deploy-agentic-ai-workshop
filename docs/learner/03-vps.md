# Step 3: one server you own

The app is a medical information desk. Doctors sign in and ask about medicines. Other company systems send it signed events.

The desk is more than one program. Sign-in, permissions and a database run next to the app. So one server you own runs all of them.

## Problem

Now you own the whole server. Nothing starts, restarts or protects itself.

The app needs a database, a sign-in service and a permission service. Only the app and its sign-in page should be public. Everything else must stay private.

A server also reboots. For example, it reboots after a security update at night. A process you started by hand does not come back.

## What you build

One Ubuntu server that runs:

- Postgres, Keycloak for sign-in and OpenFGA for permissions.
- the app, with its background jobs.
- Caddy as the only public door. It serves HTTPS.
- passwords that are made on the server and never leave it.

On your laptop an OrbStack Linux machine called `dw-vps` stands in for the server. It has its own Docker and it can reboot.

## How it works

<!-- canvas -->
![Put one server behind a single door.](../images/canvas/put-one-server-behind-a-single-door.svg)

> **Shows:** one server behind a single door. The door opens to the world and routes each request to a service.
<!-- /canvas -->

```mermaid
flowchart LR
    Doctor[Doctor's browser] -->|HTTPS| Caddy
    subgraph server[Your server]
        Caddy -->|sign-in pages only| Keycloak
        Caddy --> App
        App --> Postgres[(Postgres)]
        App --> OpenFGA
        Keycloak --> Postgres
        OpenFGA --> Postgres
    end
```

Read these files in `targets/03-vps`:

- `Dockerfile` builds the app at a pinned version.
- `compose.yml` adds the app and Caddy to the app's own compose file.
- `Caddyfile` says which paths are public.
- `compose.naive.yml` is the broken way.

The app here is pinned at lesson 19 of its own course. Later versions also need a model gateway to start, which is too big for this step.

## Build it

First the broken way. The app and Caddy are started once.

```bash
NAIVE=1 bun run up vps
NAIVE=1 bun run verify vps
```

Everything works until the server reboots. The check then waits and fails, because the app never comes back.

Take it down, then deploy the fixed way:

```bash
bun run down vps
bun run up vps
```

This takes about five minutes. It creates the server, installs Docker and builds the app there. A slow network makes it longer.

### Your own server

The same files deploy to any Linux server you can reach over SSH as `root`. Only your `.env` file changes.

```bash
DEPLOY_TO=cloud
VPS_HOST=root@203.0.113.10
VPS_SITE=https://desk.example.com
VPS_TLS=
```

Point the name at the server first. Leave `VPS_TLS` empty and Caddy gets a real certificate. You can write `tls you@example.com` to give it your address.

Then run the same four commands as before. `verify` does not reboot your server unless you set `VPS_REBOOT=yes`. If the closed-port check looks at the wrong address, set `VPS_ADDRESS`.

`down` removes the app, its data and the folder `/opt/dw`. The server itself stays. We wrote this path and never ran it against a rented server.

## Prove it

```bash
bun run verify vps
```

It checks that:

- the app answers over HTTPS.
- a doctor signs in and the app knows their company.
- Keycloak's admin realm is not public.
- the database and the other private ports are closed from outside.
- a signed event is accepted.
- after a reboot the app comes back by itself.
- the doctor is still signed in and the event is still remembered.

![The sign-in page served by your server](../shots/vps-sign-in.png)

> **Shows:** the sign-in page served by your server.

The whole run, from the broken way to a clean laptop:

![The vps run recorded in a terminal](../casts/vps.gif)

> **Shows:** the vps run recorded in a terminal.

No check here asks the desk a question. That needs the model gateway, so the server holds no model key.

## Stuck points

- Port 8443 is busy: stop whatever uses it, then run `up` again.
- Your browser warns about the certificate: Caddy signed it itself. A server with a public name gets a real one.
- The build is slow: a busy laptop can take twice as long. Close other stacks.

## Watch for

- `restart: unless-stopped` is one line. Without it a reboot is an outage.
- A service that listens on every address is public. Keep the database on `127.0.0.1`.
- Make passwords on the server. A password that travels from your laptop can leak on the way.
- Test the reboot before a real one happens.
- Nobody backs up this database yet. On a real server that is your job.

## Results

```bash
bun run measure vps
```

The numbers go into [the results table](../results.md). The cold start here is the time from a reboot until sign-in answers.

Finish with:

```bash
bun run down vps
```

## Next

A server runs day and night, even with no visitors. In the next step the platform runs your container only when work arrives.
