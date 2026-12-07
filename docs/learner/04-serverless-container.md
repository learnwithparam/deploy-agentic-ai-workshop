# Step 4: containers that run on demand

The app checks expense reports. A small expense is approved by code. A large one waits for a person. For example, a train ticket for 250 waits until someone approves it.

A Pub/Sub message starts the agent, not a person. A large expense can wait days for an approver. So Cloud Run starts the container only when an expense arrives. Firestore keeps the waiting expense safe between releases.

## Problem

Now the platform owns the servers. It starts your container when work arrives. It also replaces that container whenever it likes.

A new release is one reason. Quiet hours are another.

This app pauses a run until a person decides. Where does that paused run live? In the app as written, it lives in a file inside the container. A new container starts with an empty file.

## What you build

- two Cloud Run services: the agent and the approval page.
- a Pub/Sub topic that pushes each expense to the agent.
- a second topic for messages that keep failing.
- Firestore, where paused runs now live.

On your laptop [floci-gcp](https://github.com/floci-io/floci-gcp) plays Google Cloud. It starts your images as real containers.

## How it works

<!-- canvas -->
![Wake a container agent with a message.](../images/canvas/wake-a-container-agent-with-a-message.svg)

> **Shows:** your cloud project waking the agent. A message is sent and a topic pushes it to the agent. The result is saved.
<!-- /canvas -->

```mermaid
flowchart LR
    Finance[Expense system] -->|message| Topic[Pub/Sub topic]
    Topic -->|push| Agent[Agent on Cloud Run]
    Agent -->|paused run| Store[(Firestore)]
    Person[Approver] --> Page[Approval page]
    Page -->|asks and answers| Agent
    Agent --> Model[Claude]
```

Read these files in `targets/04-serverless-container`:

- `infra/main.tf` describes everything, once.
- `infra/local.tfvars` holds the values for your laptop.
- `place.ts` is the only code that knows your laptop from your cloud.
- `stored.py` gives the app a Firestore session store. The app itself is not edited.
- `Dockerfile` adds that file to the app's image.

## Build it

First the broken way. The app is shipped as it is.

```bash
NAIVE=1 bun run up serverless-container
NAIVE=1 bun run verify serverless-container
```

A large expense pauses and shows on the approval page. Then the check ships a new release. The expense is gone, and nobody will ever approve it.

Take it down, then deploy the fixed way:

```bash
bun run down serverless-container
bun run up serverless-container
```

Under the hood `up` builds the images and starts floci-gcp. Then it runs `terraform apply` with `local.tfvars`.

### The same thing by hand

Many teams start with the `gcloud` tool instead of Terraform. This is how one service looks there:

```bash
gcloud run deploy dw-expense-agent \
  --image=us-east1-docker.pkg.dev/my-gcp-project/dw/expense-agent:1 \
  --region=us-east1 \
  --no-allow-unauthenticated \
  --set-env-vars=EXPENSE_MODEL=claude-haiku-5-5,GOOGLE_CLOUD_PROJECT=my-gcp-project \
  --set-secrets=ANTHROPIC_API_KEY=dw-anthropic-key:latest,EXPENSE_TRIGGER_TOKEN=dw-trigger-token:latest
```

We do not run this command in the lesson. One command is quick. A file in Git is what lets you repeat it.

### Your own Google Cloud

The same command deploys to your project. Only your `.env` file changes.

```bash
DEPLOY_TO=cloud
GCP_PROJECT=my-project
GCP_REGION=us-east1
GCP_IMAGE_REPO=us-east1-docker.pkg.dev/my-project/dw
```

First do these once:

```bash
gcloud auth login
gcloud auth application-default login
gcloud services enable run.googleapis.com pubsub.googleapis.com firestore.googleapis.com secretmanager.googleapis.com artifactregistry.googleapis.com cloudresourcemanager.googleapis.com
gcloud artifacts repositories create dw --repository-format=docker --location=us-east1
gcloud auth configure-docker us-east1-docker.pkg.dev
```

Then run the same four commands as before. Both services stay private, so the checks call them as you.

We wrote this path and Terraform accepts it. We never ran it on Google Cloud.

## Prove it

```bash
bun run verify serverless-container
```

It checks that:

- an event with no token is refused.
- an expense of 40 is approved by code.
- an expense of 250 waits for a person.
- the waiting expense is still there after a new release.
- the approval finishes the paused run.

![The approval page with one expense waiting](../shots/serverless-container-approval.png)

> **Shows:** the approval page with one expense waiting.

The whole run, from the broken way to a clean laptop:

![The serverless-container run recorded in a terminal](../casts/serverless-container.gif)

> **Shows:** the serverless-container run recorded in a terminal.

## Stuck points

- Port 4588 is busy: stop the other floci-gcp, then run `up` again.
- A container shows as `Dead` after a release: `down` removes it.
- floci-gcp cannot give a secret to a service. Your laptop passes the values directly.

## Watch for

- Anything kept in memory or on the container's disk can vanish at any time.
- Pub/Sub may deliver a message twice. This app remembers handled messages in memory only.
- The app reads its trigger token from the address. Addresses end up in request logs.
- On Google Cloud keep both services private. `main.tf` gives the page and Pub/Sub their own accounts.

## Results

```bash
bun run measure serverless-container
```

The numbers go into [the results table](../results.md). The cold start here is the time to ship a new release.

Finish with:

```bash
bun run down serverless-container
```

## Next

Containers still wait for requests while they work. In the next step a function takes the request and a queue does the slow part.
