// Response times and memory, measured the same way for every step.
import { output } from "./shell.ts";

export async function timings(url: string, count = 50, init: RequestInit = {}): Promise<{ p50Ms: number; p95Ms: number }> {
  const found: number[] = [];
  for (let sent = 0; sent < count; sent++) {
    const started = performance.now();
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000), keepalive: false });
    await response.arrayBuffer();
    if (!response.ok) throw new Error(`${url} answered ${response.status} while measuring.`);
    found.push(performance.now() - started);
  }
  return { p50Ms: percentile(found, 50), p95Ms: percentile(found, 95) };
}

export function percentile(values: number[], wanted: number): number {
  const sorted = [...values].sort((one, other) => one - other);
  const index = Math.min(sorted.length - 1, Math.ceil((wanted / 100) * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, index)] * 10) / 10;
}

export async function memoryMb(stepName: string): Promise<number> {
  const names = await output(["docker", "ps", "--filter", `label=dw.step=${stepName}`, "--format", "{{.Names}}"]);
  if (!names) return 0;
  const rows = await output(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", ...names.split("\n")]);
  const total = rows.split("\n").reduce((sum, row) => sum + toMb(row.split("/")[0].trim()), 0);
  return Math.round(total);
}

export function toMb(text: string): number {
  const found = text.match(/^([\d.]+)\s*([KMG])i?B$/i);
  if (!found) return 0;
  const scale = { K: 1 / 1024, M: 1, G: 1024 }[found[2].toUpperCase() as "K" | "M" | "G"];
  return Number(found[1]) * scale;
}

export async function imageSizeMb(image: string): Promise<number> {
  const bytes = Number(await output(["docker", "image", "inspect", image, "--format", "{{.Size}}"]));
  return Math.round(bytes / 1024 / 1024);
}
