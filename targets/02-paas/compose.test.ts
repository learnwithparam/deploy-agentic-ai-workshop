import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lock } from "../../scripts/apps.ts";
import { composeFor } from "./compose.ts";

const read = (name: string) => readFileSync(join(import.meta.dirname, name), "utf8");
type Service = { depends_on?: Record<string, unknown>; environment: Record<string, string> };
const build = (naive: boolean) => Bun.YAML.parse(composeFor(read("compose.yml"), naive)) as { services: Record<string, Service> };

test("only the fixed way runs a release step before the web service", () => {
  expect(build(false).services.web.depends_on).toHaveProperty("release");
  expect(Object.keys(build(true).services)).toEqual(["db", "web"]);
  expect(build(true).services.web.depends_on).not.toHaveProperty("release");
});

test("no secret is written into the compose file", () => {
  const { environment } = build(false).services.web;
  for (const name of ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "BETTER_AUTH_SECRET"]) expect(environment[name]).toBe(`\${${name}}`);
});

// render.yaml is the hosted alternative. It is not run here, so this keeps it from falling behind.
test("render.yaml names every setting the app gets from compose.yml", () => {
  const blueprint = Bun.YAML.parse(read("render.yaml")) as { services: { envVars: { key: string; value?: string }[] }[] };
  const { environment } = build(false).services.web;
  const rendered = blueprint.services[0].envVars;
  // Render tells the app its own address.
  const named = rendered.map((one) => one.key).sort();
  const needed = Object.keys(environment).filter((key) => key !== "PUBLIC_URL");
  expect(named).toEqual(needed.sort());
  for (const one of rendered) if (one.value !== undefined) expect(one.value, one.key).toBe(environment[one.key]);
});

test("the image builds the same app version as every other step", () => {
  expect(read("Dockerfile")).toContain(`ARG APP_SHA=${lock().bootcamp.sha}`);
});
