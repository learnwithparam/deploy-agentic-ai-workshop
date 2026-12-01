// Step 4: containers that run on demand, with events pushed to them.
// Local: floci-gcp plays Cloud Run, Pub/Sub and Firestore. Terraform describes both places.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appPath } from "../../scripts/apps.ts";
import { need } from "../../scripts/env.ts";
import { imageSizeMb, timings, toMb } from "../../scripts/load.ts";
import { expect, output, run, step, waitFor } from "../../scripts/shell.ts";
import type { Context, Target } from "../../scripts/target.ts";

const LABEL = "dw.step=serverless-container";
const FLOCI = "http://localhost:4588";
const PROJECT = "floci-local";
const SERVICES = `${FLOCI}/run/v2/projects/${PROJECT}/locations/us-east1/services`;
const AGENT = `${SERVICES}/dw-expense-agent`;
const PAGE = `${SERVICES}/dw-expense-page`;
const TRIGGER = "/apps/expense_agent/trigger/pubsub";
const IMAGES = ["dw-expense-agent:local", "dw-expense-agent:app", "dw-expense-page:local"];
// floci names the containers it starts for Cloud Run like this.
const STARTED = "name=floci-gcp-cloudrun-dw-";

const infra = (context: Context) => join(context.dir, "infra");
const tokenFile = (context: Context) => join(context.work, "trigger-token");
const releaseFile = (context: Context) => join(context.work, "release");
const compose = (context: Context, ...args: string[]) => ["docker", "compose", "-f", join(context.dir, "compose.yml"), ...args];

function token(context: Context): string {
  if (!existsSync(tokenFile(context))) writeFileSync(tokenFile(context), crypto.randomUUID(), { mode: 0o600 });
  return readFileSync(tokenFile(context), "utf8");
}

// Keys reach Terraform through its environment, never on the command line.
async function terraform(context: Context, release: number): Promise<void> {
  const env = { TF_VAR_anthropic_api_key: need("ANTHROPIC_API_KEY"), TF_VAR_trigger_token: token(context) };
  const values = ["-var-file=local.tfvars", `-var=release=${release}`, `-var=sessions_in_firestore=${!context.naive}`];
  await run(["terraform", "apply", "-auto-approve", "-input=false", "-no-color", `-state=${join(context.work, "terraform.tfstate")}`, ...values], { cwd: infra(context), env, quiet: true });
}

async function build(context: Context): Promise<void> {
  const app = join(appPath("bootcamp"), "ambient-expense-agent");
  const tag = (name: string, from: string[]) => run(["docker", "build", "--label", LABEL, "--tag", name, ...from], { quiet: true });
  step("building the two images");
  await tag("dw-expense-agent:app", [app]);
  await tag("dw-expense-page:local", ["--file", join(app, "frontend", "Dockerfile"), app]);
  // The broken way ships the app as it is. The fixed way adds a start file that stores sessions.
  if (context.naive) await run(["docker", "tag", "dw-expense-agent:app", "dw-expense-agent:local"]);
  else await tag("dw-expense-agent:local", [context.dir]);
}

async function ready(): Promise<void> {
  await waitFor(`${AGENT}/list-apps`, 240);
  await waitFor(`${PAGE}/approval`, 240);
}

async function publish(amount: number, description: string): Promise<string> {
  const submitter = `priya+${Date.now() % 1_000_000}@example.com`;
  const expense = { amount, submitter, category: amount >= 100 ? "travel" : "meals", description, date: new Date().toISOString().slice(0, 10) };
  const data = Buffer.from(JSON.stringify(expense)).toString("base64");
  const response = await fetch(`${FLOCI}/v1/projects/${PROJECT}/topics/dw-expense-reports:publish`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ data }] }),
    signal: AbortSignal.timeout(30_000),
    keepalive: false,
  });
  if (!response.ok) throw new Error(`Pub/Sub refused the expense (status ${response.status}).`);
  return submitter;
}

type Waiting = { user_id: string; session_id: string; interrupt_id: string; payload: { submitter: string } };

async function json<Found>(url: string, init: RequestInit = {}): Promise<Found> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000), ...init, keepalive: false });
  if (!response.ok) throw new Error(`${url} answered ${response.status}.`);
  return (await response.json()) as Found;
}

async function waiting(submitter: string): Promise<Waiting | undefined> {
  const items = await json<Waiting[]>(`${PAGE}/pending-approvals`);
  return items.find((item) => item.payload.submitter === submitter);
}

async function until<Found>(what: string, probe: () => Promise<Found | undefined>, seconds = 180): Promise<Found> {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    const found = await probe().catch(() => undefined);
    if (found) return found;
    await Bun.sleep(2000);
  }
  throw new Error(`Timed out waiting for ${what}.`);
}

