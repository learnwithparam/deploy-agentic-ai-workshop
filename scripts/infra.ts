// Every deploy file is checked by its own tool: Terraform folders and AWS SAM templates.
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
