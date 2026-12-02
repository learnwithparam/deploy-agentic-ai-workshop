# Deploy agentic AI

Take real AI agent apps to production, one deployment style at a time. Each step goes from simple to harder. Each one runs on your laptop first.

Start with [setting up your laptop](docs/learner/00-setup.md).

## The steps

<!-- canvas -->
![Meet the deploy workshop.](docs/images/canvas/meet-the-deploy-workshop.svg)

![See the problems a first deploy brings.](docs/images/canvas/see-the-problems-a-first-deploy-brings.svg)

![See how a team deploys by hand today.](docs/images/canvas/see-how-a-team-deploys-by-hand-today.svg)

![Follow one step through the lesson loop.](docs/images/canvas/follow-one-step-through-the-lesson-loop.svg)

![Look at the workshop that runs today.](docs/images/canvas/look-at-the-workshop-that-runs-today.svg)

![Use the same design for any deploy.](docs/images/canvas/use-the-same-design-for-any-deploy.svg)
<!-- /canvas -->

| Step | Style | On your laptop | Your own account |
| --- | --- | --- | --- |
| [A page and a Worker](docs/learner/01-edge.md) | static files and an edge function | wrangler and Miniflare | Cloudflare Workers |
| [A web app and Postgres](docs/learner/02-paas.md) | a platform you run, one file | Coolify in an OrbStack Linux machine | any Coolify |
| [One server you own](docs/learner/03-vps.md) | Docker Compose and Caddy | an OrbStack Linux machine | any server with SSH |
| [Containers on demand](docs/learner/04-serverless-container.md) | Terraform for Cloud Run and Pub/Sub | floci-gcp | Google Cloud |
| [Functions and a queue](docs/learner/05-functions-queue.md) | AWS SAM for Lambda and SQS | floci | AWS |
| [Containers on Azure](docs/learner/06-azure.md) | Bicep for Container Apps, Key Vault and Postgres | floci-az | Azure |
| [A whole system on Kubernetes](docs/learner/07-kubernetes.md) | Helm chart for health checks, limits and rollouts | k3d | any cluster |

## How every step teaches

For example, the first step puts a model key into a web page. Then you move it to the server.

1. Deploy it the quick, broken way.
2. Watch a check fail.
3. Learn why.
4. Deploy it the right way and measure it.

## One switch for the cloud

`DEPLOY_TO=local` is the default. Set `DEPLOY_TO=cloud` in your `.env` file to send the same files to your own account. Each lesson lists the other values it needs, and `.env.example` has them all.

Every step is run and checked on a laptop. We wrote and checked the cloud paths, and we never ran them on a real cloud.

## Your laptop stays healthy

Only one step runs at a time. `up` refuses to start when your laptop or Docker is short of memory. `down` fails if anything from the step is left behind.

## Measured results

See [the results table](docs/results.md).

## Build the agents too

This course deploys agents that already work. To learn to build them, join the [Agentic AI Buildcamp](https://maven.com/learnwithparam/agentic-ai-buildcamp). It is a live course on Maven.
