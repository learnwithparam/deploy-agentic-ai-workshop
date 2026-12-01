// Step 6: Azure. A container app with its passwords in Key Vault and its paused work in Postgres.
// Local: floci-az plays Azure. The same Bicep files describe the real thing.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { need } from "../../scripts/env.ts";
import { imageSizeMb, timings, toMb } from "../../scripts/load.ts";
import { expect, output, run, step, waitFor } from "../../scripts/shell.ts";
import type { Context, Target } from "../../scripts/target.ts";

const FLOCI = "http://localhost:4577";
const GROUP = "dw-azure";
const BASE = `${FLOCI}/subscriptions/00000000-0000-0000-0000-000000000000/resourcegroups/${GROUP}`;
const VAULT = "dwazurevault";
const POSTGRES = "dwazurepg";
const IMAGE = "dw-azure-intake:1";
const EMAIL = "lawyer@example.com";
const SECRETS = ["DATABASE_URL", "BETTER_AUTH_SECRET", "OPENROUTER_API_KEY"];

const compose = (context: Context, ...args: string[]) => ["docker", "compose", "-f", join(context.dir, "compose.yml"), ...args];
const stateFile = (context: Context) => join(context.work, "address");
const passwordFile = (context: Context) => join(context.work, "password");
const databaseFile = (context: Context) => join(context.work, "database-password");
const authFile = (context: Context) => join(context.work, "auth-secret");
const restartFile = (context: Context) => join(context.work, "new-revision-ms");

function saved(file: string, make: () => string): string {
  if (!existsSync(file)) writeFileSync(file, make(), { mode: 0o600 });
  return readFileSync(file, "utf8");
}

// One call to Azure's management API, which floci-az answers on your laptop.
async function azure(method: string, url: string, body?: object): Promise<{ status: number; json: any }> {
  const response = await fetch(url, {
    method,
    headers: { "content-type": "application/json", authorization: "Bearer local" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(240_000),
    keepalive: false,
  });
  const text = await response.text();
  return { status: response.status, json: text.startsWith("{") ? JSON.parse(text) : {} };
}

// What `az deployment group create` does: compile the Bicep, send it, wait for the answer.
async function deploy(context: Context, file: "infra" | "app", values: Record<string, unknown>): Promise<Record<string, { value: string }>> {
  const template = JSON.parse(await output(["bicep", "build", join(context.dir, `${file}.bicep`), "--stdout"]));
  const url = `${BASE}/providers/Microsoft.Resources/deployments/${file}?api-version=2022-09-01`;
  const parameters = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value }]));
  const sent = await azure("PUT", url, { properties: { mode: "Incremental", template, parameters } });
  if (sent.status >= 300) throw new Error(`The ${file} deployment was refused: ${sent.json.error?.message}`);
  for (let waited = 0; waited < 300; waited += 3) {
    const { json } = await azure("GET", url);
    const state = json.properties?.provisioningState;
    if (state === "Succeeded") return json.properties.outputs ?? {};
    if (state === "Failed" || state === "Canceled") {
      const list = await azure("GET", url.replace("?", "/operations?"));
      const reasons = (list.json.value ?? []).map((one: any) => one.properties?.statusMessage?.error?.message).filter(Boolean);
      throw new Error(`The ${file} deployment ${state.toLowerCase()}: ${reasons.join("; ") || "no reason given"}`);
    }
    await Bun.sleep(3000);
  }
  throw new Error(`The ${file} deployment did not finish in five minutes.`);
}

// What `az keyvault secret set` does.
async function keep(name: string, value: string) {
  const stored = await azure("PUT", `${FLOCI}/${VAULT}-keyvault/secrets/${name}?api-version=7.4`, { value });
  if (stored.status !== 200) throw new Error(`The vault refused the secret "${name}" (status ${stored.status}).`);
}

const databaseUrl = (context: Context) => `postgres://dw:${readFileSync(databaseFile(context), "utf8")}@floci-az-pg-${POSTGRES}:5432/dw`;
const authSecret = (context: Context) => saved(authFile(context), () => crypto.randomUUID() + crypto.randomUUID());

// Runs the app's own scripts in its image, next to the database. Values go in by name, never on the command line.
async function inApp(context: Context, command: string) {
  const env = {
    DATABASE_URL: databaseUrl(context),
    BETTER_AUTH_SECRET: authSecret(context),
    OPENROUTER_API_KEY: need("OPENROUTER_API_KEY"),
    MODEL: "openrouter:openai/gpt-6-luna",
  };
  const names = Object.keys(env).flatMap((name) => ["--env", name]);
  await run(["docker", "run", "--rm", "--network", GROUP, "--label", "dw.step=azure", ...names, IMAGE, "sh", "-c", command], { env, quiet: true });
}

function ship(context: Context, release: string) {
  return deploy(context, "app", {
    image: IMAGE,
    release,
    onEmulator: true,
    keepSecretsInVault: !context.naive,
    ...(context.naive ? { databaseUrl: databaseUrl(context), authSecret: authSecret(context), openRouterKey: need("OPENROUTER_API_KEY") } : {}),
  });
}

