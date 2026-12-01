# Measured results

These numbers come from emulators on one laptop. Use them to compare shapes, not to predict a cloud bill or cloud speed.

| Step | Deploy (s) | Cold start (ms) | p50 (ms) | p95 (ms) | Idle memory (MB) | Image (MB) |
| --- | --- | --- | --- | --- | --- | --- |
| edge | 6 | 2415 | 14.6 | 28.2 | 611 | - |
| paas | 89 | 6674 | 14.4 | 23.6 | 159 | 1717 |
| vps | 467 | 48083 | 21.2 | 73.6 | 617 | 168 |
| serverless-container | 31 | 11643 | 58.3 | 163.5 | 302 | 431 |

## What it would cost each month

| Step | Provider | Monthly | Assumes | Source |
| --- | --- | --- | --- | --- |
| edge | Cloudflare Workers | $0 on the free plan, $5 on the paid plan | under 100,000 requests and 1,000 stored writes a day on the free plan; model calls are billed apart | [price page](https://developers.cloudflare.com/workers/platform/pricing/), read 2026-12-01 |
| paas | Render | about $13, plus database storage at $0.30 per GB | one 512 MB web service and the smallest paid Postgres; model calls are billed apart | [price page](https://render.com/pricing), read 2026-12-01 |
| vps | netcup VPS 1000 | about €17 with 19% VAT, on a 12 month term | one server with 4 CPUs and 8 GB of memory; backups and model calls are billed apart | [price page](https://www.netcup.com/en/server/vps), read 2026-12-01 |
| serverless-container | Google Cloud Run | $0 inside the free tier | request billing under 180,000 vCPU seconds, 360,000 GiB seconds and 2 million requests a month; after that $0.000024 per vCPU second, $0.0000025 per GiB second and $0.40 per million requests; Firestore, Pub/Sub and model calls are billed apart | [price page](https://cloud.google.com/run/pricing), read 2026-12-01 |

## Notes

- edge (darwin/arm64): Times are for today.json, read from storage.
- edge (darwin/arm64): Built page entry: 663 bytes.
- edge (darwin/arm64): Start time and memory are for the local dev server, not Cloudflare.
- paas (darwin/arm64): Times are for the courses page, which reads the database.
- paas (darwin/arm64): Memory is the web service and the database together, on your laptop.
- vps (darwin/arm64): Cold start is the time from a server reboot until the app and sign-in both answer.
- vps (darwin/arm64): Idle memory is the sum of the app's containers, without the operating system.
- serverless-container (darwin/arm64): Times are for the approval list, which reads the stored sessions.
- serverless-container (darwin/arm64): Cold start is the time to ship a new release and get an answer.
- serverless-container (darwin/arm64): Memory is the two services and floci-gcp on your laptop.
