// Small helpers: run a command, wait for a page, print in colour.
import { ROOT } from "./env.ts";

export type RunOptions = { cwd?: string; env?: Record<string, string>; quiet?: boolean; allowFail?: boolean; input?: string };
export type RunResult = { code: number; out: string };

export const green = (text: string) => `\x1b[32m${text}\x1b[0m`;
export const yellow = (text: string) => `\x1b[33m${text}\x1b[0m`;
export const red = (text: string) => `\x1b[31m${text}\x1b[0m`;
export const bold = (text: string) => `\x1b[1m${text}\x1b[0m`;

export function step(text: string) {
  console.log(`${bold("→")} ${text}`);
}

export function passed(text: string) {
  console.log(`${green("✓")} ${text}`);
}

export async function run(command: string[], options: RunOptions = {}): Promise<RunResult> {
  const child = Bun.spawn(command, {
    cwd: options.cwd ?? ROOT,
    env: { ...(process.env as Record<string, string>), ...options.env },
    stdin: options.input === undefined ? "ignore" : new TextEncoder().encode(options.input),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  const both = `${out}${err}`;
  if (!options.quiet && both.trim()) console.log(both.trimEnd());
  if (code !== 0 && !options.allowFail) throw new Error(`${command.join(" ")} failed (${code})\n${both.slice(-3000)}`);
  return { code, out: out.trim() };
}

export async function output(command: string[], options: RunOptions = {}): Promise<string> {
  const result = await run(command, { quiet: true, ...options });
  return result.out;
}

export async function waitFor(url: string, seconds = 90, wanted: (response: Response) => boolean = (response) => response.ok, init: RequestInit = {}): Promise<number> {
  const started = Date.now();
  let last = "no answer";
  while (Date.now() - started < seconds * 1000) {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(5000), redirect: "manual", keepalive: false });
      if (wanted(response)) return Date.now() - started;
      last = `status ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await Bun.sleep(500);
  }
  throw new Error(`${url} did not answer in ${seconds}s (${last}).`);
}

export function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`${red("check failed")}: ${message}`);
  passed(message);
}
