// Turns the Render Blueprint into a compose file, so your laptop runs what Render would run.

export type EnvVar = { key: string; value?: string; sync?: boolean; generateValue?: boolean; fromDatabase?: { name: string; property: string } };
export type Blueprint = {
  services: { name: string; preDeployCommand?: string; healthCheckPath: string; envVars: EnvVar[] }[];
  databases: { name: string; postgresMajorVersion: string }[];
};
export type Options = { folder: string; port: number; naive: boolean };

export const IMAGE = "dw-paas-web";
const LABELS = { "dw.step": "paas" };
const DATABASE_IMAGE = "pgvector/pgvector:0.8.1-pg17";

// A secret is written as ${NAME}. Compose fills it in from memory, so no secret lands in a file.
export function envFor(vars: EnvVar[]): Record<string, string> {
  return Object.fromEntries(
    vars.map((one) => {
      if (one.value !== undefined) return [one.key, one.value];
      if (one.fromDatabase) return [one.key, `postgres://dw:dw@${one.fromDatabase.name}:5432/dw`];
      if (one.sync === false || one.generateValue) return [one.key, `\${${one.key}}`];
      throw new Error(`render.yaml: do not know how to fill ${one.key} on a laptop.`);
    }),
  );
}

export function composeFrom(blueprint: Blueprint, options: Options): object {
  const [web] = blueprint.services;
  const [database] = blueprint.databases;
  // Render gives every web service its own address in this variable. On a laptop, compose has to.
  const environment = { ...envFor(web.envVars), RENDER_EXTERNAL_URL: `http://localhost:${options.port}` };
  const ready = { [database.name]: { condition: "service_healthy" } };
  // THE NAIVE WAY: no step between the build and the traffic.
  const release = options.naive ? undefined : web.preDeployCommand;
  const check = `fetch('http://127.0.0.1:10000${web.healthCheckPath}').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))`;

  const services: Record<string, object> = {
    [database.name]: {
      image: DATABASE_IMAGE,
      labels: LABELS,
      environment: { POSTGRES_USER: "dw", POSTGRES_PASSWORD: "dw", POSTGRES_DB: "dw" },
      volumes: ["data:/var/lib/postgresql/data"],
      healthcheck: { test: ["CMD-SHELL", "pg_isready -U dw"], interval: "2s", retries: 30 },
    },
    web: {
      build: { context: options.folder, labels: LABELS },
      image: IMAGE,
      labels: LABELS,
      environment,
      ports: [`127.0.0.1:${options.port}:10000`],
      depends_on: release ? { ...ready, release: { condition: "service_completed_successfully" } } : ready,
      healthcheck: { test: ["CMD", "node", "-e", check], interval: "3s", retries: 30 },
    },
  };
  if (release) services.release = { image: IMAGE, pull_policy: "never", labels: LABELS, environment, command: ["sh", "-c", release], depends_on: ready };

  return { name: "dw-paas", services, volumes: { data: { labels: LABELS } }, networks: { default: { labels: LABELS } } };
}
