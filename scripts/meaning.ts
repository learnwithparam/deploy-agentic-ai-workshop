// Does each sentence mean something to a beginner? A verb check cannot tell: "The page is only files" has a verb.
// A small model reads every line once and its verdict is committed, so the check itself never calls a model.
// This file is the judge. In the canvas, meaning-canvas.ts feeds it every drawing.
// Run on its own with bun, it reads Markdown.
//   bun scripts/meaning.ts --md README.md docs/learner            judges the new sentences.
//   bun scripts/meaning.ts --check --md README.md docs/learner    fails on an unjudged or failing one.
// The sync-drawings script in the canvas copies this file into the deploy repo. Change it there only.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

// Bump this when the rubric text changes, so every line is judged again.
export const RUBRIC_VERSION = 3;

export const RUBRIC = `You check sentences from a course for beginners. Each sentence comes with the title of the page it sits on. Some also come with the text just before them.

Decide one thing: can a beginner tell what the sentence says? Judge the meaning, never the style.

A sentence fails only if one of these is true:
1. A vague or made-up word stands where a real thing should be, so the reader cannot tell what it is. Examples: "shape", "habit", "trait", "things", "stuff", "long work", "a little code", "the edge".
2. Two parts of the sentence do not fit together, such as a "but" or a "so" that does not follow.
3. The sentence is so cut down that a reader cannot tell what happens.

Everything else passes. All of these are normal English and pass:
- A program, a file, a page or a message doing something, such as a rules file guiding an agent or a draft waiting for a person.
- A passive sentence or a state, such as a request being turned down.
- A definition, or a sentence that says what something is like.
- A thing named with "the", "it" or "they". The reader has seen the title, the earlier text and the earlier pages.
- A list item, a lead-in ending in a colon, or an instruction to the reader.
- A technical word or a product name. The course explains those elsewhere.

When you are unsure, pass the sentence.
If the verdict is "fail", write in gap one plain sentence that says what a reader cannot tell. If the sentence passes, gap is "".
Return every sentence exactly as you received it.`;

const MODEL = "claude-haiku-5-5";
const MOST_LINES_IN_ONE_REQUEST = 40;
const REQUESTS_AT_ONCE = 4;

export type Line = { context: string; sentence: string; where: string; before?: string };
export type Verdict = { sentence: string; verdict: "pass" | "fail"; gap: string };
export type Gold = { context: string; sentence: string; verdict: "pass" | "fail" };

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["results"],
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["sentence", "verdict", "gap"],
        properties: {
          sentence: { type: "string" },
          verdict: { type: "string", enum: ["pass", "fail"] },
          gap: { type: "string" },
        },
      },
    },
  },
} as const;

const DATA = join(import.meta.dir, "..", "data");
const VERDICTS = join(DATA, "meaning.json");

export function keyOf(line: { context: string; sentence: string; before?: string }): string {
  return createHash("sha256").update([RUBRIC_VERSION, line.context, line.sentence, line.before ?? ""].join("\n")).digest("hex");
}

export function readJson<Shape>(path: string, missing: Shape): Shape {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Shape) : missing;
}

export function readVerdicts(): Record<string, Verdict> {
  return readJson<Record<string, Verdict>>(VERDICTS, {});
}

// Sorted by key, one entry a line, so a diff shows only the lines that changed.
export function writeVerdicts(verdicts: Record<string, Verdict>) {
  const rows = Object.keys(verdicts).sort().map((key) => `${JSON.stringify(key)}: ${JSON.stringify(verdicts[key])}`);
  mkdirSync(DATA, { recursive: true });
  writeFileSync(VERDICTS, `{\n${rows.join(",\n")}\n}\n`);
}

// The same sentence under the same title is judged once.
export function unique(lines: Line[]): Line[] {
  return [...new Map(lines.map((line) => [keyOf(line), line])).values()];
}

// Lines under one title go to the judge together, which helps it read a short title.
function batchesOf(lines: Line[]): Line[][] {
  const byContext = new Map<string, Line[]>();
  for (const line of lines) byContext.set(line.context, [...(byContext.get(line.context) ?? []), line]);
  return [...byContext.values()].flatMap((group) => {
    const batches: Line[][] = [];
    for (let start = 0; start < group.length; start += MOST_LINES_IN_ONE_REQUEST) batches.push(group.slice(start, start + MOST_LINES_IN_ONE_REQUEST));
    return batches;
  });
}

