// Step 2: a platform you hand one file to. Coolify keeps the secrets, runs the stack and checks its health.
// Local: Coolify itself, installed in an OrbStack Linux machine. Cloud: any Coolify you point at.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { need, setting } from "../../scripts/env.ts";
import { timings, toMb } from "../../scripts/load.ts";
import { expect, output, run, step, waitFor } from "../../scripts/shell.ts";
import type { Context, Target } from "../../scripts/target.ts";
import { composeFor } from "./compose.ts";
import { call, type Coolify, dashboardPage, deployService, findService } from "./coolify.ts";

const MACHINE = "dw-paas";
// The app's sign-in accepts this port on localhost.
const PORT = 3102;
// Not "localhost": Coolify sends live updates over IPv4 only, and "localhost" tries IPv6 first.
const DASHBOARD = "http://127.0.0.1:8000";
// The registry inside the machine.
const LOCAL_IMAGE = "127.0.0.1:5055/dw-paas-web:local";

const local = (context: Context) => context.where === "local";
const tokenFile = (context: Context) => join(context.work, "coolify-token");
const site = (context: Context) => (local(context) ? `http://localhost:${PORT}` : need("PAAS_SITE_URL").replace(/\/$/, ""));
const image = (context: Context) => (local(context) ? LOCAL_IMAGE : need("PAAS_IMAGE"));

function coolify(context: Context): Coolify {
  if (!local(context)) return { url: need("COOLIFY_URL").replace(/\/$/, ""), token: need("COOLIFY_TOKEN") };
  return { url: DASHBOARD, token: readFileSync(tokenFile(context), "utf8").trim() };
}

// Runs a shell script on the machine as root. The script goes in on standard input.
async function onServer(script: string): Promise<string> {
  const command = ["orb", "-m", MACHINE, "-u", "root", "bash", "-c", 'eval "$(cat)"'];
  return (await run(command, { input: `set -euo pipefail\n${script}`, quiet: true })).out;
}

