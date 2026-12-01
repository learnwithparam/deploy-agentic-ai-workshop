// Rules for every tracked file: no pretend services, no long dashes, no real-looking keys.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./env.ts";
import { output } from "./shell.ts";

const RULES: { what: string; pattern: RegExp }[] = [
  // The emulators are real programs. A stand-in written by us would prove nothing.
  { what: "pretend service (steps run against real programs)", pattern: /\b(mock(ed|s|ing)?|stubb?(ed|s)?)\b/i },
  { what: "long dash", pattern: /[–—]/ },
  { what: "something that looks like a real key", pattern: /\b(sk-ant-api\d\d-[\w-]{20,}|sk-or-v1-[0-9a-f]{32,}|rnd_[A-Za-z0-9]{24,})/ },
];

export function problemsIn(file: string, text: string): string[] {
  return text.split("\n").flatMap((line, index) => RULES.filter((rule) => rule.pattern.test(line)).map((rule) => `${file}:${index + 1}: ${rule.what}`));
}

if (import.meta.main) {
  const files = (await output(["git", "ls-files", "--cached", "--others", "--exclude-standard"])).split("\n");
  const checked = files.filter((file) => /\.(ts|tsx|md|json|jsonc|ya?ml|tf|tfvars|toml|html|py|sh|Dockerfile)$|Dockerfile$/.test(file) && !/^scripts\/check-repo|^bun\.lock/.test(file));
  const problems = checked.flatMap((file) => {
    const path = join(ROOT, file);
    // A file that is deleted but not yet committed is still listed.
    return Bun.file(path).size > 0 ? problemsIn(file, readFileSync(path, "utf8")) : [];
  });
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
  console.log(`Repo rules hold in ${checked.length} files.`);
}
