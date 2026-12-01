# Rules for this repo

`bun run check` is the gate. It must pass with no errors and no warnings.

- One deployment style per app. Do not add a second cloud to a step.
- Everything a step creates carries the label `dw.step=<step>`, or is named `dw-<step>`.
- `down` returns the laptop to where it was before `up`.
- Steps run against real programs and emulators. We write no stand-ins of our own.
- Everything is proven on a laptop. Work on this repo never deploys to a real cloud.
- CI runs `bun run check` only: no timers, no model keys, no deploys. A test keeps it so.
- Going to a cloud is only a change to `.env`. A test keeps `.env.example` complete.
- Every cloud path says it was never run on the real cloud, until someone has run it.
- Every step has a broken way (`NAIVE=1`) that `verify` rejects. `bun run walk <step>` proves it.
- The source apps are pinned in `apps.lock.json`. Never edit them from here.
- A number in a doc comes from `docs/runs/` or `docs/prices.json`.
- Plain English, short sentences, no long dashes.
