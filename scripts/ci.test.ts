// CI runs the same gate you run, and nothing that costs money.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./env.ts";

const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

test("pull requests and your own push run the gate", () => {
  expect(read(".github/workflows/check.yml")).toContain("bun run check");
  expect(read(".githooks/pre-push")).toContain("bun run check");
});

// This is a repo to learn from. A run that calls a model would spend money, so none lives here.
test("no workflow runs on a timer, holds a key or deploys a step", () => {
  const workflows = readdirSync(join(ROOT, ".github", "workflows"));
  for (const file of workflows) expect(read(`.github/workflows/${file}`)).not.toMatch(/schedule:|secrets\.|bun run (up|walk|verify|record)/);
});

test("every action from outside is pinned to one commit", () => {
  const files = [".github/actions/tools/action.yml", ".github/workflows/check.yml"];
  const used = files.flatMap((file) => [...read(file).matchAll(/uses: (\S+)/g)].map((match) => match[1]));
  expect(used.filter((one) => !one.startsWith("./") && !/@[0-9a-f]{40}$/.test(one))).toEqual([]);
});
