// Step 1: a static page and a small Worker at the edge.
// Local: wrangler runs the same engine Cloudflare uses. Cloud: Cloudflare Workers.
import { cpSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appPath } from "../../scripts/apps.ts";
import { freePort, logFile, serverMemoryMb, startServer, stopServer } from "../../scripts/background.ts";
import { need, ROOT } from "../../scripts/env.ts";
import { timings } from "../../scripts/load.ts";
import { expect, output, run, step, waitFor } from "../../scripts/shell.ts";
import type { Context, Target } from "../../scripts/target.ts";

const WRANGLER = join(ROOT, "node_modules", ".bin", "wrangler");
const FAKE_KEY = "sk-ant-NOT-A-REAL-KEY";
const KV_TITLE = "dw-edge-editions";

const urlFile = (context: Context) => join(context.work, "url");
const tokenFile = (context: Context) => join(context.work, "publish-token");
const cloudConfig = (context: Context) => join(context.dir, "wrangler.cloud.json");
const site = (context: Context) => readFileSync(urlFile(context), "utf8").trim();

async function buildPage(context: Context): Promise<void> {
  const copy = join(context.work, "news");
  rmSync(copy, { recursive: true, force: true });
  cpSync(join(appPath("teammates"), "news"), copy, { recursive: true, filter: (from) => !/node_modules|\/dist$/.test(from) });
  if (context.naive) cpSync(join(context.dir, "overlay"), copy, { recursive: true });
  step("installing and building the news page");
  await run(["npm", "ci", "--no-audit", "--no-fund"], { cwd: copy, quiet: true });
  await run(["npx", "vite", "build"], { cwd: copy, quiet: true, env: context.naive ? { VITE_ANTHROPIC_API_KEY: FAKE_KEY } : {} });
}

async function startLocal(context: Context, token: string): Promise<string> {
  const port = await freePort();
  const command = [WRANGLER, "dev", "--config", join(context.dir, "wrangler.jsonc"), "--ip", "127.0.0.1", "--port", String(port), "--persist-to", join(context.work, "state")];
  // The keys stay in the process environment. Nothing is written to disk.
  startServer(context.work, command, { CLOUDFLARE_INCLUDE_PROCESS_ENV: "true", ANTHROPIC_API_KEY: need("ANTHROPIC_API_KEY"), PUBLISH_TOKEN: token, WRANGLER_SEND_METRICS: "false" });
  const url = `http://127.0.0.1:${port}`;
  await waitFor(`${url}/healthz`, 60).catch((error) => {
    throw new Error(`${error.message}\n${readFileSync(logFile(context.work), "utf8").slice(-2000)}`);
  });
  return url;
}

async function kvId(): Promise<string | undefined> {
  const list = await output([WRANGLER, "kv", "namespace", "list"]);
  const rows = JSON.parse(list.slice(list.indexOf("["))) as { id: string; title: string }[];
  return rows.find((row) => row.title === KV_TITLE)?.id;
}

async function deployCloud(context: Context, token: string): Promise<string> {
  need("CLOUDFLARE_API_TOKEN");
  if (!(await kvId())) await run([WRANGLER, "kv", "namespace", "create", KV_TITLE]);
  const base = Bun.JSONC.parse(readFileSync(join(context.dir, "wrangler.jsonc"), "utf8")) as Record<string, unknown>;
  const config = { ...base, kv_namespaces: [{ binding: "EDITIONS", id: await kvId() }], secrets: undefined, workers_dev: true };
  writeFileSync(cloudConfig(context), JSON.stringify(config, null, 2));
  const deployed = await run([WRANGLER, "deploy", "--config", cloudConfig(context)]);
  // The secret goes in on standard input, so it never shows up in your shell history.
  for (const [name, value] of Object.entries({ ANTHROPIC_API_KEY: need("ANTHROPIC_API_KEY"), PUBLISH_TOKEN: token })) {
    await run([WRANGLER, "secret", "put", name, "--config", cloudConfig(context)], { input: value, quiet: true });
  }
  const url = deployed.out.match(/https:\/\/\S+\.workers\.dev/)?.[0];
  if (!url) throw new Error("wrangler did not print a workers.dev address.");
  await waitFor(`${url}/healthz`, 180);
  return url;
}

