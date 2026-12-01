// Every deployment step keeps the same promises.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadTarget } from "./dw.ts";
import { ROOT } from "./env.ts";
import { FOLDERS, type StepName, STEPS } from "./target.ts";

const built = STEPS.filter((step) => existsSync(join(ROOT, "targets", FOLDERS[step])));

test("every step of the ladder is built", () => {
  expect(built).toEqual([...STEPS]);
});

test("every folder in targets is a known step", () => {
  const known = Object.values(FOLDERS);
  expect(readdirSync(join(ROOT, "targets")).filter((folder) => !known.includes(folder))).toEqual([]);
});

test.each(built)("%s can go up, be checked, be measured and come down", async (step: StepName) => {
  const target = await loadTarget(step);
  expect(target.name).toBe(step);
  expect(target.folder).toBe(FOLDERS[step]);
  for (const action of [target.up, target.verify, target.measure, target.down]) expect(typeof action).toBe("function");
});

type Service = { labels?: Record<string, string>; build?: { labels?: Record<string, string> } | string };
type Compose = { services?: Record<string, Service>; volumes?: Record<string, { labels?: Record<string, string> } | null>; networks?: Record<string, { labels?: Record<string, string> } | null> };

test.each(built)("%s labels all it creates, so the guard can find it", (step: StepName) => {
  const folder = join(ROOT, "targets", FOLDERS[step]);
  const files = (readdirSync(folder, { recursive: true }) as string[]).filter((file) => /compose[\w.-]*\.ya?ml$/.test(file));
  for (const file of files) {
    const compose = Bun.YAML.parse(readFileSync(join(folder, file), "utf8")) as Compose;
    for (const [name, service] of Object.entries(compose.services ?? {})) {
      expect(service.labels?.["dw.step"], `${file}: service ${name}`).toBe(step);
      if (service.build) expect(typeof service.build === "object" && service.build.labels?.["dw.step"], `${file}: image of ${name}`).toBe(step);
    }
    for (const [kind, entries] of Object.entries({ volume: compose.volumes ?? {}, network: compose.networks ?? {} })) {
      for (const [name, entry] of Object.entries(entries)) expect(entry?.labels?.["dw.step"], `${file}: ${kind} ${name}`).toBe(step);
    }
  }
});

// A Dockerfile that downloads an app must ask for the version in apps.lock.json.
test("every Dockerfile builds the pinned version of its app", () => {
  const lock = JSON.parse(readFileSync(join(ROOT, "apps.lock.json"), "utf8")) as Record<string, { repo: string; sha: string }>;
  const files = (readdirSync(join(ROOT, "targets"), { recursive: true }) as string[]).filter((file) => file.endsWith("Dockerfile"));
  for (const file of files) {
    const text = readFileSync(join(ROOT, "targets", file), "utf8");
    const repo = text.match(/(https:\/\/github\.com\/\S+?\.git)#\$\{APP_SHA\}/)?.[1];
    if (!repo) continue;
    const pinned = Object.values(lock).find((app) => app.repo === repo)?.sha;
    expect(text.match(/ARG APP_SHA=(\w+)/)?.[1], file).toBe(pinned);
  }
});

// Going to a cloud is only a settings change, so the example settings file must list every name a step reads.
test("every setting a step reads is listed in the example settings file", () => {
  const example = readFileSync(join(ROOT, ".env.example"), "utf8");
  const listed = new Set([...example.matchAll(/^([A-Z][A-Z0-9_]+)=/gm)].map((found) => found[1]));
  const files = (readdirSync(join(ROOT, "targets"), { recursive: true }) as string[]).filter((file) => file.endsWith(".ts"));
  const read = files.flatMap((file) => [...readFileSync(join(ROOT, "targets", file), "utf8").matchAll(/\b(?:need|setting)\("([A-Z0-9_]+)"/g)].map((found) => found[1]));
  expect(read.length).toBeGreaterThan(0);
  expect([...new Set(read)].filter((name) => !listed.has(name))).toEqual([]);
});
