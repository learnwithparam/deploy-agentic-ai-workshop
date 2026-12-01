// bun run up|verify|measure|down <step>. One step at a time.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchApp } from "./apps.ts";
import { deployTo, ROOT } from "./env.ts";
import { finishGuard, headroomProblem, readHeadroom, startGuard } from "./guard.ts";
import { bold, output, passed, red, step } from "./shell.ts";
import { type Context, FOLDERS, type StepName, STEPS, type Target } from "./target.ts";

const WORK = join(ROOT, ".dw");

export async function loadTarget(name: StepName): Promise<Target> {
  const module = await import(join(ROOT, "targets", FOLDERS[name], "target.ts"));
  return module.default;
}

function contextFor(target: Target): Context {
  // Your laptop and your cloud never share saved passwords or state.
  const work = join(WORK, deployTo() === "cloud" ? `${target.name}-cloud` : target.name);
  mkdirSync(work, { recursive: true });
  return { where: deployTo(), naive: process.env.NAIVE === "1", dir: join(ROOT, "targets", target.folder), work };
}

function asStep(name: string | undefined): StepName {
  if (name && (STEPS as readonly string[]).includes(name)) return name as StepName;
  throw new Error(`Name one step: ${STEPS.join(", ")}.`);
}

function upSecondsFile(name: string): string {
  return join(WORK, `${name}.up-seconds`);
}

function otherStepRunning(name: string): string | undefined {
  if (!existsSync(WORK)) return undefined;
  return readdirSync(WORK)
    .map((file) => file.match(/^baseline-(.+)\.json$/)?.[1])
    .find((other) => other && other !== name);
}

async function up(name: StepName) {
  const busy = otherStepRunning(name);
  if (busy) throw new Error(`"${busy}" is still up. Run bun run down ${busy} first: one step at a time.`);
  const target = await loadTarget(name);
  const context = contextFor(target);
  if (context.where === "cloud" && !target.cloud) throw new Error(`"${name}" has no real cloud deploy. It runs on emulators only.`);
  if (context.where === "local") await startGuard(name);
  for (const app of target.apps) await fetchApp(app);
  const started = Date.now();
  await target.up(context);
  const seconds = Math.round((Date.now() - started) / 1000);
  writeFileSync(upSecondsFile(name), String(seconds));
  passed(`${name} is up (${context.where}) after ${seconds} seconds. Next: bun run verify ${name}`);
}

async function verify(name: StepName) {
  const target = await loadTarget(name);
  await target.verify(contextFor(target));
  passed(`${name} verified`);
}

async function measure(name: StepName) {
  const target = await loadTarget(name);
  const context = contextFor(target);
  const found = await target.measure(context);
  if (existsSync(upSecondsFile(name))) found.deploySeconds ??= Number(readFileSync(upSecondsFile(name), "utf8"));
  // The numbers in docs/runs come from your laptop. A cloud run stays in your private folder.
  const runs = context.where === "local" ? join(ROOT, "docs", "runs") : context.work;
  mkdirSync(runs, { recursive: true });
  const record = { step: name, where: context.where, machine: `${process.platform}/${process.arch}`, ...found };
  writeFileSync(join(runs, `${name}.json`), `${JSON.stringify(record, null, 2)}\n`);
  console.log(record);
}

async function down(name: StepName) {
  const target = await loadTarget(name);
  const context = contextFor(target);
  await target.down(context);
  if (context.where !== "local") return passed(`${name} is down. Check your account for anything left`);
  await finishGuard(name);
  passed(`${name} is down and nothing is left behind`);
}

async function doctor() {
  const tools = { docker: ["docker", "version", "--format", "{{.Server.Version}}"], bun: ["bun", "--version"], terraform: ["terraform", "version"], k3d: ["k3d", "version"], kubectl: ["kubectl", "version", "--client"], orb: ["orb", "version"], sam: ["sam", "--version"], helm: ["helm", "version", "--short"], bicep: ["bicep", "--version"] };
  for (const [name, command] of Object.entries(tools)) {
    const found = await output(command, { allowFail: true }).catch(() => "");
    console.log(`${found ? "✓" : red("✗")} ${name.padEnd(10)} ${found.split("\n")[0] || "not installed"}`);
  }
  const problem = headroomProblem(await readHeadroom());
  console.log(problem ? `${red("✗")} memory     ${problem}` : "✓ memory     enough to start a step");
  for (const name of ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) console.log(`${process.env[name] ? "✓" : red("✗")} ${name}`);
}

async function clean() {
  for (const one of STEPS) {
    if (!existsSync(join(ROOT, "targets", FOLDERS[one], "target.ts"))) continue;
    step(`cleaning ${bold(one)}`);
    await down(one);
  }
}

async function main() {
  const [command, name] = process.argv.slice(2);
  if (command === "doctor") return doctor();
  if (command === "clean") return clean();
  if (command === "fetch") {
    for (const app of ["teammates", "buildcamp", "bootcamp"]) await fetchApp(app);
    return;
  }
  const commands = { up, verify, measure, down };
  const chosen = commands[command as keyof typeof commands];
  if (!chosen) throw new Error("Use doctor, fetch, up, verify, measure, down or clean.");
  await chosen(asStep(name));
}

if (import.meta.main) {
  await main().catch((error) => {
    console.error(red(error instanceof Error ? error.message : String(error)));
    process.exit(1);
  });
}
