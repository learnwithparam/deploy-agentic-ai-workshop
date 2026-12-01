// One Worker at the edge. It serves the news page and keeps the model key to itself.
import { type Edition, writeEdition } from "./edition.ts";

type Env = { ASSETS: Fetcher; EDITIONS: KVNamespace; ANTHROPIC_API_KEY: string; PUBLISH_TOKEN: string };

const DATA = /^\/data\/(today|days|\d{4}-\d{2}-\d{2})\.json$/;

async function publish(env: Env): Promise<Edition> {
  const edition = await writeEdition(env.ANTHROPIC_API_KEY, new Date());
  const days: string[] = (await env.EDITIONS.get("days", "json")) ?? [];
  const text = JSON.stringify(edition);
  await env.EDITIONS.put(edition.day, text);
  await env.EDITIONS.put("today", text);
  await env.EDITIONS.put("days", JSON.stringify([...new Set([edition.day, ...days])]));
  return edition;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/healthz") return Response.json({ ok: true });

    if (pathname === "/api/publish" && request.method === "POST") {
      // Without a token anyone could spend your model budget.
      if (!env.PUBLISH_TOKEN || request.headers.get("authorization") !== `Bearer ${env.PUBLISH_TOKEN}`) {
        return Response.json({ error: "Sign-in needed." }, { status: 401 });
      }
      const edition = await publish(env);
      return Response.json({ day: edition.day, cards: edition.cards.length });
    }

    const wanted = pathname.match(DATA)?.[1];
    if (wanted) {
      const stored = await env.EDITIONS.get(wanted);
      if (!stored) return Response.json({ error: "No news yet." }, { status: 404 });
      return new Response(stored, { headers: { "content-type": "application/json", "cache-control": "no-cache" } });
    }

    return env.ASSETS.fetch(request);
  },
};
