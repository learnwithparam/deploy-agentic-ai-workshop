// Step 5: functions and a queue. The page answers at once and another function does the slow work.
// Local: floci plays Lambda and SQS. The same SAM template describes your AWS account.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { need } from "../../scripts/env.ts";
import { imageSizeMb, memoryMb, timings } from "../../scripts/load.ts";
import { remoteQuery } from "../../scripts/psql.ts";
import { expect, output, run, step, waitFor } from "../../scripts/shell.ts";
import type { Context, Target } from "../../scripts/target.ts";
import { place, STACK, stackAddress } from "./place.ts";

const LABEL = "dw.step=functions-queue";
const FLOCI = "http://localhost:4566";
const NETWORK = "dw-functions-queue";
const EMAIL = "lead@example.com";

const compose = (context: Context, ...args: string[]) => ["docker", "compose", "-f", join(context.dir, "compose.yml"), ...args];
const stateFile = (context: Context) => join(context.work, "address");
const passwordFile = (context: Context) => join(context.work, "password");
const browserFile = (context: Context) => join(context.work, "browser.json");
const configFile = (context: Context) => join(context.work, "samconfig.toml");

function saved(file: string, make: () => string): string {
  if (!existsSync(file)) writeFileSync(file, make(), { mode: 0o600 });
  return readFileSync(file, "utf8");
}

// The keys go into a private file that sam reads, never onto a command line.
function samConfig(context: Context, authHosts: string): string {
  const values: Record<string, string> = {
    ImageUri: place().image,
    SendToQueue: context.naive ? "no" : "yes",
    AuthHosts: authHosts,
    AuthProtocol: place().cloud ? "https" : "http",
    DatabaseUrl: place().database,
    AuthSecret: saved(join(context.work, "auth-secret"), () => crypto.randomUUID() + crypto.randomUUID()),
    OpenRouterKey: need("OPENROUTER_API_KEY"),
  };
  const overrides = Object.entries(values).map(([name, value]) => `${name}=\\"${value}\\"`).join(" ");
  const lines = ["version = 0.1", "[default.deploy.parameters]", `parameter_overrides = "${overrides}"`, ""];
  writeFileSync(configFile(context), lines.join("\n"), { mode: 0o600 });
  return configFile(context);
}

// floci speaks the AWS API. This helper is all the checks need from it.
async function aws(service: string, init: { target?: string; body: string }): Promise<string> {
  const response = await fetch(FLOCI, {
    method: "POST",
    headers: {
      authorization: `AWS4-HMAC-SHA256 Credential=test/20260101/us-east-1/${service}/aws4_request, SignedHeaders=host, Signature=0`,
      "content-type": init.target ? "application/x-amz-json-1.0" : "application/x-www-form-urlencoded",
      ...(init.target ? { "x-amz-target": init.target } : {}),
    },
    body: init.body,
    signal: AbortSignal.timeout(30_000),
    keepalive: false,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`floci answered ${response.status} for ${service}: ${text.slice(0, 300)}`);
  return text;
}

async function address(): Promise<string> {
  if (place().cloud) return stackAddress();
  const stacks = await aws("cloudformation", { body: `Action=DescribeStacks&Version=2010-05-15&StackName=${STACK}` });
  const found = stacks.match(/<OutputValue>(http[^<]+)<\/OutputValue>/)?.[1];
  if (!found) throw new Error("The stack has no web address.");
  // Inside Docker the address ends in .floci. Your laptop reaches the same thing through .localhost.
  return found.replace(".floci:", ".localhost:").replace(/\/$/, "");
}

const site = (context: Context) => readFileSync(stateFile(context), "utf8");

async function query(sql: string): Promise<string> {
  const { cloud, database } = place();
  if (cloud) return remoteQuery(database, sql, LABEL);
  const db = await output(["docker", "ps", "--quiet", "--filter", `label=${LABEL}`, "--filter", "label=com.docker.compose.service=db"]);
  return output(["docker", "exec", db, "psql", "--username", "dw", "--dbname", "dw", "--tuples-only", "--no-align", "--command", sql]);
}

async function deploy(context: Context, authHosts: string): Promise<void> {
  const { cloud, region, image, tools } = place();
  const command = ["sam", "deploy", "--template-file", join(context.dir, "template.yaml"), "--config-file", samConfig(context, authHosts), "--stack-name", STACK, "--region", region];
  // On AWS, SAM keeps the template in a bucket it makes for you.
  if (cloud) command.push("--resolve-s3", "--no-fail-on-empty-changeset");
  await run([...command, "--capabilities", "CAPABILITY_IAM", "--image-repository", image.split(":")[0], "--no-confirm-changeset", "--no-progressbar"], { env: tools, quiet: true, cwd: context.work });
}

async function request(url: string, cookie: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("origin", new URL(url).origin);
  if (cookie) headers.set("cookie", cookie);
  return fetch(url, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(90_000), keepalive: false });
}

