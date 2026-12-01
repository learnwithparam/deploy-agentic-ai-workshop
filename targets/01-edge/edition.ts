// Today's edition: real research papers, put into plain words by a small model.
// Code supplies the title, link and source. The model only writes the summary.
import Anthropic from "@anthropic-ai/sdk";

export const FEED = "https://huggingface.co/api/daily_papers?limit=5";
export const MODEL = "claude-haiku-5-5";

export type Paper = { id: string; title: string; summary: string };
export type Summary = { paper: number; headline: string; bullets: string[]; whyItMatters: string; topic: string };
export type Card = { headline: string; bullets: string[]; whyItMatters: string; url: string; source: string; topic: string };
export type Edition = { day: string; publishedAt: string; cards: Card[] };

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["cards"],
  properties: {
    cards: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["paper", "headline", "bullets", "whyItMatters", "topic"],
        properties: {
          paper: { type: "integer" },
          headline: { type: "string" },
          bullets: { type: "array", items: { type: "string" } },
          whyItMatters: { type: "string" },
          topic: { type: "string" },
        },
      },
    },
  },
};

export async function readFeed(url: string = FEED): Promise<Paper[]> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`The paper feed answered ${response.status}.`);
  const rows = (await response.json()) as { paper: Paper }[];
  return rows.map((row) => ({ id: row.paper.id, title: row.paper.title, summary: row.paper.summary }));
}

export function cardsFrom(papers: Paper[], summaries: Summary[]): Card[] {
  return summaries.flatMap(({ paper, headline, bullets, whyItMatters, topic }) => {
    const found = papers[paper];
    if (!found) return [];
    return [{ headline, bullets, whyItMatters, topic, source: "Hugging Face Papers", url: `https://huggingface.co/papers/${found.id}` }];
  });
}

export async function writeEdition(apiKey: string, now: Date): Promise<Edition> {
  const papers = await readFeed();
  const client = new Anthropic({ apiKey });
  const list = papers.map((paper, number) => `Paper ${number}: ${paper.title}\n${paper.summary}`).join("\n\n");
  const answer = await client.messages.create({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: "Write one news card for each paper, for a busy developer. Use short, plain sentences and only facts from the paper summary. Give a headline, two or three bullets, why it matters, and a one-word topic.",
    messages: [{ role: "user", content: list }],
  });
  if (answer.stop_reason !== "end_turn") throw new Error(`The model stopped early: ${answer.stop_reason}.`);
  const text = answer.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  const cards = cardsFrom(papers, (JSON.parse(text) as { cards: Summary[] }).cards);
  if (cards.length === 0) throw new Error("The model returned no cards.");
  return { day: now.toISOString().slice(0, 10), publishedAt: now.toISOString(), cards };
}
