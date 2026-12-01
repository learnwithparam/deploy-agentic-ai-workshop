// The apps come from their own repos, pinned to one commit, so a lesson never drifts.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./env.ts";
import { output, run, step } from "./shell.ts";

type Lock = Record<string, { repo: string; sha: string }>;

export function lock(): Lock {
  return JSON.parse(readFileSync(join(ROOT, "apps.lock.json"), "utf8"));
}

export function appPath(name: string): string {
  return join(ROOT, "apps", name);
}

export async function fetchApp(name: string): Promise<void> {
  const entry = lock()[name];
  if (!entry) throw new Error(`apps.lock.json has no app called ${name}.`);
  const folder = appPath(name);
  if (!existsSync(join(folder, ".git"))) {
    step(`fetching ${name}`);
    await run(["git", "clone", "--filter=blob:none", "--no-checkout", entry.repo, folder], { quiet: true });
  }
  const head = await output(["git", "-C", folder, "rev-parse", "HEAD"], { allowFail: true });
  const files = await output(["git", "-C", folder, "ls-files"], { allowFail: true });
  if (head !== entry.sha || !files) await run(["git", "-C", folder, "checkout", "--force", entry.sha], { quiet: true });
}
