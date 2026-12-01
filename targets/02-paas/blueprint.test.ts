import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lock } from "../../scripts/apps.ts";
import { type Blueprint, composeFrom } from "./blueprint.ts";

const blueprint = Bun.YAML.parse(readFileSync(join(import.meta.dirname, "render.yaml"), "utf8")) as Blueprint;
type Compose = { services: Record<string, { labels: object; environment: Record<string, string> }> };
const build = (naive: boolean) => composeFrom(blueprint, { folder: import.meta.dirname, port: 3102, naive }) as Compose;

test("every service the blueprint creates carries the step label", () => {
  for (const service of Object.values(build(false).services)) expect(service.labels).toEqual({ "dw.step": "paas" });
});

test("only the fixed way runs a release step before the web service", () => {
  expect(Object.keys(build(false).services)).toContain("release");
  expect(Object.keys(build(true).services)).not.toContain("release");
});

test("no secret is written into the compose file", () => {
  const { environment } = build(false).services.web;
  expect(environment.ANTHROPIC_API_KEY).toBe("${ANTHROPIC_API_KEY}");
  expect(environment.BETTER_AUTH_SECRET).toBe("${BETTER_AUTH_SECRET}");
});

test("the image builds the same app version as every other step", () => {
  const dockerfile = readFileSync(join(import.meta.dirname, "Dockerfile"), "utf8");
  expect(dockerfile).toContain(`ARG APP_SHA=${lock().bootcamp.sha}`);
});
