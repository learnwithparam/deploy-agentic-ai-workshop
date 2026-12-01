// The few Coolify API calls this step needs. The same calls work on any Coolify, local or not.
export type Coolify = { url: string; token: string };
export type Service = { uuid: string; name: string; status: string };
type Named = { uuid: string; name: string };

export const NAME = "dw-paas";
const ENVIRONMENT = "production";

export async function call<T>(coolify: Coolify, method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${coolify.url}/api/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${coolify.token}`, "content-type": "application/json", accept: "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
    keepalive: false,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Coolify ${method} ${path}: status ${response.status} ${text.slice(0, 300)}`);
  return JSON.parse(text) as T;
}

export async function findService(coolify: Coolify): Promise<Service | undefined> {
  return (await call<Service[]>(coolify, "GET", "/services")).find((one) => one.name === NAME);
}

async function projectId(coolify: Coolify): Promise<string> {
  const found = (await call<Named[]>(coolify, "GET", "/projects")).find((one) => one.name === NAME);
  return found?.uuid ?? (await call<Named>(coolify, "POST", "/projects", { name: NAME })).uuid;
}

// Takes away the service, then its project. Coolify removes a service in the background, and it
// refuses to delete a project that still holds one. So we ask again until it agrees.
export async function removeAll(coolify: Coolify, seconds = 180): Promise<void> {
  const service = await findService(coolify);
  if (service) await call(coolify, "DELETE", `/services/${service.uuid}?delete_volumes=true`);
  const project = (await call<Named[]>(coolify, "GET", "/projects")).find((one) => one.name === NAME);
  if (!project) return;
  const until = Date.now() + seconds * 1000;
  for (;;) {
    try {
      await call(coolify, "DELETE", `/projects/${project.uuid}`);
      return;
    } catch (error) {
      if (Date.now() > until) throw error;
      await Bun.sleep(2000);
    }
  }
}

async function serverId(coolify: Coolify, wanted: string): Promise<string> {
  if (wanted) return wanted;
  const servers = await call<Named[]>(coolify, "GET", "/servers");
  if (servers.length !== 1) throw new Error(`Coolify has ${servers.length} servers. Say which one with COOLIFY_SERVER_UUID.`);
  return servers[0].uuid;
}

// Creates the service the first time, and updates it after that. Then sets its variables and deploys.
export async function deployService(coolify: Coolify, compose: string, variables: Record<string, string>, server = ""): Promise<string> {
  const docker_compose_raw = Buffer.from(compose).toString("base64");
  const existing = await findService(coolify);
  let uuid = existing?.uuid;
  if (uuid) await call(coolify, "PATCH", `/services/${uuid}`, { docker_compose_raw });
  else {
    const body = { name: NAME, server_uuid: await serverId(coolify, server), project_uuid: await projectId(coolify), environment_name: ENVIRONMENT, docker_compose_raw, instant_deploy: false };
    uuid = (await call<{ uuid: string }>(coolify, "POST", "/services", body)).uuid;
  }
  await call(coolify, "PATCH", `/services/${uuid}/envs/bulk`, { data: Object.entries(variables).map(([key, value]) => ({ key, value })) });
  await call(coolify, "POST", `/services/${uuid}/start`);
  return uuid;
}

// The dashboard page for the service, for a person to look at.
export async function dashboardPage(coolify: Coolify): Promise<string> {
  const project = await projectId(coolify);
  const { environments } = await call<{ environments: Named[] }>(coolify, "GET", `/projects/${project}`);
  const environment = environments.find((one) => one.name === ENVIRONMENT);
  const service = await findService(coolify);
  if (!environment || !service) throw new Error("Coolify has no service of ours yet. Run bun run up paas first.");
  return `${coolify.url}/project/${project}/environment/${environment.uuid}/service/${service.uuid}`;
}
