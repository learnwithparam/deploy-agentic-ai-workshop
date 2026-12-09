# Set up your laptop

Plan one short session for this setup. You need a few free gigabytes of memory.

## 1. Hook & Goal

**The app:** Agent apps from the AI Bootcamp, the Agentic AI Buildcamp and the AI teammates course. Some answer while you wait. Some keep working after they reply. Some wait for days for a person.

**The problem:** An agent works on your laptop, then fails on a real server. The first sign is a user who cannot get an answer, and nobody knows which release broke it.

**Your goal:** Install the tools once and run the doctor. Every line of the doctor will be ticked before you start step 1.

## 2. Picture & Mental Model

```mermaid
flowchart LR
    Tools[Tools on your laptop] --> Keys[Settings file with your keys]
    Keys --> Doctor[bun run doctor]
    Doctor --> Step[Any step: up, verify, measure, down]
    Step --> Clean[A clean laptop]
```

> **Shows:** the tools and keys come first. The doctor checks them. Every step then ends on a clean laptop.

| Tool | What it does | Why you check it |
| --- | --- | --- |
| Bun 1.4 | Runs every command here | Nothing starts without it |
| OrbStack | Runs containers and the small Linux machines | Some steps need a machine of their own |
| Terraform 1.17 | Describes cloud things as code | Step 4 uses it |
| k3d 5.9 | A small Kubernetes cluster in containers | Step 7 uses it |
| Node 24 with npm | Builds some of the apps | A build fails without it |
| mmdc 11.6.0 | Draws the diagrams when you run the checks | A diagram fails to draw without it |

## 3. Hands-On Steps

### Step 1: Get the code

```bash
bun install
bun run keys     # makes your settings file and says which keys are missing
bun run fetch    # downloads the apps at the exact versions the lessons use
bun run doctor   # every line should be ticked
```

Your settings file is `.env`. Put your Anthropic key and your OpenRouter key in it. Nothing else on your machine is needed.

**Expect:** `doctor` ticks every line.

**Fix if stuck:** If a line is not ticked, install the tool it names. Then run `bun run doctor` again.

### Step 2: Run one step at a time

Every step has the same four commands.

```bash
bun run up edge        # build it and start it
bun run verify edge    # check that it really works
bun run measure edge   # time it and note the numbers
bun run down edge      # remove it
```

For example, `NAIVE=1 bun run up edge` starts the broken way. Add `NAIVE=1` in front to deploy the broken way first. Watch the check fail, then fix it.

**Expect:** `up` starts the step. `verify` ticks every check. `down` removes it.

**Fix if stuck:** If `up` says another step is still up, run `bun run down` for that step first.

### Step 3: Keep your laptop healthy

Before a step starts, the guard checks that enough memory is free. After `down`, it counts your containers again. If anything from the step is still there, `down` fails and names it.

```bash
bun run clean
```

**Expect:** `clean` takes down every step at once.

**Fix if stuck:** If `down` names a container, stop that container by hand. Then run `bun run clean` again.

## 4. Code Pointer

The commands live in `package.json`. The guard that checks your memory is `scripts/guard.ts`.

## 5. Self-Check

**Question:** Why does `down` fail when something from the step is still there?

**Answer:** A leftover container keeps using memory. The next step then starts on a laptop that is not clean. So `down` names it and stops you.

**Next:** Start with [a page and a Worker](01-edge.md).