// An expense under 100 is approved by code. The session records it.
async function approvedByCode(submitter: string): Promise<true | undefined> {
  const sessions = `${AGENT}/apps/expense_agent/users/dw-expense-push/sessions`;
  for (const { id } of await json<{ id: string }[]>(sessions)) {
    const session = await json<{ events?: { output?: { submitter?: string; status?: string } }[] }>(`${sessions}/${id}`);
    if (session.events?.some((event) => event.output?.submitter === submitter && event.output.status === "approved")) return true;
  }
  return undefined;
}

async function approve(item: Waiting): Promise<string> {
  const answer = { id: item.interrupt_id, name: "adk_request_input", response: { result: JSON.stringify({ decision: "approve" }) } };
  const body = { appName: "expense_agent", userId: item.user_id, sessionId: item.session_id, newMessage: { role: "user", parts: [{ functionResponse: answer }] } };
  const events = await json<{ output?: { status?: string } }[]>(`${PAGE}/approve`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return events.at(-1)?.output?.status ?? "no status";
}

// A new release: the platform replaces the running container with a new one.
async function release(context: Context): Promise<void> {
  const next = Number(existsSync(releaseFile(context)) ? readFileSync(releaseFile(context), "utf8") : "1") + 1;
  writeFileSync(releaseFile(context), String(next));
  await terraform(context, next);
  await ready();
}

const started = async () => (await output(["docker", "ps", "--all", "--quiet", "--filter", STARTED])).split("\n").filter(Boolean);

const target: Target = {
  name: "serverless-container",
  folder: "04-serverless-container",
  apps: ["bootcamp"],
  cloud: false,

  async up(context) {
    await build(context);
    step("starting floci-gcp, a Google Cloud on your laptop");
    await run(compose(context, "up", "--detach"), { quiet: true });
    await waitFor(`${FLOCI}/v1/projects/${PROJECT}/topics`, 120, () => true);
    step("terraform apply: two Cloud Run services, two topics and a push subscription");
    await run(["terraform", "init", "-input=false", "-no-color"], { cwd: infra(context), quiet: true });
    writeFileSync(releaseFile(context), "1");
    await terraform(context, 1);
    await ready();
  },

  async verify(context) {
    const refused = await fetch(`${AGENT}${TRIGGER}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(30_000), keepalive: false });
    expect(refused.status === 401, `an event with no token is refused (status ${refused.status})`);

    const small = await publish(40, "Team lunch");
    await until("the small expense to be approved", () => approvedByCode(small));
    expect(!(await waiting(small)), "an expense of 40 is approved by code, with no person");

    const large = await publish(250, "Train to the client office");
    const item = await until("the large expense to reach the approval page", () => waiting(large));
    expect(item, "an expense of 250 pauses and waits for a person");

    step("shipping a new release, so the platform replaces the container");
    await release(context);
    const kept = await until("the waiting expense", () => waiting(large), 30).catch(() => undefined);
    expect(kept, "the waiting expense is still there after the new release");
    expect((await approve(kept)) === "approved", "a person approves it, and the paused run finishes");
    expect(!(await waiting(large)), "the approval list is clear again");
  },

  async shots() {
    // Leave one expense waiting, so the picture shows something to approve.
    const submitter = await publish(1450, "Conference flights, booked late");
    await until("the expense to reach the approval page", () => waiting(submitter));
    return [{ name: "approval", url: `${PAGE}/approval` }];
  },

  async measure(context) {
    const found = await timings(`${PAGE}/pending-approvals`, 50);
    const begun = Date.now();
    await release(context);
    const coldStartMs = Date.now() - begun;
    const names = (await output(["docker", "ps", "--format", "{{.Names}}", "--filter", STARTED])).split("\n").filter(Boolean);
    const floci = (await output(["docker", "ps", "--format", "{{.Names}}", "--filter", `label=${LABEL}`])).split("\n").filter(Boolean);
    const rows = await output(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", ...names, ...floci]);
    const idleMemoryMb = Math.round(rows.split("\n").reduce((sum, row) => sum + toMb(row.split("/")[0].trim()), 0));
    return {
      ...found,
      coldStartMs,
      idleMemoryMb,
      imageSizeMb: await imageSizeMb("dw-expense-agent:local"),
      notes: ["Times are for the approval list, which reads the stored sessions.", "Cold start is the time to ship a new release and get an answer.", "Memory is the two services and floci-gcp on your laptop."],
    };
  },

  async down(context) {
    // floci keeps its state in memory, so removing the containers removes everything it made.
    const containers = await started();
    if (containers.length) await run(["docker", "rm", "--force", "--volumes", ...containers], { quiet: true });
    await run(compose(context, "down", "--volumes", "--remove-orphans"), { quiet: true, allowFail: true });
    for (const image of IMAGES) if (await output(["docker", "images", "--quiet", image])) await run(["docker", "image", "rm", "--force", image], { quiet: true });
    for (const file of ["terraform.tfstate", "terraform.tfstate.backup"]) await run(["rm", "-f", join(context.work, file)], { quiet: true });
  },
};

export default target;
