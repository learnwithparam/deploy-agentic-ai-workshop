# Deploy agentic AI

Take real AI agent apps to production, one deployment style at a time. Each step goes from simple to harder. Each one runs on your laptop first.

Start with [setting up your laptop](docs/learner/00-setup.md).

## The steps

| Step | Style | Local stand-in | Real deploy |
| --- | --- | --- | --- |
| [A page and a Worker](docs/learner/01-edge.md) | static files and an edge function | wrangler | Cloudflare Workers |
| [A web app and Postgres](docs/learner/02-paas.md) | managed platform, one file | compose made from `render.yaml` | Render |
| [One server you own](docs/learner/03-vps.md) | Docker Compose and Caddy | an OrbStack Linux machine | our own server |
| [Containers on demand](docs/learner/04-serverless-container.md) | Terraform for Cloud Run and Pub/Sub | floci-gcp | Google Cloud, checked only |
| [Functions and a queue](docs/learner/05-functions-queue.md) | AWS SAM for Lambda and SQS | floci | AWS, checked only |
| [Containers on Azure](docs/learner/06-azure.md) | Bicep for Container Apps, Key Vault and Postgres | floci-az | Azure, checked only |
| [A whole system on Kubernetes](docs/learner/07-kubernetes.md) | Helm chart for health checks, limits and rollouts | k3d | any cluster, checked only |

## How every step teaches

For example, the first step puts a model key into a web page. Then you move it to the server.

1. Deploy it the quick, broken way.
2. Watch a check fail.
3. Learn why.
4. Deploy it the right way and measure it.

## One switch for the cloud

`DEPLOY_TO=local` is the default. `DEPLOY_TO=cloud` deploys the same files for real, where a step offers it.

## Your laptop stays healthy

Only one step runs at a time. `down` fails if anything from the step is left behind.

## Measured results

See [the results table](docs/results.md). The same numbers are drawn in `docs/index.html`.
