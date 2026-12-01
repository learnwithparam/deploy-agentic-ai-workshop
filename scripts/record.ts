// bun run record <step>. Records the walk as a terminal cast, takes the screenshots and draws the
// animation the lesson plays. Add --gif to only redraw the animation from the saved cast.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./env.ts";

const step = process.argv[2];
const casts = join(ROOT, "docs", "casts");
mkdirSync(casts, { recursive: true });
const cast = join(casts, `${step}.cast`);

async function finish(command: string[], env = process.env): Promise<void> {
  const code = await Bun.spawn(command, { cwd: ROOT, env, stdout: "inherit", stderr: "inherit" }).exited;
  if (code !== 0) process.exit(code);
}

if (!process.argv.includes("--gif")) {
  const rec = ["asciinema", "rec", "--headless", "--return", "--overwrite", "--window-size", "70x22", "-i", "2", "-c", `bun scripts/walk.ts ${step}`, cast];
  await finish(rec, { ...process.env, SHOTS: "1" });
}
// GitHub shows a GIF on the page but cannot play a cast.
await finish(["agg", "--quiet", "--idle-time-limit", "2", "--last-frame-duration", "5", "--font-size", "16", cast, join(casts, `${step}.gif`)]);