const host = (context: Context) => readFileSync(stateFile(context), "utf8");

// floci-az finds an app by the Host header, then replaces it with the container's own address.
// Azure keeps it. So on your laptop the app's address is also sent as X-Forwarded-Host.
const addressed = (context: Context) => ({ host: host(context), "x-forwarded-host": host(context) });

function visit(context: Context, path: string, cookie = "", init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(addressed(context))) headers.set(name, value);
  headers.set("origin", `http://${host(context)}`);
  if (cookie) headers.set("cookie", cookie);
  return fetch(`${FLOCI}${path}`, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(90_000), keepalive: false });
}

const ready = (context: Context) => waitFor(`${FLOCI}/sign-in`, 180, (response) => response.ok, { headers: addressed(context) });

// floci-az starts these beside itself. They carry its own labels, not ours.
async function started(): Promise<string[]> {
  const found = await Promise.all(
    [`label=io.floci.resource-group=${GROUP}`, `name=^floci-az-pg-${POSTGRES}$`].map((filter) => output(["docker", "ps", "--all", "--quiet", "--filter", filter])),
  );
  return [...new Set(found.join("\n").split("\n").filter(Boolean))];
}

const appContainers = () => output(["docker", "ps", "--quiet", "--filter", `label=io.floci.resource-group=${GROUP}`, "--filter", "label=io.floci.service=containerapps"]);

const query = (sql: string) =>
  output(["docker", "exec", `floci-az-pg-${POSTGRES}`, "psql", "--username", "dw", "--dbname", "dw", "--tuples-only", "--no-align", "--command", sql]);

const statusOf = (id: string) => query(`select status from legal_intake.intakes where id = '${id}'`);

