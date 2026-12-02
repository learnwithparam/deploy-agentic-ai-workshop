# Set up your laptop

Plan one short session for this setup. You need a few free gigabytes of memory.

## Tools

| Tool | Why |
| --- | --- |
| Bun 1.4 | runs every command here |
| OrbStack | runs containers and the small Linux machines some steps need |
| Terraform 1.17 | describes cloud things as code |
| k3d 5.9 | a small Kubernetes cluster in containers |
| Node 24 with npm | builds some of the apps |
| mmdc 11.6.0 | draws the diagrams when you run the checks |

## Get the code

```bash
bun install
bun run keys     # makes your settings file and says which keys are missing
bun run fetch    # downloads the apps at the exact versions the lessons use
bun run doctor   # every line should be ticked
```

Your settings file is `.env`. Put your Anthropic key and your OpenRouter key in it. Nothing else on your machine is needed.

## One step at a time

Every step has the same four commands.

```bash
bun run up edge        # build it and start it
bun run verify edge    # check that it really works
bun run measure edge   # time it and note the numbers
bun run down edge      # remove it
```

For example, `NAIVE=1 bun run up edge` starts the broken way. Add `NAIVE=1` in front to deploy the broken way first. Watch the check fail, then fix it.

## Your laptop stays healthy

Before a step starts, the guard checks that enough memory is free. After `down`, it counts your containers again. If anything from the step is still there, `down` fails and names it.

Run `bun run clean` to take down every step at once.
