# Step 7: Kubernetes

The last app is a whole company system. AI teammates take requests and do the work with real tools. For example, you ask the invoices teammate what it is waiting on.

The app is 12 programs that talk to each other. Each program must stay healthy. So Kubernetes runs them all and restarts any program that stops working.

## 1. Hook & Goal

**The problem:** A program can hang and still look alive. A new version can drop calls in flight. You would see a dead board that nothing restarts, or errors during a release.

This app is many programs that must all run. Eight are the app itself. Four more are the platform it stands on. For example, one of them is the database.

The quick way is to start each one and hope. A program can then hang while it still looks alive. A new version drops the calls that were in flight. One greedy program can eat the memory of the others.

**Your goal:** Run every program on Kubernetes with health checks and limits. Then a stuck program restarts by itself.

- a real Kubernetes cluster inside Docker.
- a Helm chart that installs every program.
- health checks that restart a stuck program.
- a memory limit for every container.
- a rollout that drops no calls.

On your laptop [k3d](https://k3d.io) runs the cluster. The chart is the same one you would install on a rented cluster.

## 2. Picture & Mental Model

<!-- canvas -->
![Run a whole system on Kubernetes.](../images/canvas/run-a-whole-system-on-kubernetes.svg)

> **Shows:** the cluster that one Helm chart installs. The cluster restarts parts that fail and caps what each part may use.
<!-- /canvas -->

```mermaid
flowchart LR
    You[Your browser] --> Web[Web]
    You --> Login[Keycloak sign-in]
    Web --> Gateway[Gateway]
    Web --> DB[(Postgres)]
    Worker[Worker] --> Gateway
    Gateway --> Model[Model]
    Gateway --> Tools[Mail, drive and books]
    Web --> Rules[OpenFGA permissions]
```

> **Shows:** The Helm chart installs the platform and the apps. Health checks restart a stuck program.

Kubernetes asks each web program if it has started. It asks if it can take calls. It also asks if it is still alive. A program that stops answering the last question is restarted.

The app's programs only listen to their own machine. So each pod has a small second container that passes calls in. It also sends each `localhost` address in the settings to the right program.

Your browser uses the app's usual ports plus 10000. So the copy in this lesson can run beside your own copy of the app.

| Piece | What it does | Why you check it |
| --- | --- | --- |
| Cluster | k3d runs it inside Docker | It takes the same chart as a rented cluster |
| Health checks | Restart a stuck program | Nothing else notices a freeze |
| Memory limits | Cap each container | One greedy program cannot eat the rest |
| Rollout | Replaces versions one at a time | No call fails during a release |

## 3. Hands-On Steps

### Step 1: Break it first

You need an OpenRouter key in your `.env` file. The first run downloads several images.

First the broken way. It has no health checks and no limits.

```bash
NAIVE=1 bun run up kubernetes
NAIVE=1 bun run verify kubernetes
```

The check freezes the web program. Nothing notices and the board stays dead. The check fails.

**Expect:** the check fails. That shows you the fault.

**Fix if stuck:** If `up` stops before the check, read its last line. Step 2 lists the usual causes.

### Step 2: Deploy the fixed way

Take it down, then deploy the fixed way:

```bash
bun run down kubernetes
bun run up kubernetes
```

Passwords are made fresh on your laptop. They reach the cluster as one Kubernetes Secret.

**Expect:** `up` ends with no error and the step is running.

**Fix if stuck:** If a command stops partway, run `bun run down kubernetes`. Then run `up` again.

- A port is busy: stop the program that holds it, then run `up` again.
- A pod says `Pending`: Docker has too little free memory. Stop other containers.
- A pod says `OOMKilled`: it reached its memory limit. Raise that limit in `chart/values.yaml`.
- The first start is slow: Keycloak and the databases are large downloads.

### Step 3: Prove it

```bash
bun run verify kubernetes
```

It checks that:

- a person can sign in and see the board.
- a teammate answers a question.
- a frozen web program is restarted.
- no call fails while a new version rolls out.
- every container has a memory limit.

The question uses a real model. It costs less than a cent.

![The signed-in board](../shots/kubernetes-board.png)

> **Shows:** the signed-in board.

The whole run, from the broken way to a clean laptop:

![The kubernetes run recorded in a terminal](../casts/kubernetes.gif)

> **Shows:** the kubernetes run recorded in a terminal.

To look around the cluster, point `kubectl` at its own settings file:

```bash
KUBECONFIG=.dw/kubernetes/kubeconfig kubectl get pods
```

**Expect:** every check in the list passes, and the run ends with no error.

**Fix if stuck:** If a check fails, read its line. It names what is wrong. Then run `bun run verify kubernetes` again.

### Step 4: Measure it and clean up

```bash
bun run measure kubernetes
```

The numbers go into [the results table](../results.md). One laptop runs the whole cluster, so do not read them as cloud speed.

Finish with:

```bash
bun run down kubernetes
```

**Expect:** `measure` prints your numbers, and `down` leaves your laptop clean.

**Fix if stuck:** If the numbers look odd, run `bun run down kubernetes`. Then run `up` and `measure` again.

### Step 5: Run it on your own cluster

The same command installs on a cluster you rent. Only your `.env` file changes.

```bash
DEPLOY_TO=cloud
K8S_KUBECONFIG=/full/path/to/your/kubeconfig
K8S_IMAGE_REPO=ghcr.io/yourname
```

The images are built for Intel processors. For an ARM cluster, also set `K8S_PLATFORM=linux/arm64`.

Sign Docker in to your registry first. The cluster must be allowed to pull from it and must have a default storage class.

Then run the same four commands as before. Everything goes into one namespace called `dw-kubernetes`. Nothing is opened to the internet. While a command runs, `kubectl` opens the app on your laptop. To look at the board afterwards, open the same doors yourself:

```bash
kubectl --namespace dw-kubernetes port-forward service/web 18790:9000
kubectl --namespace dw-kubernetes port-forward service/keycloak 18190:8080
```

The `verify` command skips the rollout check there. The `down` command removes the namespace and keeps your cluster.

We wrote this path and Helm accepts the chart. We never ran it on a rented cluster. A public address with its own certificate is not part of it.

**Expect:** the same four commands behave as they did on your laptop. We wrote this path and never ran it.

**Fix if stuck:** If a command fails, check the values in your settings file. Then run it again.

## 4. Code Pointer

Read these files in `targets/07-kubernetes`:

- `chart/values.yaml` lists every program with its port and memory.
- `chart/templates/apps.yaml` holds the health checks and limits.
- `chart/templates/platform.yaml` runs the platform. For example, it runs Postgres and Keycloak.
- `chart/templates/setup.yaml` runs the app's setup script once.
- `target.ts` creates the cluster and installs the chart.

Helm is the usual way to install an app on Kubernetes. On your own cluster the command is:

```bash
helm upgrade --install teammates targets/07-kubernetes/chart --values <your values file>
```

**Watch for:**

- A check that is too strict restarts healthy programs. Give slow starts their own check.
- One copy of each program runs here. A real cluster runs two or more.
- Databases inside the cluster need backups. Many teams rent a database instead.
- A Kubernetes Secret is only encoded. Limit who may read it.
- Traces are turned off in this step.

## 5. Self-Check

**Question:** What restarts a frozen program?

**Answer:** A health check. Kubernetes asks each program if it is alive. If the answer is no, it restarts the program.

**Next:** You have now deployed every app in this course. Open [the results table](../results.md) and compare what each one costs you in memory, time and money.
