// Step 2: a managed platform that reads one file, render.yaml.
// Local: the same file becomes a compose file. Cloud: a Render Blueprint.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { need, setting } from "../../scripts/env.ts";
import { imageSizeMb, memoryMb, timings } from "../../scripts/load.ts";
import { expect, output, run, step, waitFor } from "../../scripts/shell.ts";
import type { Context, Target } from "../../scripts/target.ts";
import { type Blueprint, composeFrom, IMAGE } from "./blueprint.ts";

// The app's sign-in accepts this port on localhost, so the laptop uses it.
const PORT = 3102;
const BLUEPRINT_PAGE = "https://dashboard.render.com/blueprint/new?repo=https://github.com/learnwithparam/deploy-agentic-ai-workshop";

const composeFile = (context: Context) => join(context.work, "compose.json");
const secretFile = (context: Context) => join(context.work, "auth-secret");
const site = (context: Context) => (context.where === "cloud" ? need("RENDER_URL").replace(/\/$/, "") : `http://localhost:${PORT}`);

function secrets(context: Context): Record<string, string> {
  if (!existsSync(secretFile(context))) writeFileSync(secretFile(context), crypto.randomUUID() + crypto.randomUUID(), { mode: 0o600 });
  return { ANTHROPIC_API_KEY: need("ANTHROPIC_API_KEY"), OPENROUTER_API_KEY: need("OPENROUTER_API_KEY"), BETTER_AUTH_SECRET: readFileSync(secretFile(context), "utf8") };
}

function compose(context: Context, ...args: string[]) {
  return ["docker", "compose", "-f", composeFile(context), ...args];
}

async function upLocal(context: Context): Promise<void> {
  const blueprint = Bun.YAML.parse(readFileSync(join(context.dir, "render.yaml"), "utf8")) as Blueprint;
  writeFileSync(composeFile(context), JSON.stringify(composeFrom(blueprint, { folder: context.dir, port: PORT, naive: context.naive }), null, 2));
  const env = secrets(context);
  step("building the image");
  await run(compose(context, "build"), { env, quiet: true });
  step(context.naive ? "starting the web service, with no release step" : "running the release step, then the web service");
  await run(compose(context, "up", "--detach"), { env, quiet: true });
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

const target: Target = {
  name: "paas",
  folder: "02-paas",
  apps: [],
  cloud: true,

  async up(context) {
    if (context.where === "local") return upLocal(context);
    // Render creates a Blueprint from its dashboard. It reads render.yaml from the repo and asks for the two keys.
    step(`open ${BLUEPRINT_PAGE}`);
    step("choose targets/02-paas/render.yaml as the Blueprint path, paste both keys, then apply");
    step("when the deploy is live: RENDER_URL=<your address> DEPLOY_TO=cloud bun run verify paas");
  },

  async verify(context) {
    const url = site(context);
    const page = await fetch(url, { signal: AbortSignal.timeout(30_000), keepalive: false });
    expect(page.status === 200, `the courses page loads (status ${page.status})`);
    const courses = new Set([...(await page.text()).matchAll(/href="(https:\/\/www\.learnwithparam\.com\/courses\/[^"]+)"/g)].map((found) => found[1]));
    expect(courses.size >= 3, `the page lists ${courses.size} courses from the database`);

    if (context.where === "local") {
      // A platform calls your app by its public name and its health check by an address of its own.
      const named = await fetch(url, { headers: { host: "dw-site-assistant.onrender.com" }, signal: AbortSignal.timeout(30_000), keepalive: false });
      expect(named.status === 200, `the page also loads under a public hostname (status ${named.status})`);
    }

    const answer = await ask(url, "Which course teaches evaluating AI agents? Answer in one sentence.");
    expect(answer.status === 200, `the assistant takes a question (status ${answer.status})`);
    const reply = replyText(answer.body);
    expect(reply.length > 40, `the assistant answered: ${reply.slice(0, 160)}`);
  },

  async shots(context) {
    return [{ name: "courses", url: site(context) }];
  },

  async measure(context) {
    const url = site(context);
    const found = await timings(url, 50);
    const notes = ["Times are for the courses page, which reads the database."];
    if (context.where === "cloud") return { ...found, notes };
    const env = secrets(context);
    await run(compose(context, "stop", "web"), { env, quiet: true });
    const started = Date.now();
    await run(compose(context, "start", "web"), { env, quiet: true });
    await waitFor(url, 120);
    const coldStartMs = Date.now() - started;
    const idleMemoryMb = await memoryMb("paas");
    return { ...found, coldStartMs, idleMemoryMb, imageSizeMb: await imageSizeMb(IMAGE), notes: [...notes, "Memory is the web service and the database together, on your laptop."] };
  },

  async down(context) {
    if (context.where === "cloud") {
      step("in the Render dashboard, delete the web service dw-site-assistant, the database dw-site-db and the Blueprint");
      const url = setting("RENDER_URL");
      if (url) await waitFor(url, 600, (response) => response.status === 404);
      return;
    }
    // Compose only needs the names to exist while it takes things down.
    const env = { ANTHROPIC_API_KEY: "", OPENROUTER_API_KEY: "", BETTER_AUTH_SECRET: "" };
    if (existsSync(composeFile(context))) await run(compose(context, "down", "--volumes", "--remove-orphans"), { env, quiet: true, allowFail: true });
    if (await output(["docker", "images", "--quiet", IMAGE])) await run(["docker", "image", "rm", "--force", IMAGE], { quiet: true });
  },
};

export default target;
