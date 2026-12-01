// bun run results. Turns the measured runs into a table and a page you can compare on.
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

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

export function page(runs: Run[], prices: Record<string, Price>): string {
  const bars = COLUMNS.slice(1).map((column) => {
    const found = runs.flatMap((run) => {
      const value = column.value(run);
      return typeof value === "number" ? [{ step: run.step, value }] : [];
    });
    const most = Math.max(1, ...found.map((one) => one.value));
    const rows = found.map((one) => `<div class="row"><span>${escape(one.step)}</span><i style="width:${Math.max(1, (one.value / most) * 100)}%"></i><b>${one.value}</b></div>`);
    return `<section><h2>${escape(column.title)}</h2>${rows.join("")}</section>`;
  });
  const costs = runs.flatMap((run) => {
    const price = prices[run.step];
    return price ? [`<tr><th>${escape(run.step)}</th><td>${escape(price.provider)}</td><td>${escape(price.monthly)}</td><td>${escape(price.assumes)}</td><td><a href="${escape(price.source)}" target="_blank" rel="noopener">source</a></td></tr>`] : [];
  });
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Compare the deployment styles</title>
<style>
  body{font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:0 auto;padding:1.5rem;color:#1b1b1f;background:#fff}
  .row{display:grid;grid-template-columns:12rem 1fr 5rem;gap:.75rem;align-items:center;margin:.25rem 0}
  i{display:block;height:1rem;background:#3b5bdb;border-radius:3px}
  b{text-align:right}
  table{border-collapse:collapse;width:100%}
  th,td{border:1px solid #ccc;padding:.4rem;text-align:left;vertical-align:top}
  @media (prefers-color-scheme:dark){body{color:#eee;background:#151518}i{background:#91a7ff}a{color:#91a7ff}}
</style>
<h1>Compare the deployment styles</h1>
<p>Measured on emulators on one laptop. Shorter bars are lower numbers.</p>
${bars.join("\n")}
<h2>Monthly cost</h2>
<table><tr><th>Step</th><th>Provider</th><th>Monthly</th><th>Assumes</th><th>Source</th></tr>${costs.join("")}</table>
</html>
`;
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
  const wanted: Record<string, string> = { "results.md": markdown(runs, prices), "index.html": page(runs, prices) };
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
