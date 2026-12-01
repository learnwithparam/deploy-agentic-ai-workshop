// Step 7: Kubernetes. The whole AI teammates app: eight processes, sign-in, permissions and storage.
// Local: k3d runs a real cluster in Docker. The same Helm chart installs on your own cluster.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appPath } from "../../scripts/apps.ts";
import { need, setting } from "../../scripts/env.ts";
import { imageSizeMb, timings, toMb } from "../../scripts/load.ts";
import { expect, output, run, step, waitFor } from "../../scripts/shell.ts";
import type { Context, Target } from "../../scripts/target.ts";
import { chartValues, clusterFile, createNamespace, images, inNamespace, onYourCluster, openDoors, pushImages, removeNamespace } from "./place.ts";
import { firstSettings, fromFile, toFile } from "./settings.ts";

const LABEL = "dw.step=kubernetes";
const CLUSTER = "dw-kubernetes";
const NODE = `k3d-${CLUSTER}-server-0`;
const K3S = "rancher/k3s:v1.36.4-k3s1";
const FGA_CLI = "openfga/cli:v0.8.2";
// The ports a browser on your laptop opens, and where the cluster listens for each.
type Values = { keycloakBrowser: number; processes: { name: string; browser?: number; nodePort?: number }[] };
const VALUES = Bun.YAML.parse(readFileSync(join(import.meta.dir, "chart", "values.yaml"), "utf8")) as Values;
const PORTS = [[VALUES.keycloakBrowser, 30190], ...VALUES.processes.flatMap((one) => (one.browser ? [[one.browser, one.nodePort!]] : []))];
const APP = `http://localhost:${VALUES.processes.find((one) => one.name === "web")!.browser}`;
const PERSON = "ada@bramble.example";
const BROWSER = VALUES.processes.flatMap((one) => (one.browser ? [{ service: one.name, local: one.browser, port: 9000 }] : []));
const SIGN_IN = { service: "keycloak", local: VALUES.keycloakBrowser, port: 8080 };
const doors = (context: Context) => openDoors(context, [SIGN_IN, ...BROWSER]);

const settingsFile = (context: Context) => join(context.work, "settings");
const rolloutFile = (context: Context) => join(context.work, "rollout-ms");
const browserFile = (context: Context) => join(context.work, "browser.json");

const withCluster = (context: Context) => ({ KUBECONFIG: clusterFile(context) });
const kubectl = (context: Context, args: string[], input?: string) => output(["kubectl", ...inNamespace(), ...args], { env: withCluster(context), input });

function settings(context: Context): Record<string, string> {
  return fromFile(readFileSync(settingsFile(context), "utf8"));
}

// Values reach the cluster on standard input, never on a command line.
async function saveSecret(context: Context, values: Record<string, string>) {
  const secret = { apiVersion: "v1", kind: "Secret", metadata: { name: "settings" }, stringData: values };
  await kubectl(context, ["apply", "--server-side", "--force-conflicts", "--filename", "-"], JSON.stringify(secret));
}

async function helm(context: Context, values: { apps: boolean; setup: boolean }) {
  const chart = join(context.dir, "chart");
  const script = join(appPath("teammates"), "infra", "postgres", "init", "01-databases.sh");
  const set = [`guarded=${!context.naive}`, `apps.enabled=${values.apps}`, `setup.enabled=${values.setup}`, ...chartValues()].flatMap((one) => ["--set", one]);
  await run(["helm", "upgrade", "--install", "teammates", chart, ...inNamespace(), "--set-file", `databasesScript=${script}`, ...set, "--wait", "--timeout", "12m"], { env: withCluster(context), quiet: true });
}

async function build(context: Context) {
  step("building the app's image and its setup image");
  const app = appPath("teammates");
  const tags = images();
  // A cluster you rent usually runs this processor type. Your laptop uses its own.
  const platform = onYourCluster() ? ["--platform", setting("K8S_PLATFORM", "linux/amd64")] : [];
  await run(["docker", "build", ...platform, "--label", LABEL, "--tag", tags.app, app], { quiet: true });
  const rules = join(context.work, "rules");
  mkdirSync(rules, { recursive: true });
  const model = await output(["docker", "run", "--rm", "--label", LABEL, "--volume", `${join(app, "infra", "openfga")}:/w:ro`, FGA_CLI, "model", "transform", "--file", "/w/model.fga"]);
  writeFileSync(join(rules, "model.json"), model);
  await run(["docker", "build", ...platform, "--label", LABEL, "--tag", tags.setup, "--build-arg", `APP_IMAGE=${tags.app}`, "--build-context", `app=${app}`, "--build-context", `rules=${rules}`, context.dir], { quiet: true });
}

function portsAreFree() {
  for (const [port] of PORTS) {
    try {
      Bun.listen({ hostname: "127.0.0.1", port, socket: { data() {} } }).stop(true);
    } catch {
      throw new Error(`Port ${port} is busy. Another program is using it. Stop that program first.`);
    }
  }
}

