// What makes this step safe, checked without a server.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lock } from "../../scripts/apps.ts";
import { checked } from "./server.ts";

const read = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");
type Compose = { services: Record<string, Record<string, unknown>> };
const compose = (file: string) => Bun.YAML.parse(read(file)) as Compose;

test("the image builds the pinned version of the app", () => {
  expect(read("Dockerfile")).toContain(`ARG APP_SHA=${lock().buildcamp.sha}`);
});

test("the fixed way restarts the app and the front door", () => {
  const { services } = compose("compose.yml");
  for (const name of ["app", "caddy"]) expect(services[name].restart).toBe("unless-stopped");
});

test("the naive way differs only in the restart rule", () => {
  for (const service of Object.values(compose("compose.naive.yml").services)) {
    expect(Object.keys(service).sort()).toEqual(["labels", "restart"]);
    expect(service.restart).toBe("no");
  }
});

test("only the app's sign-in pages of Keycloak are public", () => {
  const caddy = read("Caddyfile");
  expect(caddy).toContain("@signin path /realms/medinfo/* /resources/*");
  expect(caddy).not.toContain("/admin");
});

test("only a plain address and TLS line reach the shell script", () => {
  const good = { cloud: true, host: "root@example", site: "https://desk.example.com", tls: "" };
  expect(checked(good)).toEqual(good);
  expect(() => checked({ ...good, site: "https://x'; reboot; '" })).toThrow("VPS_SITE");
  expect(() => checked({ ...good, tls: "tls internal'; id" })).toThrow("VPS_TLS");
});
