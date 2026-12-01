# Measured results

These numbers come from emulators on one laptop. Use them to compare shapes, not to predict a cloud bill or cloud speed.

| Step | Deploy (s) | Cold start (ms) | p50 (ms) | p95 (ms) | Idle memory (MB) | Image (MB) |
| --- | --- | --- | --- | --- | --- | --- |
| edge | 6 | 2415 | 14.6 | 28.2 | 611 | - |

## What it would cost each month

| Step | Provider | Monthly | Assumes | Source |
| --- | --- | --- | --- | --- |
| edge | Cloudflare Workers | $0 on the free plan, $5 on the paid plan | under 100,000 requests and 1,000 stored writes a day on the free plan; model calls are billed apart | [price page](https://developers.cloudflare.com/workers/platform/pricing/), read 2026-12-01 |

## Notes

- edge (darwin/arm64): Times are for today.json, read from storage.
- edge (darwin/arm64): Built page entry: 663 bytes.
- edge (darwin/arm64): Start time and memory are for the local dev server, not Cloudflare.