async function pageScripts(url: string): Promise<string> {
  const html = await (await fetch(url, { signal: AbortSignal.timeout(15_000) })).text();
  const sources = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((found) => new URL(found[1], `${url}/`).href);
  expect(sources.length > 0, "the page loads and has a script");
  const bodies = await Promise.all(sources.map(async (source) => (await fetch(source, { signal: AbortSignal.timeout(15_000) })).text()));
  return bodies.join("\n");
}

const target: Target = {
  name: "edge",
  folder: "01-edge",
  apps: ["teammates"],
  cloud: true,

  async up(context) {
    await buildPage(context);
    const token = crypto.randomUUID();
    writeFileSync(tokenFile(context), token, { mode: 0o600 });
    const url = context.where === "local" ? await startLocal(context, token) : await deployCloud(context, token);
    writeFileSync(urlFile(context), url);
    step(`open ${url}`);
  },

  async verify(context) {
    const url = site(context);
    const scripts = await pageScripts(url);
    expect(!scripts.includes("sk-ant-"), "no model key inside the page script");

    const anonymous = await fetch(`${url}/api/publish`, { method: "POST", signal: AbortSignal.timeout(15_000) });
    expect(anonymous.status === 401, "publishing without a token is refused");

    const token = readFileSync(tokenFile(context), "utf8");
    const published = await fetch(`${url}/api/publish`, { method: "POST", headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(90_000) });
    expect(published.status === 200, `publishing with the token works (status ${published.status})`);

    // The page's own rules decide whether the edition is readable.
    const { Edition } = await import(join(context.work, "news", "src", "edition.ts"));
    const today = await waitForJson(`${url}/data/today.json`);
    const edition = Edition.parse(today);
    expect(edition.cards.length >= 3, `today's edition has ${edition.cards.length} cards the page can read`);
    expect(edition.cards.every((card: { url: string }) => card.url.startsWith("https://huggingface.co/papers/")), "every card links to a real paper");
  },

  async shots(context) {
    return [{ name: "news", url: site(context) }];
  },

  async measure(context) {
    const url = site(context);
    const found = await timings(`${url}/data/today.json`, 50);
    const bundle = join(context.work, "news", "dist", "index.html");
    const notes = ["Times are for today.json, read from storage.", `Built page entry: ${statSync(bundle).size} bytes.`];
    if (context.where === "cloud") return { ...found, notes };
    // Restart once to time a start from nothing.
    const token = readFileSync(tokenFile(context), "utf8");
    stopServer(context.work);
    const started = Date.now();
    writeFileSync(urlFile(context), await startLocal(context, token));
    const coldStartMs = Date.now() - started;
    return { ...found, coldStartMs, idleMemoryMb: await serverMemoryMb(context.work), notes: [...notes, "Start time and memory are for the local dev server, not Cloudflare."] };
  },

  async down(context) {
    if (context.where === "cloud") {
      need("CLOUDFLARE_API_TOKEN");
      if (existsSync(cloudConfig(context))) await run([WRANGLER, "delete", "--config", cloudConfig(context), "--force"], { allowFail: true });
      const id = await kvId();
      if (id) await run([WRANGLER, "kv", "namespace", "delete", "--namespace-id", id], { input: "y\n" });
      expect(!(await kvId()), "the storage on Cloudflare is gone");
      rmSync(cloudConfig(context), { force: true });
    }
    stopServer(context.work);
    rmSync(context.work, { recursive: true, force: true });
  },
};

async function waitForJson(url: string): Promise<unknown> {
  await waitFor(url, 90);
  return (await fetch(url, { signal: AbortSignal.timeout(15_000) })).json();
}

export default target;
