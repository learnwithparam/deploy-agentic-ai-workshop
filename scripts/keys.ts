// bun run keys: make your .env file if you have none, and say which model keys it holds.
// If another folder on your machine already has the keys, name it: bun run keys ../some-course
// The values stay inside this process. Only the key names are printed.
import { appendFileSync, chmodSync, copyFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as util from "node:util";

// Node and Bun both ship parseEnv. The type files do not list it yet.
const { parseEnv } = util as unknown as { parseEnv(text: string): Record<string, string> };

const WANTED = ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"];
const root = join(import.meta.dir, "..");
const target = join(root, ".env");

function valuesIn(path: string): Record<string, string | undefined> {
  return existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
}

if (!existsSync(target)) {
  copyFileSync(join(root, ".env.example"), target);
  chmodSync(target, 0o600);
  console.log("made your .env file from the example");
}

const saved = valuesIn(target);
for (const folder of process.argv.slice(2)) {
  const found = valuesIn(join(resolve(folder), ".env"));
  for (const name of WANTED) {
    if (saved[name] || !found[name]) continue;
    saved[name] = found[name];
    appendFileSync(target, `\n${name}=${found[name]}\n`);
    console.log(`copied ${name} from ${folder}`);
  }
}
for (const name of WANTED) console.log(`${name}: ${saved[name] ? "set" : "missing, add it to your .env file"}`);