async function createCluster(context: Context) {
  step("creating a Kubernetes cluster in Docker with k3d");
  const ports = PORTS.flatMap(([host, node]) => ["--port", `127.0.0.1:${host}:${node}@server:0:direct`]);
  const off = ["traefik", "metrics-server"].flatMap((one) => ["--k3s-arg", `--disable=${one}@server:0`]);
  await run(["k3d", "cluster", "create", CLUSTER, "--image", K3S, "--no-lb", ...ports, ...off, "--runtime-label", `${LABEL}@server:0`, "--kubeconfig-update-default=false", "--kubeconfig-switch-context=false", "--wait"], { quiet: true });
  writeFileSync(clusterFile(context), await output(["k3d", "kubeconfig", "get", CLUSTER]), { mode: 0o600 });
  await run(["k3d", "image", "import", images().app, images().setup, "--cluster", CLUSTER], { quiet: true });
}

// Runs the app's own setup script in the cluster and brings back the settings it wrote.
async function configure(context: Context): Promise<Record<string, string>> {
  await helm(context, { apps: false, setup: true });
  const inSetup = (command: string[], input?: string) => kubectl(context, ["exec", "--stdin", "setup", "--container", "app", "--", ...command], input);
  await inSetup(["sh", "-c", "umask 077; cat > /app/.env"], toFile(settings(context)));
  // The script is safe to run again, so a service that was still starting gets another try.
  for (let attempt = 1; ; attempt += 1) {
    try {
      await inSetup(["node_modules/.bin/tsx", "scripts/setup.ts"]);
      break;
    } catch (error) {
      if (attempt === 3) throw error;
      await Bun.sleep(15_000);
    }
  }
  return fromFile(await inSetup(["cat", "/app/.env"]));
}

// Signs in the way a person does: the app sends the browser to Keycloak, which asks twice.
async function signIn(context: Context): Promise<string> {
  await doors(context);
  const password = settings(context).SEED_USER_PASSWORD;
  const jars = new Map<string, Map<string, string>>();
  let url = new URL(`${APP}/api/auth/login`);
  let body: URLSearchParams | undefined;
  for (let hop = 0; hop < 10; hop += 1) {
    const jar = jars.get(url.host) ?? new Map<string, string>();
    jars.set(url.host, jar);
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      body,
      headers: { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; ") },
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
      keepalive: false,
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    body = undefined;
    const next = response.headers.get("location");
    if (next) {
      const to = new URL(next, url);
      // Back on the app's own page with a session: signed in.
      if (url.pathname === "/api/auth/callback") return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
      url = to;
      continue;
    }
    const page = await response.text();
    const action = page.match(/<form[^>]*id="kc-form-login"[^>]*action="([^"]+)"/)?.[1] ?? page.match(/<form[^>]*action="([^"]+)"/)?.[1];
    if (!action) throw new Error(`Sign-in stopped at ${url.pathname} with status ${response.status}.`);
    body = new URLSearchParams();
    if (page.includes('name="username"')) body.set("username", PERSON);
    if (page.includes('name="password"')) body.set("password", password);
    url = new URL(action.replaceAll("&amp;", "&"), url);
  }
  throw new Error("Sign-in did not finish.");
}

function asAda(path: string, cookie: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("cookie", cookie);
  headers.set("origin", APP);
  return fetch(`${APP}${path}`, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(30_000), keepalive: false });
}

async function answers(): Promise<boolean> {
  try {
    return (await fetch(`${APP}/readyz`, { signal: AbortSignal.timeout(3000), keepalive: false })).ok;
  } catch {
    return false;
  }
}

// Pauses the web process, so it stays running but never answers. A stuck process looks like this.
const FREEZE = `for p in /proc/[0-9]*; do n=\${p#/proc/}; [ "$n" != 1 ] && tr '\\0' ' ' < $p/cmdline 2>/dev/null | grep -q 'src/server/web[.]ts' && kill -STOP $n; done; true`;

type Workload = { metadata: { name: string }; spec: { template: { spec: { containers: { name: string; resources?: { limits?: { memory?: string } }; livenessProbe?: object }[] } } } };

async function restartWithoutFailures(context: Context) {
  step("restarting the web process while calls keep coming");
  const clock = Date.now();
  await kubectl(context, ["rollout", "restart", "deployment/web"]);
  let done = false;
  const rollout = kubectl(context, ["rollout", "status", "deployment/web", "--timeout=240s"]).finally(() => (done = true));
  let calls = 0;
  let failed = 0;
  let after = 0;
  // Keep calling a little after the new copy is ready, while the old one leaves.
  while (!done || after < 40) {
    calls += 1;
    if (!(await answers())) failed += 1;
    if (done) after += 1;
    await Bun.sleep(200);
  }
  await rollout;
  writeFileSync(rolloutFile(context), String(Date.now() - clock));
  expect(failed === 0, `no call fails during the restart (${failed} of ${calls} failed)`);
}

