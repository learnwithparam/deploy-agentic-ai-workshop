// bun run keys: copy model keys from another course folder into this repo's .env file.
// Give the folder to copy from: bun run keys ../agentic-ai-buildcamp
// The values stay inside this process. Only the key names are printed.
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as util from "node:util";

// Node and Bun both ship parseEnv. The type files do not list it yet.
const { parseEnv } = util as unknown as { parseEnv(text: string): Record<string, string> };

const WANTED = ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"];
const root = join(import.meta.dir, "..");
const target = join(root, ".env");

const folders = process.argv.slice(2);
if (folders.length === 0) {
  console.log("Usage: bun run keys <folder that already has the keys>");
  process.exit(1);
}

function valuesIn(path: string): Record<string, string | undefined> {
  return existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
}

const saved = valuesIn(target);
for (const folder of folders) {
  const found = valuesIn(join(resolve(folder), ".env"));
  for (const name of WANTED) {
    if (saved[name] || !found[name]) continue;
    saved[name] = found[name];
    appendFileSync(target, `${name}=${found[name]}\n`, { mode: 0o600 });
    console.log(`copied ${name} from ${folder}`);
  }
}
for (const name of WANTED) console.log(`${name}: ${saved[name] ? "set" : "missing"}`);
