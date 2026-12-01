// Step 3: one server you own. Docker Compose for the services, Caddy as the only public door.
// Local: an OrbStack Linux machine stands in for the server. Cloud: any Linux server you can reach with ssh.
import { createHmac } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, setting } from "../../scripts/env.ts";
import { timings, toMb } from "../../scripts/load.ts";
import { expect, output, run, step, waitFor } from "../../scripts/shell.ts";
import type { Context, Target } from "../../scripts/target.ts";
import { MACHINE, networkAddress, onServer, server } from "./server.ts";

const DOCTOR = "ana.rivera@pharma-a.example.com";
const PRIVATE_PORTS = [5442, 8180, 8280, 8787];
const FILES = ["Dockerfile", "Caddyfile", "compose.yml", "compose.naive.yml"];
const SETTINGS = "/opt/dw/app/.env";

function compose(naive: boolean): string {
  const files = ["/opt/dw/app/infra/docker-compose.yml", "/opt/dw/vps/compose.yml", ...(naive ? ["/opt/dw/vps/compose.naive.yml"] : [])];
  const { site, tls } = server();
  return `PUBLIC_URL=${site} SITE_ADDRESS=${site} SITE_TLS='${tls}' docker compose --env-file ${SETTINGS} ${files.map((file) => `-f ${file}`).join(" ")}`;
}

async function prepareServer(): Promise<void> {
  const { cloud, site } = server();
  if (!cloud) {
    step("creating the server (an Ubuntu machine)");
    await run(["orb", "create", "ubuntu:noble", MACHINE], { quiet: true });
  }
  step("installing Docker on the server, if it is not there");
  await onServer(`
command -v docker >/dev/null && docker compose version >/dev/null 2>&1 && exit 0
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq docker.io docker-compose-v2 docker-buildx >/dev/null
systemctl enable --now docker >/dev/null 2>&1`);
  // A server you already use may have a web server on this port. Never take it over.
  const port = new URL(site).port || "443";
  await onServer(`
docker ps --format '{{.Names}}' | grep -q '^${MACHINE}-caddy' && exit 0
if ss -ltnH "sport = :${port}" | grep -q .; then echo "Port ${port} on the server is already in use." >&2; exit 1; fi`);
}

async function copyFiles(dir: string): Promise<void> {
  const writes = FILES.map((file) => `echo ${readFileSync(join(dir, file)).toString("base64")} | base64 -d > /opt/dw/vps/${file}`);
  await onServer(["mkdir -p /opt/dw/vps /opt/dw/app", ...writes].join("\n"));
}

async function deploy(context: Context): Promise<void> {
  const { site, tls } = server();
  await copyFiles(context.dir);
  step("building the app on the server (a few minutes)");
  await onServer(`
cd /opt/dw/vps
docker build -q --label dw.step=vps --target setup -t dw-vps-setup . >/dev/null
docker build -q --label dw.step=vps -t dw-vps-app . >/dev/null
docker create --name dw-vps-copy dw-vps-app >/dev/null
docker cp dw-vps-copy:/opt/dw/app/infra /opt/dw/app/
docker rm dw-vps-copy >/dev/null`);
  step("creating passwords on the server and setting up sign-in");
  // The app's own setup script makes every password on the server. None of them comes from your laptop.
  // It waits two minutes for Keycloak. A slow server needs longer, and the script is safe to run again.
  await onServer(`
touch /opt/dw/ca.crt
(umask 077; printf 'APP_URL=${site}\\nOIDC_ISSUER=${site}/realms/medinfo\\nMODEL_PROVIDER=anthropic\\n' > ${SETTINGS})
setup() {
  docker run --rm --network host -e COMPOSE_PROJECT_NAME=${MACHINE} \\
    -v /var/run/docker.sock:/var/run/docker.sock \\
    -v ${SETTINGS}:${SETTINGS} -v /opt/dw/app/infra:/opt/dw/app/infra \\
    dw-vps-setup node_modules/.bin/tsx scripts/identity-setup.ts >/dev/null
}
setup || setup || setup`);
  step("starting the front door, then the app");
  // A certificate Caddy signed itself must be handed to the app and to your checks. A real one needs neither.
  const trustOurOwn = `
root=/data/caddy/pki/authorities/local/root.crt
for attempt in $(seq 1 30); do ${compose(context.naive)} exec -T caddy test -f $root </dev/null && break; sleep 1; done
${compose(context.naive)} cp caddy:$root /opt/dw/ca.crt
chmod 644 /opt/dw/ca.crt`;
  await onServer(`
${compose(context.naive)} up -d caddy >/dev/null
${tls === "tls internal" ? trustOurOwn : ""}
${compose(context.naive)} up -d --wait --no-build`);
}

