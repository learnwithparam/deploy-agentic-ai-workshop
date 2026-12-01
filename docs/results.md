# Measured results

These numbers come from emulators on one laptop. Use them to compare shapes, not to predict a cloud bill or cloud speed.

| Step | Deploy (s) | Cold start (ms) | p50 (ms) | p95 (ms) | Idle memory (MB) | Image (MB) |
| --- | --- | --- | --- | --- | --- | --- |
| edge | 6 | 2415 | 14.6 | 28.2 | 611 | - |
| paas | 338 | 1402 | 14.2 | 28.7 | 134 | 1717 |
| vps | 252 | 37721 | 1.5 | 5.1 | 715 | 168 |
| serverless-container | 31 | 10963 | 48.5 | 95.3 | 304 | 431 |
| functions-queue | 36 | 1789 | 2700.7 | 5762.9 | 120 | 1811 |
| azure | 56 | 6951 | 16.2 | 44.2 | 216 | 1785 |
| kubernetes | 200 | 18638 | 2.8 | 12.2 | 2074 | 764 |

## What it would cost each month

| Step | Provider | Monthly | Assumes | Source |
| --- | --- | --- | --- | --- |
| edge | Cloudflare Workers | $0 on the free plan, $5 on the paid plan | under 100,000 requests and 1,000 stored writes a day on the free plan; model calls are billed apart | [price page](https://developers.cloudflare.com/workers/platform/pricing/), read 2026-12-01 |
| paas | Coolify on a netcup VPS 1000 | about €17 for the server; Coolify is free when you host it | one server with 4 CPUs and 8 GB of memory with 19% VAT on a 12 month term; Coolify Cloud instead adds $5 a month for up to 2 servers; backups and model calls are billed apart | [price page](https://coolify.io/pricing), read 2026-12-01 |
| vps | netcup VPS 1000 | about €17 with 19% VAT, on a 12 month term | one server with 4 CPUs and 8 GB of memory; backups and model calls are billed apart | [price page](https://www.netcup.com/en/server/vps), read 2026-12-01 |
| serverless-container | Google Cloud Run | $0 inside the free tier | request billing under 180,000 vCPU seconds, 360,000 GiB seconds and 2 million requests a month; after that $0.000024 per vCPU second, $0.0000025 per GiB second and $0.40 per million requests; Firestore, Pub/Sub and model calls are billed apart | [price page](https://cloud.google.com/run/pricing), read 2026-12-01 |
| functions-queue | AWS Lambda and SQS | $0 inside the free tier, database billed apart | under 1 million Lambda requests, 400,000 GB seconds and 1 million SQS requests a month; Lambda after that is $0.20 per million requests and $0.0000166667 per GB second on x86 in us-east-1; the database and model calls are billed apart | [price page](https://aws.amazon.com/lambda/pricing/), read 2026-12-01 |
| azure | Azure Container Apps and PostgreSQL | about $23, plus database storage | one always-on copy with 0.5 vCPU and 1 GiB that is mostly idle in East US, after the free grant, and one B1ms Postgres at $0.017 an hour; busy time costs more; Key Vault is $0.03 per 10,000 operations; model calls are billed apart | [price page](https://azure.microsoft.com/en-us/pricing/details/container-apps/), read 2026-12-01 |
| kubernetes | DigitalOcean Kubernetes | about $60, plus volume storage | a free control plane, one Basic node with 4 CPUs and 8 GB of memory at $48 and one load balancer at $12; a second node adds $48 and a highly available control plane adds $40; model calls are billed apart | [price page](https://www.digitalocean.com/pricing/droplets), read 2026-12-01 |

## Notes

- edge (darwin/arm64): Times are for today.json, read from storage.
- edge (darwin/arm64): Built page entry: 663 bytes.
- edge (darwin/arm64): Start time and memory are for the local dev server, not Cloudflare.
- paas (darwin/arm64): Times are for the courses page, which reads the database.
- paas (darwin/arm64): Memory is the web service and the database. Coolify itself used 481 MB more.
- vps (darwin/arm64): Cold start is the time from a server reboot until the app and sign-in both answer.
- vps (darwin/arm64): Idle memory is the sum of the app's containers, without the operating system.
- serverless-container (darwin/arm64): Times are for the approval list, which reads the stored sessions.
- serverless-container (darwin/arm64): Cold start is the time to ship a new release and get an answer.
- serverless-container (darwin/arm64): Memory is the two services and floci-gcp on your laptop.
- functions-queue (darwin/arm64): Times are for the sign-in page.
- functions-queue (darwin/arm64): Locally every call starts a new container, so each time includes a start.
- functions-queue (darwin/arm64): Memory is floci and the database. No function runs while idle.
- azure (darwin/arm64): Times are for the sign-in page.
- azure (darwin/arm64): Cold start is the time to ship a new revision until it answers.
- azure (darwin/arm64): Memory is floci-az, the app and the database.
- kubernetes (darwin/arm64): Times are for the web process's health page.
- kubernetes (darwin/arm64): Cold start is the time to replace the web process with no failed call.
- kubernetes (darwin/arm64): Memory is the whole cluster: Kubernetes and the app.
