// Every Terraform folder is formatted and valid.
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { ROOT } from "./env.ts";
import { run } from "./shell.ts";

const files = (readdirSync(join(ROOT, "targets"), { recursive: true }) as string[]).filter((file) => file.endsWith(".tf") && !file.includes(".terraform"));
const folders = [...new Set(files.map((file) => join(ROOT, "targets", dirname(file))))];

for (const folder of folders) {
  await run(["terraform", "fmt", "-check", "-diff"], { cwd: folder, quiet: true });
  await run(["terraform", "init", "-backend=false", "-input=false"], { cwd: folder, quiet: true });
  await run(["terraform", "validate"], { cwd: folder, quiet: true });
}
console.log(`Terraform is formatted and valid in ${folders.length} folders.`);