// Creates the sales lead on the first call and signs in on later ones.
async function signIn(context: Context): Promise<string> {
  const url = site(context);
  const password = saved(passwordFile(context), () => crypto.randomUUID());
  const send = (path: string, body: object) => request(`${url}/api/auth/${path}`, "", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  let response = await send("sign-in/email", { email: EMAIL, password });
  if (!response.ok) response = await send("sign-up/email", { email: EMAIL, password, name: "Sam Lead" });
  if (!response.ok) throw new Error(`Sign-in failed with status ${response.status}: ${(await response.text()).slice(0, 200)}`);
  const cookie = response.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
  await query(`insert into research_agent.members (user_id, role) select id, 'lead' from "user" where email = '${EMAIL}' on conflict do nothing`);
  return cookie;
}

const unescape = (text: string) => text.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

// Sends the "Add accounts" form the way a browser with no JavaScript would.
async function addCompany(context: Context, cookie: string, company: string): Promise<number> {
  const url = `${site(context)}/accounts`;
  const page = await request(url, cookie);
  const html = await page.text();
  const form = html.match(/<form[^>]*class="add-accounts"[\s\S]*?<\/form>/)?.[0];
  if (!form) throw new Error(`No "Add accounts" form on the page (status ${page.status}).`);
  const data = new FormData();
  for (const [input] of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = input.match(/name="([^"]*)"/)?.[1];
    if (name) data.append(name, unescape(input.match(/value="([^"]*)"/)?.[1] ?? ""));
  }
  data.append("companies", company);
  const response = await request(url, cookie, { method: "POST", body: data });
  await response.arrayBuffer();
  return response.status;
}

type Report = { status: string; step: string };

async function report(company: string): Promise<Report | undefined> {
  const row = await query(`select status, coalesce(step, '') from research_agent.reports where company = '${company}' order by created_at desc limit 1`);
  if (!row) return undefined;
  const [status = "", at = ""] = row.split("|");
  return { status, step: at };
}

async function finished(company: string, seconds: number): Promise<Report | undefined> {
  const deadline = Date.now() + seconds * 1000;
  let found = await report(company);
  while (Date.now() < deadline && found?.status === "running") {
    await Bun.sleep(5000);
    found = await report(company);
  }
  return found;
}

const functions = async () => (await output(["docker", "ps", "--all", "--quiet", "--filter", "name=floci-dw-research"])).split("\n").filter(Boolean);

const target: Target = {
  name: "functions-queue",
  folder: "05-functions-queue",
  apps: [],
  cloud: true,

  async up(context) {
    const { cloud, image, database } = place();
    step("building one image for both functions");
    // Lambda wants one plain image for its own processor.
    const platform = cloud ? ["--platform", "linux/amd64", "--provenance=false"] : [];
    await run(["docker", "build", ...platform, "--label", LABEL, "--tag", image, context.dir], { quiet: true });
    const tables = { DW_IMAGE: image, DW_DATABASE_URL: database };
    if (cloud) {
      step("pushing the image to your registry and creating the tables in your database");
      await run(["docker", "push", image], { quiet: true });
      await run(compose(context, "run", "--rm", "--no-deps", "migrate"), { env: tables, quiet: true });
      step("sam deploy: a web function, a queue and a worker function");
      // The app trusts only its own address, which AWS picks on the first deploy.
      await deploy(context, "not-known-yet.invalid");
      const made = await address();
      await deploy(context, new URL(made).host);
      writeFileSync(stateFile(context), made);
    } else {
      step("starting floci, an AWS on your laptop, and a database");
      await run(compose(context, "up", "--detach", "--wait", "db", "floci"), { quiet: true });
      await run(compose(context, "run", "--rm", "migrate"), { env: tables, quiet: true });
      await waitFor(`${FLOCI}/_floci/health`, 120);
      step("sam deploy: a web function, a queue and a worker function");
      await deploy(context, `*.lambda-url.us-east-1.localhost:4566`);
      writeFileSync(stateFile(context), await address());
    }
    // The first call starts a new function, which takes longer than the rest.
    await waitFor(`${site(context)}/sign-in`, 180);
  },

  async verify(context) {
    const url = site(context);
    const anonymous = await request(`${url}/accounts`, "");
    expect(anonymous.status === 307, `a visitor who is not signed in is sent away (status ${anonymous.status})`);
    const cookie = await signIn(context);
    expect(cookie, "the sales lead signs in on the function's address");

    const company = "posthog.com";
    const status = await addCompany(context, cookie, company);
    expect(status === 200, `the page takes a company and answers at once (status ${status})`);
    expect(await report(company), "a row for the company is saved");

    step("waiting for the research, which takes a few minutes");
    const done = await finished(company, 360);
    expect(done?.status === "done", `the research finishes after the page has answered (status ${done?.status}, step "${done?.step}")`);
    if (place().cloud) return;
    const queue = JSON.stringify({ QueueUrl: `${FLOCI}/000000000000/dw-research-dead`, AttributeNames: ["ApproximateNumberOfMessages"] });
    const dead = await aws("sqs", { target: "AmazonSQS.GetQueueAttributes", body: queue });
    expect(/"ApproximateNumberOfMessages"\s*:\s*"0"/.test(dead), "no message ended up in the dead letter queue");
  },

  async shots(context) {
    const cookie = await signIn(context);
    const url = new URL(site(context));
    const cookies = cookie.split("; ").map((pair) => {
      const at = pair.indexOf("=");
      return { name: pair.slice(0, at), value: pair.slice(at + 1), domain: url.hostname, path: "/", expires: -1, httpOnly: true, secure: url.protocol === "https:", sameSite: "Lax" };
    });
    writeFileSync(browserFile(context), JSON.stringify({ cookies, origins: [] }), { mode: 0o600 });
    return [{ name: "accounts", url: `${url.origin}/accounts`, signedIn: browserFile(context) }];
  },

  async measure(context) {
    const url = `${site(context)}/sign-in`;
    const started = Date.now();
    await waitFor(url, 180);
    const coldStartMs = Date.now() - started;
    const found = await timings(url, 20);
    const shared = { ...found, coldStartMs, imageSizeMb: await imageSizeMb(place().image) };
    if (place().cloud) return { ...shared, notes: ["Times are for the sign-in page."] };
    return {
      ...shared,
      idleMemoryMb: await memoryMb("functions-queue"),
      notes: ["Times are for the sign-in page.", "Locally every call starts a new container, so each time includes a start.", "Memory is floci and the database. No function runs while idle."],
    };
  },

  async down(context) {
    const { cloud, region, tools } = place();
    if (cloud && existsSync(configFile(context))) {
      step("sam delete: removing the stack from your account. Your database and registry stay");
      await run(["sam", "delete", "--stack-name", STACK, "--region", region, "--no-prompts"], { env: tools, quiet: true, cwd: context.work });
    }
    const started = cloud ? [] : await functions();
    if (started.length) await run(["docker", "rm", "--force", "--volumes", ...started], { quiet: true });
    await run(compose(context, "--profile", "tools", "down", "--volumes", "--remove-orphans"), { quiet: true, allowFail: true });
    const images = (await output(["docker", "images", "--format", "{{.Repository}}:{{.Tag}}", "--filter", `label=${LABEL}`])).split("\n").filter((name) => name && !name.includes("<none>"));
    for (const image of images) await run(["docker", "image", "rm", "--force", image], { quiet: true });
    if (await output(["docker", "network", "ls", "--quiet", "--filter", `name=^${NETWORK}$`])) await run(["docker", "network", "rm", NETWORK], { quiet: true, allowFail: true });
    for (const file of [stateFile(context), passwordFile(context), browserFile(context), configFile(context)]) await run(["rm", "-f", file], { quiet: true });
  },
};

export default target;
