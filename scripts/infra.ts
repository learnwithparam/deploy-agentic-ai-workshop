// Every deploy file is checked by its own tool: Terraform, AWS SAM, Bicep and Helm.
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { ROOT } from "./env.ts";
import { run } from "./shell.ts";

const all = readdirSync(join(ROOT, "targets"), { recursive: true }) as string[];
const files = all.filter((file) => file.endsWith(".tf") && !file.includes(".terraform"));
const folders = [...new Set(files.map((file) => join(ROOT, "targets", dirname(file))))];

for (const folder of folders) {
  await run(["terraform", "fmt", "-check", "-diff"], { cwd: folder, quiet: true });
  await run(["terraform", "init", "-backend=false", "-input=false"], { cwd: folder, quiet: true });
  await run(["terraform", "validate"], { cwd: folder, quiet: true });
}
console.log(`Terraform is formatted and valid in ${folders.length} folders.`);

const templates = all.filter((file) => file.endsWith("template.yaml"));
for (const template of templates) {
  await run(["sam", "validate", "--lint", "--region", "us-east-1", "--template-file", join(ROOT, "targets", template)], { env: { SAM_CLI_TELEMETRY: "0" }, quiet: true });
}
console.log(`AWS SAM templates pass lint: ${templates.length}.`);

// bicep prints a warning and still succeeds, so any output from lint fails the check.
const bicepFiles = all.filter((file) => file.endsWith(".bicep"));
for (const file of bicepFiles) {
  const path = join(ROOT, "targets", file);
  await run(["bicep", "build", path, "--stdout"], { quiet: true });
  const found = await run(["bicep", "lint", path], { quiet: true });
  if (found.out) throw new Error(found.out);
}
console.log(`Bicep files build and pass lint: ${bicepFiles.length}.`);

// The databases script is passed in at install time. Any text will do for a lint.
const charts = all.filter((file) => file.endsWith("Chart.yaml"));
for (const chart of charts) {
  const path = join(ROOT, "targets", dirname(chart));
  const values = ["--set", "databasesScript=check,apps.enabled=true,setup.enabled=true"];
  await run(["helm", "lint", "--strict", "--quiet", path, ...values], { quiet: true });
  await run(["helm", "template", "check", path, ...values], { quiet: true });
}
console.log(`Helm charts pass lint: ${charts.length}.`);