// Creates the lawyer on the first call and signs in on later ones.
async function signIn(context: Context): Promise<string> {
  const password = saved(passwordFile(context), () => crypto.randomUUID());
  const send = (path: string, body: object) =>
    visit(context, `/api/auth/${path}`, "", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  let response = await send("sign-in/email", { email: EMAIL, password });
  if (!response.ok) {
    response = await send("sign-up/email", { email: EMAIL, password, name: "Ada Lawyer" });
    // The app's own db/lawyer.ts adds the person and then crashes while it prints the date.
    if (response.ok) await query(`insert into legal_intake.lawyers (user_id, role) select id, 'lawyer' from "user" where email = '${EMAIL}' on conflict do nothing`);
  }
  if (!response.ok) throw new Error(`Sign-in failed with status ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
}

const unescape = (text: string) => text.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

// Presses "Decline" on a request the way a browser with no JavaScript would.
async function decline(context: Context, cookie: string, id: string): Promise<number> {
  const page = await visit(context, `/queue/${id}`, cookie);
  const html = await page.text();
  const form = html.match(/<form[^>]*class="review-form"[\s\S]*?<\/form>/)?.[0];
  if (!form) throw new Error(`No decision form on the request's page (status ${page.status}).`);
  const data = new FormData();
  for (const [input] of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = input.match(/name="([^"]*)"/)?.[1];
    if (name) data.append(name, unescape(input.match(/value="([^"]*)"/)?.[1] ?? ""));
  }
  data.append("note", "We do not handle this kind of matter.");
  data.append("choice", "decline");
  const response = await visit(context, `/queue/${id}`, cookie, { method: "POST", body: data });
  await response.arrayBuffer();
  return response.status;
}

// Anyone who may read the app's settings can run this one call.
async function settingsInTheOpen(): Promise<string[]> {
  const { status, json } = await azure("GET", `${BASE}/providers/Microsoft.App/containerApps/${GROUP}?api-version=2024-03-01`);
  if (status !== 200) throw new Error(`Azure did not describe the app (status ${status}).`);
  const env: { name: string; value?: string }[] = json.properties.template.containers[0].env;
  return env.filter((one) => SECRETS.includes(one.name) && one.value).map((one) => one.name);
}

const target: Target = {
  name: "azure",
  folder: "06-azure",
  apps: [],
  cloud: false,

  async up(context) {
    step("building the app's image");
    await run(["docker", "build", "--label", "dw.step=azure", "--tag", IMAGE, context.dir], { quiet: true });
    step("starting floci-az, an Azure on your laptop");
    await run(compose(context, "up", "--detach", "--wait"), { quiet: true });
    await waitFor(`${FLOCI}/_floci/health`, 120);
    await azure("PUT", `${BASE}?api-version=2022-09-01`, { location: "eastus" });

    step("infra.bicep: a vault, a database and a place for apps");
    const password = saved(databaseFile(context), () => `Dw-${crypto.randomUUID()}`);
    await deploy(context, "infra", { postgresPassword: password });
    // floci-az writes the database down but does not create it. Azure does.
    await run(["docker", "exec", `floci-az-pg-${POSTGRES}`, "psql", "--username", "dw", "--dbname", "postgres", "--command", "create database dw"], { quiet: true });
    step("writing three secrets into the vault");
    await keep("database-url", databaseUrl(context));
    await keep("auth-secret", authSecret(context));
    await keep("openrouter-key", need("OPENROUTER_API_KEY"));
    step("creating the tables");
    await inApp(context, "cd /app && bunx auth@1.7.23 migrate --config packages/auth/auth.ts -y && cd 07-legal-intake && ./node_modules/.bin/drizzle-kit migrate && bun db/setup.ts && bun db/seed.ts");

    step("app.bicep: the container app");
    const outputs = await ship(context, "1");
    writeFileSync(stateFile(context), outputs.address.value);
    await ready(context);
  },

  async verify(context) {
    const anonymous = await visit(context, "/queue");
    expect(anonymous.status === 307, `a visitor who is not signed in is sent away (status ${anonymous.status})`);
    const open = await settingsInTheOpen();
    expect(open.length === 0, `no password or key can be read from the app's settings (readable: ${open.join(", ") || "none"})`);
    const cookie = await signIn(context);
    expect(cookie, "the lawyer signs in, so the app got its secrets from the vault");

    const waiting = () => query("select id from legal_intake.intakes where status = 'needs review' and jsonb_array_length(coalesce(conflicts, '[]'::jsonb)) = 0 order by created_at limit 1");
    if (!(await waiting())) {
      step("sending the firm's sample requests through the graph, which takes a few minutes");
      await inApp(context, "bun agent/seed-requests.ts");
    }
    const id = await waiting();
    expect(id, "a request is paused and waits for a lawyer");

    step("shipping a new revision while the request waits");
    const before = await appContainers();
    const clock = Date.now();
    await ship(context, "2");
    await ready(context);
    writeFileSync(restartFile(context), String(Date.now() - clock));
    const after = await appContainers();
    expect(after && after !== before, "a new container replaced the old one");
    expect((await statusOf(id)) === "needs review", "the request still waits for a lawyer");

    const status = await decline(context, cookie, id);
    expect(status === 200, `the new container takes the lawyer's decision (status ${status})`);
    let now = await statusOf(id);
    for (let waited = 0; waited < 120 && now !== "letter ready" && now !== "failed"; waited += 3) {
      await Bun.sleep(3000);
      now = await statusOf(id);
    }
    expect(now === "letter ready", `the paused work resumes and drafts the letter (status ${now})`);
  },

  async shots(context) {
    const cookie = await signIn(context);
    // The screenshot browser cannot find the app's emulator name. This small door adds the
    // address and the lawyer's cookie to each request. It closes when the walk ends.
    const door = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const { pathname, search } = new URL(request.url);
        const answer = await visit(context, pathname + search, cookie);
        const headers = new Headers(answer.headers);
        // The body arrives here already unpacked.
        headers.delete("content-encoding");
        headers.delete("content-length");
        return new Response(answer.body, { status: answer.status, headers });
      },
    });
    door.unref();
    return [{ name: "board", url: `http://localhost:${door.port}/queue` }];
  },

  async measure(context) {
    const found = await timings(`${FLOCI}/sign-in`, 50, { headers: addressed(context) });
    const floci = await output(["docker", "ps", "--quiet", "--filter", "label=dw.step=azure"]);
    const ids = [...floci.split("\n").filter(Boolean), ...(await started())];
    const rows = await output(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", ...new Set(ids)]);
    return {
      ...found,
      coldStartMs: existsSync(restartFile(context)) ? Number(readFileSync(restartFile(context), "utf8")) : undefined,
      idleMemoryMb: Math.round(rows.split("\n").reduce((sum, row) => sum + toMb(row.split("/")[0].trim()), 0)),
      imageSizeMb: await imageSizeMb(IMAGE),
      notes: ["Times are for the sign-in page.", "Cold start is the time to ship a new revision until it answers.", "Memory is floci-az, the app and the database."],
    };
  },

  async down(context) {
    const ids = await started();
    if (ids.length) await run(["docker", "rm", "--force", "--volumes", ...ids], { quiet: true });
    await run(compose(context, "down", "--volumes", "--remove-orphans"), { quiet: true, allowFail: true });
    const images = (await output(["docker", "images", "--format", "{{.Repository}}:{{.Tag}}", "--filter", "label=dw.step=azure"])).split("\n").filter((name) => name && !name.includes("<none>"));
    for (const image of images) await run(["docker", "image", "rm", "--force", image], { quiet: true });
    if (await output(["docker", "network", "ls", "--quiet", "--filter", `name=^${GROUP}$`])) await run(["docker", "network", "rm", GROUP], { quiet: true, allowFail: true });
    for (const file of [stateFile(context), passwordFile(context), databaseFile(context), authFile(context), restartFile(context)]) await run(["rm", "-f", file], { quiet: true });
  },
};

export default target;
