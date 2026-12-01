// bun run results. Turns the measured runs into one table you can compare on.
// With --check it fails when the written files no longer match the runs.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./env.ts";
import { type Measurement, STEPS } from "./target.ts";

export type Run = Measurement & { step: string; where: string; machine: string };
export type Price = { provider: string; monthly: string; assumes: string; source: string; checked: string };

const COLUMNS: { title: string; value: (run: Run) => string | number | undefined }[] = [
  { title: "Step", value: (run) => run.step },
  { title: "Deploy (s)", value: (run) => run.deploySeconds },
  { title: "Cold start (ms)", value: (run) => run.coldStartMs },
  { title: "p50 (ms)", value: (run) => run.p50Ms },
  { title: "p95 (ms)", value: (run) => run.p95Ms },
  { title: "Idle memory (MB)", value: (run) => run.idleMemoryMb },
  { title: "Image (MB)", value: (run) => run.imageSizeMb },
];

const cell = (value: string | number | undefined) => String(value ?? "-");

export function markdown(runs: Run[], prices: Record<string, Price>): string {
  const rows = runs.map((run) => `| ${COLUMNS.map((column) => cell(column.value(run))).join(" | ")} |`);
  const costs = runs.flatMap((run) => {
    const price = prices[run.step];
    return price ? [`| ${run.step} | ${price.provider} | ${price.monthly} | ${price.assumes} | [price page](${price.source}), read ${price.checked} |`] : [];
  });
  return [
    "# Measured results",
    "",
    "These numbers come from emulators on one laptop. Use them to compare shapes, not to predict a cloud bill or cloud speed.",
    "",
    `| ${COLUMNS.map((column) => column.title).join(" | ")} |`,
    `| ${COLUMNS.map(() => "---").join(" | ")} |`,
    ...rows,
    "",
    "## What it would cost each month",
    "",
    "| Step | Provider | Monthly | Assumes | Source |",
    "| --- | --- | --- | --- | --- |",
    ...costs,
    "",
    "## Notes",
    "",
    ...runs.flatMap((run) => run.notes.map((note) => `- ${run.step} (${run.machine}): ${note}`)),
    "",
  ].join("\n");
}

function read<T>(path: string, fallback: T): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : fallback;
}

if (import.meta.main) {
  const docs = join(ROOT, "docs");
  const runs = STEPS.flatMap((step) => {
    const path = join(docs, "runs", `${step}.json`);
    return existsSync(path) ? [JSON.parse(readFileSync(path, "utf8")) as Run] : [];
  });
  const prices = read<Record<string, Price>>(join(docs, "prices.json"), {});
  const wanted: Record<string, string> = { "results.md": markdown(runs, prices) };
  const checking = process.argv.includes("--check");
  let stale = 0;
  for (const [name, text] of Object.entries(wanted)) {
    const path = join(docs, name);
    if (!checking) writeFileSync(path, text);
    else if (!existsSync(path) || readFileSync(path, "utf8") !== text) {
      console.error(`docs/${name} does not match the runs. Run: bun run results`);
      stale++;
    }
  }
  const missing = runs.filter((run) => !prices[run.step]).map((run) => run.step);
  if (missing.length) console.error(`docs/prices.json has no price for: ${missing.join(", ")}`);
  if (stale || missing.length) process.exit(1);
  console.log(`Results cover ${runs.length} measured steps.`);
}
