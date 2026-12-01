// bun run record <step>. Records the walk as a terminal cast and takes the screenshots.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./env.ts";

const step = process.argv[2];
const casts = join(ROOT, "docs", "casts");
mkdirSync(casts, { recursive: true });
const child = Bun.spawn(["asciinema", "rec", "--headless", "--return", "--overwrite", "--window-size", "70x22", "-i", "2", "-c", `bun scripts/walk.ts ${step}`, join(casts, `${step}.cast`)], {
  cwd: ROOT,
  env: { ...process.env, SHOTS: "1" },
  stdout: "inherit",
  stderr: "inherit",
});
process.exit(await child.exited);
