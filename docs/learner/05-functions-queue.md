# Step 5: functions and a queue

The app researches companies for a sales team. You add a company and a table fills in. For example, you add `posthog.com` and the research takes a few minutes.

## Problem

Now there is no long running server at all. A function starts for a request and may be stopped after it answers.

The app answers at once and then does the research. On a server that works. In a function the work after the answer has no home.

On AWS the function is frozen after it answers. Frozen code does not run, so the work stalls or is lost.

## What you build

- a web function with its own public address.
- an SQS queue that holds one message for each company.
- a worker function that takes a message and does the research.
- a second queue for messages that keep failing.

On your laptop [floci](https://github.com/floci-io/floci) plays AWS. It runs your functions as real containers.

floci does not freeze a container. We tell it to throw the container away after each call. The unfinished work is lost in both cases.

## How it works

```mermaid
flowchart LR
    Person[Sales lead] --> Web[Web function]
    Web -->|saves a row| DB[(Postgres)]
    Web -->|one message per company| Queue[SQS queue]
    Queue --> Worker[Worker function]
    Worker --> Model[Model and web search]
    Worker -->|saves the research| DB
    Queue -->|fails three times| Dead[Dead letter queue]
```

Read these files in `targets/05-functions-queue`:

- `template.yaml` is the AWS SAM template. It describes both functions and both queues.
- `Dockerfile` makes one image for both functions.
- `image/worker.ts` is the worker.
- `image/enqueue.ts` puts the messages on the queue.
- `image/patch.ts` changes two lines of the app inside the image.
- `compose.yml` starts floci and the database.

Postgres runs beside floci here. On AWS you would use a managed one such as RDS.

## Build it

First the broken way. The research still runs after the answer.

```bash
NAIVE=1 bun run up functions-queue
NAIVE=1 bun run verify functions-queue
```

The page takes the company and saves a row. The check then waits six minutes and fails. The row still says it is running.

Take it down, then deploy the fixed way:

```bash
bun run down functions-queue
bun run up functions-queue
```

Under the hood `up` builds the image and starts floci. Then it runs `sam deploy` against floci. Your model key goes into a private file that `sam` reads.

SAM is one popular way to do this. AWS CDK and the Serverless Framework are two others. This course does not show them.

## Prove it

```bash
bun run verify functions-queue
```

It checks that:

- a visitor who is not signed in is sent away.
- a sales lead can sign in.
- the page takes a company and answers at once.
- the research finishes after the page has answered.
- no message ended up in the dead letter queue.

The research uses a real model and real web search. That costs real money, so the check adds only one company.

![The accounts table with one researched company](../shots/functions-queue-accounts.png)

[The whole run, recorded in a terminal](../casts/functions-queue.cast). Play it with `asciinema play docs/casts/functions-queue.cast`.

## Stuck points

- Port 4566 is busy: stop the other floci, then run `up` again.
- The first page takes a long time: a new function is starting.
- The row stays on running: read the worker's log in floci.
- floci ignores some SAM shortcuts for web addresses. The template declares the address in full.

## Watch for

- Never start work that must outlive the answer. Put it on a queue.
- A queue may deliver a message twice. The worker skips research that is already finished.
- AWS stops a worker that runs too long. Split long work into smaller messages.
- `MaximumConcurrency` limits how many companies run at once. It also limits the bill.
- The keys are plain function settings here. On AWS keep them in Secrets Manager.
- This step is not deployed to AWS. The template passes `sam validate`, which does not prove it runs there.

## Results

```bash
bun run measure functions-queue
```

The numbers go into [the results table](../results.md). Every local call starts a new container, so the times are much slower than a warm function.

Finish with:

```bash
bun run down functions-queue
```

## Next

You have used AWS and Google Cloud. In the next step the same ideas run on Azure.
