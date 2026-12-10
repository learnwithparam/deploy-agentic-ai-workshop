# Deploy agentic AI

Agent apps do not all run the same way. Some answer while you wait. Some keep working after they reply. Some pause for days until a person decides. Each kind fails in a different way once it leaves your laptop.

This course deploys real agent apps from the AI Bootcamp, the Agentic AI Buildcamp and the AI teammates course. Each step deploys one app on the platform that suits it.

Start with [setting up your laptop](docs/learner/00-setup.md).

## The steps

<!-- canvas -->
![Meet the agent apps you will deploy.](docs/images/canvas/meet-the-agent-apps-you-will-deploy.svg)


> **Shows:** the kinds of agent app you will deploy. Some reply right away. Some keep working after the reply. Some wait for a person.
![See the problems agent apps meet in production.](docs/images/canvas/see-the-problems-agent-apps-meet-in-production.svg)


> **Shows:** the problems these apps meet in production. Each deploy step fixes one problem. One example is a model key in the page script.
![See why a laptop app fails in production.](docs/images/canvas/see-why-a-laptop-app-fails-in-production.svg)


> **Shows:** why a laptop app fails in production. On a laptop every part runs in one place. Production breaks each of those shortcuts.
![Look inside one agent run.](docs/images/canvas/look-inside-one-agent-run.svg)


> **Shows:** one agent run. A request starts the run. The agent loop picks the next step until the job is done.
![Follow one expense across a new release.](docs/images/canvas/follow-one-expense-across-a-new-release.svg)


> **Shows:** one expense during a new release. The expense system sends it and a topic pushes it to the agent. The new release replaces the old one.
![Look at where each app runs today.](docs/images/canvas/look-at-where-each-app-runs-today.svg)


> **Shows:** where each app runs today. The news page, the site assistant and the medical desk each have one host.
![Pick a deploy style for any agent app.](docs/images/canvas/pick-a-deploy-style-for-any-agent-app.svg)

> **Shows:** how to pick a deploy style. How the app behaves decides which fix it needs. Each deploy fix solves one problem.
<!-- /canvas -->

| Step | App | How the app runs | Style | On your laptop | Your own account |
| --- | --- | --- | --- | --- | --- |
| [A page and a Worker](docs/learner/01-edge.md) | News page | plain page files and one model call a day | static files and an edge function | wrangler and Miniflare | Cloudflare Workers |
| [A web app and Postgres](docs/learner/02-paas.md) | Site assistant | answers while the visitor waits | a platform you run, one file | Coolify in an OrbStack Linux machine | any Coolify |
| [One server you own](docs/learner/03-vps.md) | Medical desk | the app plus sign-in, permission and database services | Docker Compose and Caddy | an OrbStack Linux machine | any server with SSH |
| [Containers on demand](docs/learner/04-serverless-container.md) | Expense agent | starts on a message and waits for an approver | Terraform for Cloud Run and Pub/Sub | floci-gcp | Google Cloud |
| [Functions and a queue](docs/learner/05-functions-queue.md) | Research agent | keeps working for minutes after it replies | AWS SAM for Lambda and SQS | floci | AWS |
| [Containers on Azure](docs/learner/06-azure.md) | Legal intake | needs three secrets and waits days for a lawyer | Bicep for Container Apps, Key Vault and Postgres | floci-az | Azure |
| [A whole system on Kubernetes](docs/learner/07-kubernetes.md) | Teammates system | many programs that must all stay up | Helm chart with health checks, limits and rollouts | k3d | any cluster |

## How every step teaches

Each step starts with how the app runs. For example, the research agent keeps working after it replies. A cloud function stops once the reply is sent, so the company report never arrives.

1. Deploy the app the quick way.
2. Watch a check catch what breaks.
3. Learn why that platform breaks this app.
4. Deploy the app so the check passes, then record what it costs to run.

## Run it on your laptop or your cloud

Every step uses the same deploy files wherever they run. `DEPLOY_TO=local` runs them on your laptop, so you can learn without a cloud account. Set `DEPLOY_TO=cloud` in your `.env` file to send the same files to your own account. Each lesson lists the values it needs, and `.env.example` has them all.

We ran and checked every step on a laptop. We wrote and checked the cloud paths, but we never ran them on a real cloud.

## Your laptop stays healthy

Only one step runs at a time. `up` refuses to start when your laptop or Docker is short of memory. `down` fails if anything from the step is left behind.

## Measured results

See [the results table](docs/results.md).

## Build the agents too

This course deploys agents that already work. To learn to build them, join the [Agentic AI Buildcamp](https://maven.com/learnwithparam/agentic-ai-buildcamp). It is a live course on Maven.