const target: Target = {
  name: "kubernetes",
  folder: "07-kubernetes",
  apps: ["teammates"],
  cloud: true,

  async up(context) {
    portsAreFree();
    need("OPENROUTER_API_KEY");
    await build(context);
    if (onYourCluster()) {
      step("pushing the images to your registry");
      await pushImages();
      await createNamespace(context);
    } else await createCluster(context);
    step("Helm: Postgres, Keycloak, OpenFGA and MinIO (the first start downloads them)");
    if (!existsSync(settingsFile(context))) writeFileSync(settingsFile(context), toFile(firstSettings()), { mode: 0o600 });
    await saveSecret(context, settings(context));
    await helm(context, { apps: false, setup: false });
    step("the app's own setup script: people, sign-in and permission rules");
    const all = await configure(context);
    writeFileSync(settingsFile(context), toFile(all), { mode: 0o600 });
    await saveSecret(context, { ...all, OPENROUTER_API_KEY: need("OPENROUTER_API_KEY") });
    step("Helm: the app's eight processes");
    await helm(context, { apps: true, setup: false });
    await doors(context);
    await waitFor(`${APP}/readyz`, 300);
  },

  async verify(context) {
    const cookie = await signIn(context);
    const board = await asAda("/api/board", cookie);
    expect(board.status === 200, `Ada signs in through Keycloak and sees the board (status ${board.status})`);

    step("asking the invoices teammate a question, which takes a model call");
    const messageId = crypto.randomUUID();
    const sent = await asAda("/api/teammates/invoices/messages", cookie, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messageId, text: "What are you waiting on?" }) });
    expect(sent.status === 202, `the question is accepted (status ${sent.status})`);
    let replied = false;
    for (let waited = 0; waited < 180 && !replied; waited += 3) {
      await Bun.sleep(3000);
      const { lines } = (await (await asAda("/api/teammates/invoices/conversation", cookie)).json()) as { lines: { role: string }[] };
      replied = lines.some((line) => line.role === "teammate");
    }
    expect(replied, "the teammate answers, so the worker and the gateway work together");

    step("freezing the web process");
    await kubectl(context, ["exec", "deployment/web", "--container", "app", "--", "sh", "-c", FREEZE]);
    expect(!(await answers()), "the board stops answering");
    const healed = await waitFor(`${APP}/readyz`, 90).then(() => true, () => false);
    expect(healed, "the frozen process is restarted and the board answers again");

    // On your own cluster your calls go through kubectl to one copy, so this cannot be timed there.
    if (!onYourCluster()) await restartWithoutFailures(context);

    const found = JSON.parse(await kubectl(context, ["get", "deployments,statefulsets", "--output", "json"])) as { items: Workload[] };
    const unlimited = found.items.flatMap((item) => item.spec.template.spec.containers.filter((one) => !one.resources?.limits?.memory).map((one) => `${item.metadata.name}/${one.name}`));
    expect(found.items.length > 0 && unlimited.length === 0, `every container has a memory limit (without one: ${unlimited.join(", ") || "none"})`);
  },

  async shots(context) {
    if (onYourCluster()) return [];
    const cookie = await signIn(context);
    const cookies = cookie.split("; ").map((pair) => {
      const at = pair.indexOf("=");
      return { name: pair.slice(0, at), value: pair.slice(at + 1), domain: "localhost", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" };
    });
    writeFileSync(browserFile(context), JSON.stringify({ cookies, origins: [] }), { mode: 0o600 });
    return [{ name: "board", url: `${APP}/`, signedIn: browserFile(context) }];
  },

  async measure(context) {
    await doors(context);
    const found = await timings(`${APP}/readyz`, 50);
    const imageSize = await imageSizeMb(images().app);
    if (onYourCluster()) return { ...found, imageSizeMb: imageSize, notes: ["Times are for the web process's health page, through kubectl."] };
    const memory = await output(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", NODE]);
    return {
      ...found,
      coldStartMs: existsSync(rolloutFile(context)) ? Number(readFileSync(rolloutFile(context), "utf8")) : undefined,
      idleMemoryMb: Math.round(toMb(memory.split("/")[0].trim())),
      imageSizeMb: imageSize,
      notes: ["Times are for the web process's health page.", "Cold start is the time to replace the web process with no failed call.", "Memory is the whole cluster: Kubernetes and the app."],
    };
  },

  async down(context) {
    if (onYourCluster()) {
      // Only remove from your cluster what this laptop made.
      if (existsSync(settingsFile(context))) {
        step("removing the dw-kubernetes namespace from your cluster. The cluster stays");
        await removeNamespace(context);
      }
    } else {
      const clusters = await output(["k3d", "cluster", "list", "--output", "json"], { allowFail: true });
      if (clusters.includes(`"${CLUSTER}"`)) await run(["k3d", "cluster", "delete", CLUSTER], { quiet: true });
      await run(["rm", "-f", clusterFile(context)], { quiet: true });
    }
    const built = (await output(["docker", "images", "--format", "{{.Repository}}:{{.Tag}}", "--filter", `label=${LABEL}`])).split("\n").filter((name) => name && !name.includes("<none>"));
    for (const image of built) await run(["docker", "image", "rm", "--force", image], { quiet: true });
    for (const file of [settingsFile(context), rolloutFile(context), browserFile(context), join(context.work, "rules", "model.json")]) await run(["rm", "-f", file], { quiet: true });
  },
};

export default target;