const caFile = (context: Context) => join(context.work, "ca.crt");
const rebootFile = (context: Context) => join(context.work, "reboot-ms");

// When the server signs its own certificate, every request here has to trust that one.
async function trust(context: Context): Promise<RequestInit> {
  if (server().tls !== "tls internal") return {};
  writeFileSync(caFile(context), await onServer("cat /opt/dw/ca.crt"));
  return { tls: { ca: readFileSync(caFile(context), "utf8") } } as RequestInit;
}

async function serverSetting(name: string): Promise<string> {
  const value = await onServer(`sed -n 's/^${name}=//p' ${SETTINGS}`);
  if (!value) throw new Error(`The server has no value for ${name}.`);
  return value;
}

type Jar = Map<string, string>;

// A very small browser: keeps cookies and follows redirects one at a time.
async function browse(jar: Jar, tls: RequestInit, start: string, init: RequestInit = {}): Promise<{ url: URL; response: Response }> {
  let url = new URL(start);
  let request = init;
  for (let hop = 0; hop < 10; hop++) {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await fetch(url, { ...tls, ...request, redirect: "manual", keepalive: false, signal: AbortSignal.timeout(30_000), headers: { ...request.headers, ...(cookie ? { cookie } : {}) } });
    for (const line of response.headers.getSetCookie()) {
      const [name, ...rest] = line.split(";")[0].split("=");
      const value = rest.join("=");
      if (value) jar.set(name, value);
      else jar.delete(name);
    }
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location) return { url, response };
    url = new URL(location, url);
    request = {};
  }
  throw new Error(`Too many redirects from ${start}.`);
}

async function signIn(tls: RequestInit): Promise<Jar> {
  const password = await serverSetting("SEED_USER_PASSWORD");
  const jar: Jar = new Map();
  let { url, response } = await browse(jar, tls, `${server().site}/api/auth/sign-in`);
  // Keycloak asks for the name and the password on one page or two.
  for (let page = 0; page < 3; page++) {
    const html = await response.text();
    const action = html.match(/<form[^>]*action="([^"]+)"/)?.[1];
    if (!action || !url.pathname.startsWith("/realms/")) break;
    const fields = new URLSearchParams();
    if (html.includes('name="username"')) fields.set("username", DOCTOR);
    if (html.includes('name="password"')) fields.set("password", password);
    ({ url, response } = await browse(jar, tls, action.replaceAll("&amp;", "&"), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: fields.toString() }));
  }
  return jar;
}

async function whoAmI(jar: Jar, tls: RequestInit): Promise<string> {
  const { response } = await browse(jar, tls, `${server().site}/api/me`);
  if (!response.ok) return `status ${response.status}`;
  const body = (await response.json()) as { user?: { tenantId?: string; country?: string } };
  return `${body.user?.tenantId} ${body.user?.country}`;
}

// A signed event, the way another company system would send one (Standard Webhooks).
function signature(secret: string, id: string, timestamp: string, body: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}