type Spend = { dollars: number; requests: number };

// The judge is the claude CLI in print mode, so it runs on the signed-in subscription and needs no API key.
// No tools, no MCP, no hooks, no saved session, and a neutral folder so no CLAUDE.md is read.
async function createJudge(spend: Spend) {
  const cwd = mkdtempSync(join(tmpdir(), "meaning-"));
  const args = [
    "-p", "--model", MODEL, "--output-format", "json", "--system-prompt", RUBRIC,
    "--json-schema", JSON.stringify(SCHEMA), "--tools", "", "--strict-mcp-config",
    "--disable-slash-commands", "--no-session-persistence", "--setting-sources", "",
  ];
  return async (batch: Line[]): Promise<Verdict[]> => {
    const asked = batch.map((line) => ({ page: line.context, earlier: line.before, sentence: line.sentence }));
    const child = Bun.spawn(["claude", ...args], { cwd, stdin: new Blob([JSON.stringify(asked)]), stdout: "pipe", stderr: "pipe", env: { ...process.env, ANTHROPIC_API_KEY: "", ANTHROPIC_SMALL_FAST_MODEL: MODEL } });
    const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
    if ((await child.exited) !== 0) throw new Error(`the judge failed: ${(err || out).slice(0, 400)}`);
    const reply = JSON.parse(out) as { is_error?: boolean; result?: string; structured_output?: { results: Verdict[] }; total_cost_usd?: number };
    if (reply.is_error) throw new Error(`the judge failed: ${reply.result ?? "no detail"}`);
    spend.requests += 1;
    spend.dollars += reply.total_cost_usd ?? 0;
    const results = reply.structured_output?.results ?? (reply.result ? (JSON.parse(reply.result) as { results: Verdict[] }).results : undefined);
    if (!results) throw new Error("the judge sent no results");
    return results;
  };
}

// Judges the lines and hands each verdict to keep. A line the judge drops or rewrites is sent once more.
export async function judge(lines: Line[], keep: (line: Line, verdict: Verdict) => void, save: () => void) {
  const cap = Number(process.env.MEANING_CAP_USD ?? 2);
  const spend: Spend = { dollars: 0, requests: 0 };
  const ask = await createJudge(spend);
  const missed: Line[] = [];
  const queue = batchesOf(lines);
  const worker = async () => {
    for (let batch = queue.shift(); batch; batch = queue.shift()) {
      let waiting = batch;
      for (let attempt = 0; attempt < 2 && waiting.length > 0; attempt++) {
        if (spend.dollars >= cap) throw new Error(`spent $${spend.dollars.toFixed(3)}, over the $${cap} cap (MEANING_CAP_USD)`);
        const results = await ask(waiting);
        waiting = waiting.filter((line) => {
          const found = results.find((result) => result.sentence === line.sentence);
          if (found) keep(line, { sentence: line.sentence, verdict: found.verdict, gap: found.verdict === "pass" ? "" : found.gap });
          return !found;
        });
      }
      missed.push(...waiting);
      save();
    }
  };
  try {
    await Promise.all(Array.from({ length: REQUESTS_AT_ONCE }, worker));
  } finally {
    save();
    console.log(`meaning: ${spend.requests} requests to ${MODEL}, $${spend.dollars.toFixed(4)}`);
  }
  if (missed.length > 0) throw new Error(`the judge returned no verdict for:\n${missed.map((line) => `  ${line.sentence}`).join("\n")}`);
}

function describe(line: Line, gap: string): string {
  return `${line.where}: "${line.sentence}"\n    ${gap}`;
}

export type Source = { lines: Line[]; gold: Gold[] };

const goldLines = (gold: Gold[]): Line[] => gold.map((entry) => ({ context: entry.context, sentence: entry.sentence, where: "data/meaning-gold.json" }));

