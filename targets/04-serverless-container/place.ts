// Where the step runs: floci-gcp on your laptop, or your Google Cloud project. Only this file differs.
import { join } from "node:path";
import { deployTo, need, setting } from "../../scripts/env.ts";
import { output } from "../../scripts/shell.ts";
import type { Context } from "../../scripts/target.ts";

const FLOCI = "http://localhost:4588";
const AGENT_NAME = "dw-expense-agent";
const PAGE_NAME = "dw-expense-page";
const TOPIC = "dw-expense-reports";

export type Place = {
  cloud: boolean;
  project: string;
  region: string;
  images: { agent: string; page: string };
};

export function place(naive: boolean): Place {
  if (deployTo() === "local") return { cloud: false, project: "floci-local", region: "us-east1", images: { agent: `${AGENT_NAME}:local`, page: `${PAGE_NAME}:local` } };
  // Your own Artifact Registry folder, such as us-east1-docker.pkg.dev/my-project/dw
  const repo = need("GCP_IMAGE_REPO");
  const tag = naive ? "naive" : "1";
  return { cloud: true, project: need("GCP_PROJECT"), region: setting("GCP_REGION", "us-east1"), images: { agent: `${repo}/expense-agent:${tag}`, page: `${repo}/expense-page:${tag}` } };
}

export const infra = (context: Context) => join(context.dir, "infra");
export const stateFile = (context: Context) => join(context.work, "terraform.tfstate");

export type Doors = {
  agent: string;
  page: string;
  publish: string;
  // What each address asks you to show. Empty on your laptop.
  asUser: Record<string, string>;
  asAdmin: Record<string, string>;
};

let found: Doors | undefined;

export async function doors(context: Context): Promise<Doors> {
  if (found) return found;
  const { cloud, project, region } = place(context.naive);
  const topic = `projects/${project}/topics/${TOPIC}:publish`;
  if (!cloud) {
    const services = `${FLOCI}/run/v2/projects/${project}/locations/${region}/services`;
    return (found = { agent: `${services}/${AGENT_NAME}`, page: `${services}/${PAGE_NAME}`, publish: `${FLOCI}/v1/${topic}`, asUser: {}, asAdmin: {} });
  }
  const read = (name: string) => output(["terraform", `-chdir=${infra(context)}`, "output", `-state=${stateFile(context)}`, "-raw", name]);
  const bearer = async (kind: "identity" | "access") => ({ authorization: `Bearer ${await output(["gcloud", "auth", `print-${kind}-token`])}` });
  // Both services are private. You call them as yourself.
  return (found = { agent: await read("agent"), page: await read("page"), publish: `https://pubsub.googleapis.com/v1/${topic}`, asUser: await bearer("identity"), asAdmin: await bearer("access") });
}