// A password made once and kept on your laptop, so a second deploy can still open the database.
function kept(context: Context, name: string): string {
  const file = join(context.work, name);
  if (!existsSync(file)) writeFileSync(file, crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", ""), { mode: 0o600 });
  return readFileSync(file, "utf8");
}

async function createServer(context: Context): Promise<void> {
  for (const port of [8000, PORT]) {
    const taken = await output(["lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN"], { allowFail: true });
    if (taken) throw new Error(`Port ${port} on your laptop is in use. Stop what uses it, then try again.\n${taken}`);
  }
  step("creating the server (an Ubuntu machine)");
  await run(["orb", "create", "ubuntu:noble", MACHINE], { quiet: true });
  step("installing Coolify on it (about five minutes)");
  await onServer(readFileSync(join(context.dir, "server", "install-coolify.sh"), "utf8"));
  step("switching the API on and making a token");
  await onServer(readFileSync(join(context.dir, "server", "api-token.sh"), "utf8"));
  writeFileSync(tokenFile(context), await onServer("cat /root/dw/token"), { mode: 0o600 });
}

async function publish(context: Context): Promise<void> {
  step("building the image and pushing it to the registry");
  const build = ["build", "--quiet", "--label", "dw.step=paas", "--tag", image(context)];
  if (local(context)) {
    await onServer(`docker ${build.join(" ")} '${context.dir}' >/dev/null && docker push --quiet ${LOCAL_IMAGE} >/dev/null`);
    return;
  }
  await run(["docker", ...build, "--platform", setting("PAAS_PLATFORM", "linux/amd64"), context.dir], { quiet: true });
  await run(["docker", "push", "--quiet", image(context)], { quiet: true });
}

async function deploy(context: Context): Promise<void> {
  step(context.naive ? "deploying with no release step" : "deploying: release step first, then the web service");
  const compose = composeFor(readFileSync(join(context.dir, "compose.yml"), "utf8"), context.naive);
  const variables = {
    IMAGE: image(context),
    WEB_PORT: String(PORT),
    PUBLIC_URL: site(context),
    DB_PASSWORD: kept(context, "database-password"),
    BETTER_AUTH_SECRET: kept(context, "auth-secret"),
    ANTHROPIC_API_KEY: need("ANTHROPIC_API_KEY"),
    OPENROUTER_API_KEY: need("OPENROUTER_API_KEY"),
  };
  await deployService(coolify(context), compose, variables, setting("COOLIFY_SERVER_UUID"));
  // Any answer will do here. verify decides whether it is a good one.
  await waitFor(site(context), 600, () => true);
}

async function ask(url: string, text: string): Promise<{ status: number; body: string }> {
  const message = { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] };
  const response = await fetch(`${url}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ conversationId: crypto.randomUUID(), message, page: "/" }),
    signal: AbortSignal.timeout(120_000),
    keepalive: false,
  });
  return { status: response.status, body: await response.text() };
}

// The reply arrives as a stream of small events. This puts the words back together.
export function replyText(stream: string): string {
  const events = stream.split("\n").filter((line) => line.startsWith("data: {"));
  return events.map((line) => JSON.parse(line.slice(6)) as { type: string; delta?: string }).map((event) => (event.type === "text-delta" ? event.delta : "")).join("");
}

// Containers Coolify started for us are named web-<id> and db-<id>.
async function containers(context: Context): Promise<{ web: string; db: string }> {
  const service = await findService(coolify(context));
  if (!service) throw new Error("Coolify has no service of ours. Run bun run up paas first.");
  return { web: `web-${service.uuid}`, db: `db-${service.uuid}` };
}

async function memoryOf(filter: string): Promise<number> {
  const rows = await onServer(`docker stats --no-stream --format '{{.Name}} {{.MemUsage}}'`);
  const matching = rows.split("\n").filter((row) => new RegExp(filter).test(row.split(" ")[0]));
  return Math.round(matching.reduce((sum, row) => sum + toMb(row.split(" ")[1]), 0));
}

// Signs in to the dashboard and saves the browser's cookies, so the screenshot shows your service.
async function signInToDashboard(context: Context): Promise<string> {
  const jar = new Map<string, string>();
  const visit = async (path: string, init: RequestInit = {}) => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await fetch(`${DASHBOARD}${path}`, { ...init, redirect: "manual", keepalive: false, signal: AbortSignal.timeout(30_000), headers: { ...init.headers, cookie } });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    return response;
  };
  const form = await (await visit("/login")).text();
  const token = form.match(/name="_token"[^>]*value="([^"]+)"/)?.[1] ?? form.match(/name="csrf-token" content="([^"]+)"/)?.[1];
  if (!token) throw new Error("The Coolify sign-in page changed: no form token found.");
  const body = new URLSearchParams({ _token: token, email: "dw@example.com", password: await onServer("cat /root/dw/admin-password") });
  const answer = await visit("/login", { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } });
  if (answer.headers.get("location")?.endsWith("/login") !== false) throw new Error("Coolify did not accept the sign-in.");
  const cookies = [...jar].map(([name, value]) => ({ name, value, domain: "127.0.0.1", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }));
  const file = join(context.work, "browser.json");
  writeFileSync(file, JSON.stringify({ cookies, origins: [] }), { mode: 0o600 });
  return file;
}

const target: Target = {
  name: "paas",
  folder: "02-paas",
  apps: [],
  cloud: true,

  async up(context) {
    if (local(context)) await createServer(context);
    await publish(context);
    await deploy(context);
  },

  async verify(context) {
    const url = site(context);
    const page = await fetch(url, { signal: AbortSignal.timeout(30_000), keepalive: false });
    expect(page.status === 200, `the courses page loads (status ${page.status})`);
    const courses = new Set([...(await page.text()).matchAll(/href="(https:\/\/www\.learnwithparam\.com\/courses\/[^"]+)"/g)].map((found) => found[1]));
    expect(courses.size >= 3, `the page lists ${courses.size} courses from the database`);

    if (local(context)) {
      // Visitors use your public name. Health checks use an address of their own. Both must work.
      const named = await fetch(url, { headers: { host: "assistant.example.com" }, signal: AbortSignal.timeout(30_000), keepalive: false });
      expect(named.status === 200, `the page also loads under a public hostname (status ${named.status})`);
    }

    const answer = await ask(url, "Which course teaches evaluating AI agents? Answer in one sentence.");
    expect(answer.status === 200, `the assistant takes a question (status ${answer.status})`);
    const reply = replyText(answer.body);
    expect(reply.length > 40, `the assistant answered: ${reply.slice(0, 160)}`);
  },

  async shots(context) {
    const dashboard = { name: "dashboard", url: await dashboardPage(coolify(context)), signedIn: await signInToDashboard(context) };
    return [{ name: "courses", url: site(context) }, dashboard];
  },

  async measure(context) {
    const url = site(context);
    const found = await timings(url, 50);
    const notes = ["Times are for the courses page, which reads the database."];
    if (!local(context)) return { ...found, notes };
    const { web, db } = await containers(context);
    await onServer(`docker stop ${web} >/dev/null`);
    const started = Date.now();
    await onServer(`docker start ${web} >/dev/null`);
    await waitFor(url, 120);
    const coldStartMs = Date.now() - started;
    const idleMemoryMb = await memoryOf(`^(${web}|${db})$`);
    const platform = await memoryOf("^coolify");
    const imageSizeMb = Math.round(Number(await onServer(`docker image inspect ${LOCAL_IMAGE} --format '{{.Size}}'`)) / 1024 / 1024);
    return { ...found, coldStartMs, idleMemoryMb, imageSizeMb, notes: [...notes, `Memory is the web service and the database. Coolify itself used ${platform} MB more.`] };
  },

  async down(context) {
    const reachable = !local(context) || existsSync(tokenFile(context));
    if (reachable) {
      step("asking Coolify to delete the service and its data");
      try {
        const service = await findService(coolify(context));
        if (service) await call(coolify(context), "DELETE", `/services/${service.uuid}?delete_volumes=true`);
      } catch (error) {
        // On your laptop the whole machine goes next. On a real server you must know.
        if (!local(context)) throw error;
      }
    }
    if (!local(context)) {
      if (await output(["docker", "images", "--quiet", image(context)])) await run(["docker", "image", "rm", "--force", image(context)], { quiet: true });
      return;
    }
    const machines = (await output(["orb", "list", "--quiet"])).split("\n");
    if (machines.includes(MACHINE)) await run(["orb", "delete", "-f", MACHINE], { quiet: true });
    // A new machine gets a new token and new passwords.
    for (const name of ["coolify-token", "database-password", "auth-secret", "browser.json"]) rmSync(join(context.work, name), { force: true });
  },
};

export default target;
