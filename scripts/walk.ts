// bun run walk <step>. The whole lesson in one go: the broken way first, then the fixed way.
// It fails if the broken way passes, so a check that stops catching anything is noticed.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { loadTarget } from "./dw.ts";
import { ROOT } from "./env.ts";
import { bold, output, passed, red, run, yellow } from "./shell.ts";
import { type StepName, STEPS } from "./target.ts";

async function runStep(command: string, step: StepName, naive = false): Promise<boolean> {
  console.log(`\n${bold(yellow("$"))} ${bold(`${naive ? "NAIVE=1 " : ""}bun run ${command} ${step}`)}`);
  const child = Bun.spawn(["bun", "scripts/dw.ts", command, step], {
    cwd: ROOT,
    env: { ...process.env, NAIVE: naive ? "1" : "" },
    stdout: "inherit",
    stderr: "inherit",
  });
  return (await child.exited) === 0;
}

async function must(command: string, step: StepName) {
  if (!(await runStep(command, step))) throw new Error(`"${command} ${step}" failed.`);
}

// The broken way must deploy and then be rejected. An "up" that fails proves nothing:
// it also fails when your laptop is out of memory or the network is down.
export async function proveBroken(step: StepName, runner: typeof runStep): Promise<void> {
  if (!(await runner("up", step, true))) throw new Error(`The broken way of "${step}" did not deploy, so nothing is proven. Read the error above.`);
  if (await runner("verify", step, true)) throw new Error(`The broken way passed verify. The check no longer catches the failure in "${step}".`);
}

async function screenshots(step: StepName) {
  const target = await loadTarget(step);
  if (!target.shots) return;
  const dir = join(ROOT, "docs", "shots");
  mkdirSync(dir, { recursive: true });
  const shots = await target.shots({ where: "local", naive: false, dir: join(ROOT, "targets", target.folder), work: join(ROOT, ".dw", target.name) });
  for (const shot of shots) {
    const config = shot.config ? [`--config=${shot.config}`] : [];
    // A signed-in page opens empty first, so the person is signed in before it is asked for.
    await output(["playwright-cli", "open", ...(shot.signedIn ? [] : [shot.url]), ...config]);
    await output(["playwright-cli", "resize", "1100", "760"]);
    if (shot.signedIn) {
      await output(["playwright-cli", "state-load", shot.signedIn]);
      await output(["playwright-cli", "goto", shot.url]);
    }
    // A page served by functions that start from cold needs longer to draw.
    await Bun.sleep(shot.signedIn ? 12_000 : 2500);
    await run(["playwright-cli", "screenshot", `--filename=${join(dir, `${step}-${shot.name}.png`)}`], { quiet: true });
    await output(["playwright-cli", "close"]);
  }
}

async function walk(step: StepName) {
  try {
    await proveBroken(step, runStep);
    await must("down", step);
    await must("up", step);
    await must("verify", step);
    if (process.env.SHOTS === "1") await screenshots(step);
    await must("measure", step);
  } finally {
    await must("down", step);
  }
  passed(`${step}: the broken way fails, the fixed way passes, and your laptop is clean`);
}

if (import.meta.main) {
  const step = process.argv[2] as StepName;
  if (!STEPS.includes(step)) {
    console.error(red(`Name one step: ${STEPS.join(", ")}.`));
    process.exit(1);
  }
  await walk(step).catch((error) => {
    console.error(red(error.message));
    process.exit(1);
  });
}
