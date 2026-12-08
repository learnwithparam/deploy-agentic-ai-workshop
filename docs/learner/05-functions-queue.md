# Step 5: functions and a queue

The app researches companies for a sales team. You add a company and a table fills in. For example, you add `posthog.com` and the research takes a few minutes.

The research keeps running after the page has replied. So one function sends the reply, and a queue hands the research to a second function.

## 1. Hook & Goal

**The problem:** A function can be frozen as soon as it answers. The research that ran after the answer then stalls. You would see a row that still says running six minutes later.

Now there is no long running server at all. A function starts for a request and may be stopped after it answers.

The app answers at once and then does the research. A server keeps running, so the research finishes there. In a function the work after the answer has no home.

On AWS the function is frozen after it answers. Frozen code does not run, so the work stalls or is lost.

**Your goal:** Send each company to a queue. Then a second function does the research after the page has answered.

- a web function with its own public address.
- an SQS queue that holds one message for each company.
- a worker function that takes a message and does the research.
- a second queue for messages that keep failing.

On your laptop [floci](https://github.com/floci-io/floci) plays AWS. It runs your functions as real containers.

floci does not freeze a container. We tell it to throw the container away after each call. The unfinished work is lost in both cases.

## 2. Picture & Mental Model

<!-- canvas -->
![Run research as a function behind a queue.](../images/canvas/run-research-as-a-function-behind-a-queue.svg)

> **Shows:** the web function and the worker. The web function sends a job to the queue. The queue wakes the worker.
<!-- /canvas -->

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

> **Shows:** The web function answers at once and puts a message on the queue. The worker function does the research.

| Piece | What it does | Why you check it |
| --- | --- | --- |
| Web function | Takes the company and answers | It must not do slow work |
| SQS queue | Holds one message for each company | The work outlives the answer |
| Worker function | Does the research | It runs on its own |
| Dead letter queue | Holds messages that keep failing | It must stay empty |

## 3. Hands-On Steps

### Step 1: Break it first

First the broken way. The research still runs after the answer.

```bash
NAIVE=1 bun run up functions-queue
NAIVE=1 bun run verify functions-queue
```

The page takes the company and saves a row. The check then waits six minutes and fails. The row still says it is running.

**Expect:** the check fails. That shows you the fault.

**Fix if stuck:** If `up` stops before the check, read its last line. Step 2 lists the usual causes.

### Step 2: Deploy the fixed way

Take it down, then deploy the fixed way:

```bash
bun run down functions-queue
bun run up functions-queue
```

Under the hood `up` builds the image and starts floci. Then it runs `sam deploy` against floci. Your model key goes into a private file that `sam` reads.

SAM is one popular way to do this. AWS CDK and the Serverless Framework are two others. This course does not show them.

**Expect:** `up` ends with no error and the step is running.

**Fix if stuck:** If a command stops partway, run `bun run down functions-queue`. Then run `up` again.

- Port 4566 is busy: stop the other floci, then run `up` again.
- The first page takes a long time: a new function is starting.
- The row stays on running: read the worker's log in floci.
- floci ignores some SAM shortcuts for web addresses. The template declares the address in full.

### Step 3: Prove it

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

> **Shows:** the accounts table with one researched company.

The whole run, from the broken way to a clean laptop:

![The functions-queue run recorded in a terminal](../casts/functions-queue.gif)

> **Shows:** the functions-queue run recorded in a terminal.

**Expect:** every check in the list passes, and the run ends with no error.

**Fix if stuck:** If a check fails, read its line. It names what is wrong. Then run `bun run verify functions-queue` again.

### Step 4: Measure it and clean up

```bash
bun run measure functions-queue
```

The numbers go into [the results table](../results.md). Every local call starts a new container, so the times are much slower than a warm function.

Finish with:

```bash
bun run down functions-queue
```

**Expect:** `measure` prints your numbers, and `down` leaves your laptop clean.

**Fix if stuck:** If the numbers look odd, run `bun run down functions-queue`. Then run `up` and `measure` again.

### Step 5: Run it on your own AWS

The same command deploys to your account. Only your `.env` file changes.

```bash
DEPLOY_TO=cloud
AWS_REGION=us-east-1
AWS_ECR_REPO=123456789012.dkr.ecr.us-east-1.amazonaws.com/dw-research
AWS_DATABASE_URL=postgres://user:password@your-host:5432/dw
```

You need a Postgres database with `pgvector` that your functions can reach. Create the registry once and sign Docker in to it:

```bash
aws ecr create-repository --repository-name dw-research
aws ecr get-login-password | docker login --username AWS --password-stdin 123456789012.dkr.ecr.us-east-1.amazonaws.com
```

Then run the same four commands as before. The `down` command removes the stack. Your database and registry stay.

We wrote this path and `sam validate` accepts the template. We never ran it on AWS.

**Expect:** the same four commands behave as they did on your laptop. We wrote this path and never ran it.

**Fix if stuck:** If a command fails, check the values in your settings file. Then run it again.

## 4. Code Pointer

Read these files in `targets/05-functions-queue`:

- `template.yaml` is the AWS SAM template. It describes both functions and both queues.
- `Dockerfile` makes one image for both functions.
- `image/worker.ts` is the worker.
- `image/enqueue.ts` puts the messages on the queue.
- `image/patch.ts` changes two lines of the app inside the image.
- `compose.yml` starts floci and the database.

Postgres runs beside floci here. On AWS you would use a managed one such as RDS.

**Watch for:**

- Never start work that must outlive the answer. Put it on a queue.
- A queue may deliver a message twice. The worker skips research that is already finished.
- AWS stops a worker that runs too long. Split a long research job into smaller messages.
- `MaximumConcurrency` limits how many companies run at once. It also limits the bill.
- The keys are plain function settings here. On AWS keep them in Secrets Manager.

## 5. Self-Check

**Question:** Why does the research go on a queue?

**Answer:** A function can stop right after it answers. A queued message is picked up by a second function. So the work is never left without a home.

**Next:** You have used AWS and Google Cloud. In the next step the same ideas run on Azure.