async function sendEvent(tls: RequestInit, id: string): Promise<{ status: number; body: string }> {
  const body = JSON.stringify({ event_id: id, type: "label.in_force", tenant_id: "pharma_a", brand_id: "brand_cardionex", country: "US", occurred_at: "2027-03-01T00:00:00Z", doc_id: "cardionex-uspi-v3", replaces: "cardionex-uspi-v2" });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const headers = { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": signature(await serverSetting("EVENT_SECRET_PHARMA_A"), id, timestamp, body) };
  const response = await fetch(`${server().site}/events/pharma_a`, { ...tls, method: "POST", headers, body, keepalive: false, signal: AbortSignal.timeout(30_000) });
  return { status: response.status, body: await response.text() };
}

async function reachable(host: string, port: number): Promise<boolean> {
  try {
    await fetch(`http://${host}:${port}/`, { keepalive: false, signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
}

async function reboot(context: Context, tls: RequestInit): Promise<void> {
  const { cloud, site } = server();
  step("rebooting the server");
  const started = Date.now();
  if (cloud) {
    await onServer("systemd-run --on-active=2 systemctl reboot >/dev/null 2>&1");
    await Bun.sleep(20_000);
  } else await run(["orb", "restart", MACHINE], { quiet: true });
  await waitFor(`${site}/api/health`, 150, undefined, tls).catch((error) => {
    throw new Error(`The app did not come back after the reboot.\n${error.message}`);
  });
  await waitFor(`${site}/realms/medinfo/.well-known/openid-configuration`, 150, undefined, tls);
  writeFileSync(rebootFile(context), String(Date.now() - started));
  expect(true, "after a reboot the app comes back by itself");
}

const target: Target = {
  name: "vps",
  folder: "03-vps",
  apps: ["buildcamp"],
  cloud: true,

  async up(context) {
    if (!server().cloud) {
      const taken = await output(["lsof", "-nP", "-iTCP:8443", "-sTCP:LISTEN"], { allowFail: true });
      if (taken) throw new Error(`Port 8443 on your laptop is in use. Stop what uses it, then try again.\n${taken}`);
    }
    await prepareServer();
    await deploy(context);
    await waitFor(`${server().site}/api/health`, 300, undefined, await trust(context));
  },

  async verify(context) {
    const tls = await trust(context);
    await waitFor(`${server().site}/api/health`, 60, undefined, tls);
    expect(true, "the app answers over HTTPS");

    const jar = await signIn(tls);
    expect((await whoAmI(jar, tls)) === "pharma_a US", "a doctor signs in through Keycloak and the app knows their company");

    const admin = await (await fetch(`${server().site}/realms/master`, { ...tls, keepalive: false })).text();
    expect(!admin.includes('"realm"'), "Keycloak's admin realm is not public");
    const open: number[] = [];
    const address = await networkAddress();
    for (const port of PRIVATE_PORTS) if (await reachable(address, port)) open.push(port);
    expect(open.length === 0, `the database, sign-in, permission and app ports are closed from outside${open.length ? ` (open: ${open.join(", ")})` : ""}`);

    const id = `dw-${Date.now()}`;
    const first = await sendEvent(tls, id);
    expect(first.status === 202, `a signed event is accepted (status ${first.status})`);

    // Your laptop's machine is rebooted every time. Your real server only when you ask for it.
    if (server().cloud && setting("VPS_REBOOT") !== "yes") {
      step("not rebooting your server. Set VPS_REBOOT=yes to check that the app comes back");
      return;
    }
    await reboot(context, tls);
    expect((await whoAmI(jar, tls)) === "pharma_a US", "the doctor is still signed in");
    const again = await sendEvent(tls, id);
    expect(again.status === 200 && again.body.includes("duplicate"), "the server remembers the event from before the reboot");
  },

  async measure(context) {
    const tls = await trust(context);
    const found = await timings(`${server().site}/api/health`, 50, tls);
    // The machine shares a kernel with your laptop's Docker, so `free` would count other work too.
    const rows = await onServer(`docker stats --no-stream --format '{{.MemUsage}}'`);
    const memory = rows.split("\n").reduce((sum, row) => sum + toMb(row.split("/")[0].trim()), 0);
    const size = await onServer(`docker image inspect dw-vps-app --format '{{.Size}}'`);
    return {
      ...found,
      coldStartMs: existsSync(rebootFile(context)) ? Number(readFileSync(rebootFile(context), "utf8")) : undefined,
      idleMemoryMb: Math.round(memory),
      imageSizeMb: Math.round(Number(size) / 1024 / 1024),
      notes: ["Cold start is the time from a server reboot until the app and sign-in both answer.", "Idle memory is the sum of the app's containers, without the operating system."],
    };
  },

  async down(context) {
    rmSync(rebootFile(context), { force: true });
    if (server().cloud) {
      step("removing the app, its data and its files from your server. The server itself stays");
      await onServer(`
if [ -f ${SETTINGS} ]; then ${compose(false)} down --volumes --remove-orphans >/dev/null; fi
for image in dw-vps-app dw-vps-setup; do docker image rm -f $image >/dev/null 2>&1 || true; done
rm -rf /opt/dw`);
      return;
    }
    const machines = (await output(["orb", "list", "--quiet"])).split("\n");
    if (machines.includes(MACHINE)) await run(["orb", "delete", "-f", MACHINE], { quiet: true });
  },

  async shots() {
    // The server signed its own certificate, so the screenshot browser is told to accept it.
    const { site, tls } = server();
    const config = tls === "tls internal" ? join(ROOT, "scripts", "playwright-any-certificate.json") : undefined;
    return [{ name: "sign-in", url: `${site}/api/auth/sign-in`, config }];
  },
};

export default target;