// The check. It reads committed verdicts only.
export function problemsIn(source: Source, verdicts: Record<string, Verdict>): string[] {
  const lines = unique(source.lines);
  const problems: string[] = [];
  for (const line of lines) {
    const found = verdicts[keyOf(line)];
    if (!found) problems.push(`${line.where}: not judged, run bun run meaning: "${line.sentence}"`);
    else if (found.verdict === "fail") problems.push(describe(line, found.gap));
  }
  for (const entry of source.gold) {
    const found = verdicts[keyOf(entry)];
    if (!found) problems.push(`data/meaning-gold.json: not judged, run bun run meaning: "${entry.sentence}"`);
    else if (found.verdict !== entry.verdict) problems.push(`data/meaning-gold.json: the judge says ${found.verdict}, the gold says ${entry.verdict}: "${entry.sentence}"`);
  }
  const live = new Set([...lines, ...goldLines(source.gold)].map(keyOf));
  const stale = Object.keys(verdicts).filter((key) => !live.has(key));
  if (stale.length > 0) problems.push(`data/meaning.json: ${stale.length} verdicts belong to no line, run bun run meaning`);
  return problems;
}

// Judges what has no verdict yet and drops the verdicts of lines that are gone.
export async function judgeNew(source: Source): Promise<Line[]> {
  const everything = unique([...source.lines, ...goldLines(source.gold)]);
  const live = new Set(everything.map(keyOf));
  const verdicts = Object.fromEntries(Object.entries(readVerdicts()).filter(([key]) => live.has(key)));
  const waiting = everything.filter((line) => !verdicts[keyOf(line)]);
  console.log(`meaning: ${everything.length} lines, ${waiting.length} to judge`);
  const keep = (line: Line, verdict: Verdict) => void (verdicts[keyOf(line)] = verdict);
  if (waiting.length > 0) await judge(waiting, keep, () => writeVerdicts(verdicts));
  writeVerdicts(verdicts);
  return unique(source.lines).filter((line) => verdicts[keyOf(line)]?.verdict === "fail");
}

export async function run(source: Source, check: boolean) {
  if (!check) {
    const failed = await judgeNew(source);
    const verdicts = readVerdicts();
    for (const line of failed) console.log(describe(line, verdicts[keyOf(line)]!.gap));
    console.log(`meaning: ${failed.length} lines fail`);
    return;
  }
  const problems = problemsIn(source, readVerdicts());
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`meaning: ${unique(source.lines).length} lines mean something`);
}

const SENTENCES_OF_CONTEXT = 3;

// A heading, a table, a picture or code is not a sentence. Each sentence goes with the few before it.
export function sentencesInMarkdown(file: string, text: string): Line[] {
  const lines: Line[] = [];
  let context = file;
  let paragraph: string[] = [];
  let earlier: string[] = [];
  let fenced = false;
  const close = () => {
    const joined = paragraph.join(" ").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "");
    for (const sentence of joined.split(/(?<=[.!?])\s+/)) {
      if (!/[A-Za-z]/.test(sentence)) continue;
      lines.push({ context, sentence: sentence.trim(), where: file, before: earlier.slice(-SENTENCES_OF_CONTEXT).join(" ") });
      earlier.push(sentence.trim());
    }
    paragraph = [];
  };
  for (const raw of text.replace(/<!--[\s\S]*?-->/g, "").split("\n")) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      close();
      fenced = !fenced;
    } else if (fenced) continue;
    else if (line.startsWith("#")) {
      close();
      context = line.replace(/^#+\s*/, "");
      earlier = [];
    } else if (line === "" || line.startsWith("|") || line.startsWith("<")) close();
    else {
      if (/^([-*>]|\d+\.)\s/.test(line)) close();
      paragraph.push(line.replace(/^([-*>]|\d+\.)\s+/, ""));
    }
  }
  close();
  return lines;
}

function markdownUnder(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).sort().filter((name) => name.endsWith(".md")).map((name) => join(path, name));
}

export function markdownLines(paths: string[]): Line[] {
  return paths.flatMap(markdownUnder).flatMap((path) => sentencesInMarkdown(relative(process.cwd(), path), readFileSync(path, "utf8")));
}

if (import.meta.main) {
  const from = process.argv.indexOf("--md");
  const paths = from < 0 ? [] : process.argv.slice(from + 1);
  if (paths.length === 0) throw new Error("name the Markdown to read: bun scripts/meaning.ts --md README.md docs/learner");
  await run({ lines: markdownLines(paths), gold: [] }, process.argv.includes("--check"));
}
