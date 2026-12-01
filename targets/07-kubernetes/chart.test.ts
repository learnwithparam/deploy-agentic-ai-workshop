// The chart, the setup patch and the target must agree on the ports a browser opens.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Values = { keycloakBrowser: number; processes: { name: string; port?: number; browser?: number; nodePort?: number }[] };
const read = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");
const values = Bun.YAML.parse(read("chart/values.yaml")) as Values;

test("the browser opens each app port plus 10000, as the setup patch writes it", () => {
  const open = values.processes.filter((one) => one.browser);
  expect(open.map((one) => one.name)).toEqual(["lmail", "ldrive", "quirkbooks", "web"]);
  for (const one of open) expect(one.browser, one.name).toBe(one.port! + 10000);
  expect(values.keycloakBrowser).toBe(8190 + 10000);
  expect(read("image/patch-setup.ts")).toContain("port + 10000");
});

test("every port the browser opens leads to a service in the chart", () => {
  const platform = read("chart/templates/platform.yaml");
  expect(platform).toContain("nodePort: 30190");
  for (const one of values.processes.filter((each) => each.browser)) expect(one.nodePort, one.name).toBeGreaterThan(30000);
});

test("the setup image takes the app image's name, so it also builds under your registry's name", () => {
  expect(read("Dockerfile")).toContain("FROM ${APP_IMAGE}");
  expect(read("target.ts")).toContain("`APP_IMAGE=${tags.app}`");
});
