// CI runs the same gate you run, and walks every step it can.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./env.ts";
import { STEPS } from "./target.ts";

const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

test("pull requests and your own push run the gate", () => {
  expect(read(".github/workflows/check.yml")).toContain("bun run check");
  expect(read(".githooks/pre-push")).toContain("bun run check");
});

test("the nightly run walks every step except the ones that need a Mac", () => {
  const nightly = Bun.YAML.parse(read(".github/workflows/e2e.yml")) as { jobs: { steps: { strategy: { matrix: { step: string[] } } } } };
  expect(nightly.jobs.steps.strategy.matrix.step).toEqual(STEPS.filter((step) => step !== "vps" && step !== "paas"));
});

test("every action from outside is pinned to one commit", () => {
  const files = [".github/actions/tools/action.yml", ".github/workflows/check.yml", ".github/workflows/e2e.yml"];
  const used = files.flatMap((file) => [...read(file).matchAll(/uses: (\S+)/g)].map((match) => match[1]));
  expect(used.filter((one) => !one.startsWith("./") && !/@[0-9a-f]{40}$/.test(one))).toEqual([]);
});
