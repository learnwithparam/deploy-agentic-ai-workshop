// Every built step has a lesson with one shape, and everything the lesson shows exists.
// Rendering uses mmdc: npm i -g @mermaid-js/mermaid-cli@11.6.0
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ROOT } from "./env.ts";
import { run } from "./shell.ts";
import { FOLDERS, type StepName, STEPS } from "./target.ts";

export const SHAPE = ["Problem", "What you build", "How it works", "Build it", "Prove it", "Stuck points", "Watch for", "Results", "Next"];

export function headingsOf(markdown: string): string[] {
  const outsideCode = markdown.replace(/^```[\s\S]*?^```/gm, "");
  return [...outsideCode.matchAll(/^## (.+)$/gm)].map((found) => found[1].trim());
}

export function shapeProblems(file: string, step: string, page: string, exists: (path: string) => boolean): string[] {
  const problems: string[] = [];
  if (headingsOf(page).join("|") !== SHAPE.join("|")) problems.push(`${file}: the "##" headings must be, in order: ${SHAPE.join(", ")}`);
  if (!/^```mermaid$/m.test(page)) problems.push(`${file}: draw how it works with a Mermaid diagram`);
  for (const command of ["up", "verify", "measure", "down"]) {
    if (!page.includes(`bun run ${command} ${step}`)) problems.push(`${file}: never says "bun run ${command} ${step}"`);
  }
  if (!page.includes("NAIVE=1")) problems.push(`${file}: show the broken way first, with NAIVE=1`);
  const links = [...page.matchAll(/!?\[[^\]]*\]\(([^)#\s]+)\)/g)].map((found) => found[1]).filter((link) => !/^https?:/.test(link));
  for (const link of links) if (!exists(join(dirname(file), link))) problems.push(`${file}: ${link} does not exist`);
  // A link to a cast is no use on GitHub: the recording has to play on the page itself.
  const plays = new RegExp(`!\\[[^\\]]*\\]\\(\\.\\./casts/${step}\\.gif\\)`);
  if (!plays.test(page)) problems.push(`${file}: show the recording on the page, ../casts/${step}.gif`);
  if (!links.some((link) => link.endsWith(".png"))) problems.push(`${file}: show at least one screenshot`);
  return problems;
}

async function renderProblems(file: string, page: string): Promise<string[]> {
  const folder = mkdtempSync(join(tmpdir(), "mmd-"));
  const problems: string[] = [];
  const blocks = [...page.matchAll(/^```mermaid\n([\s\S]*?)^```$/gm)].map((found) => found[1]);
  for (const [index, source] of blocks.entries()) {
    const input = join(folder, `${index}.mmd`);
    writeFileSync(input, source);
    const drawn = await run(["mmdc", "-q", "-p", join(ROOT, "scripts", "mermaid-puppeteer.json"), "-i", input, "-o", join(folder, `${index}.svg`)], { quiet: true, allowFail: true });
    if (drawn.code !== 0) problems.push(`${file}: diagram ${index + 1} does not render`);
  }
  return problems;
}

if (import.meta.main) {
  const exists = (path: string) => existsSync(join(ROOT, path));
  const readme = exists("README.md") ? readFileSync(join(ROOT, "README.md"), "utf8") : "";
  const problems: string[] = [];
  let pages = 0;
  for (const step of STEPS.filter((one: StepName) => exists(join("targets", FOLDERS[one])))) {
    const file = `docs/learner/${FOLDERS[step]}.md`;
    if (!exists(file)) {
      problems.push(`${file}: this step has no lesson`);
      continue;
    }
    pages++;
    const page = readFileSync(join(ROOT, file), "utf8");
    problems.push(...shapeProblems(file, step, page, exists), ...(await renderProblems(file, page)));
    if (!readme.includes(`(${file})`)) problems.push(`README.md: does not link ${file}`);
  }
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
  console.log(`Every built step has a lesson that shows real things: ${pages} pages.`);
}
