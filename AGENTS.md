# Rules for this repo

`bun run check` is the gate. It must pass with no errors and no warnings.

- One deployment style per app. Do not add a second cloud to a step.
- Everything a step creates carries the label `dw.step=<step>`, or is named `dw-<step>`.
- `down` returns the laptop to where it was before `up`.
- Steps run against real programs and emulators. We write no stand-ins of our own.
- Real deploys go only to Cloudflare, Render and our own server, and are removed after.
- Every step has a broken way (`NAIVE=1`) that `verify` rejects. `bun run walk <step>` proves it.
- The source apps are pinned in `apps.lock.json`. Never edit them from here.
- A number in a doc comes from `docs/runs/` or `docs/prices.json`.
- Plain English, short sentences, no long dashes.
