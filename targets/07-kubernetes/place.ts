// Where the chart goes: a k3d cluster on your laptop, or your own cluster. Only this differs.
import { join } from "node:path";
import { deployTo, need } from "../../scripts/env.ts";
import { output, run, waitFor } from "../../scripts/shell.ts";
import type { Context } from "../../scripts/target.ts";

// Everything on your own cluster sits in this one namespace, so removing it removes the step.
const NAMESPACE = "dw-kubernetes";

export type Door = { service: string; local: number; port: number };

export const onYourCluster = () => deployTo() === "cloud";

export function images(): { app: string; setup: string } {
  // K8S_IMAGE_REPO is such as ghcr.io/yourname
  const repo = onYourCluster() ? `${need("K8S_IMAGE_REPO")}/` : "";
  return { app: `${repo}dw-kubernetes-app:1`, setup: `${repo}dw-kubernetes-setup:1` };
}

// kubectl and helm only ever see this one file, so your other clusters are never touched.
export const clusterFile = (context: Context) => (onYourCluster() ? need("K8S_KUBECONFIG") : join(context.work, "kubeconfig"));

export const inNamespace = () => (onYourCluster() ? ["--namespace", NAMESPACE] : []);

// Chart values that differ on your own cluster: pull from your registry and open nothing to the internet.
export function chartValues(): string[] {
  if (!onYourCluster()) return [];
  const { app, setup } = images();
  return [`apps.image=${app}`, `setup.image=${setup}`, "pullPolicy=Always", "nodePorts=false"];
}

export async function pushImages() {
  const { app, setup } = images();
  for (const image of [app, setup]) await run(["docker", "push", image], { quiet: true });
}

export async function createNamespace(context: Context) {
  const env = { KUBECONFIG: clusterFile(context) };
  const made = await output(["kubectl", "get", "namespace", NAMESPACE, "--ignore-not-found", "--output", "name"], { env });
  if (made) return;
  await run(["kubectl", "create", "namespace", NAMESPACE], { env, quiet: true });
}

export async function removeNamespace(context: Context) {
  await run(["kubectl", "delete", "namespace", NAMESPACE, "--ignore-not-found", "--timeout=300s"], { env: { KUBECONFIG: clusterFile(context) }, quiet: true });
}

const opened = new Set<number>();

// Your browser reaches your own cluster through kubectl. The doors close when the command ends.
export async function openDoors(context: Context, doors: Door[]) {
  if (!onYourCluster()) return;
  for (const { service, local, port } of doors) {
    if (opened.has(local)) continue;
    const command = ["kubectl", ...inNamespace(), "port-forward", `service/${service}`, `${local}:${port}`];
    const child = Bun.spawn(command, { env: { ...process.env, KUBECONFIG: clusterFile(context) }, stdout: "ignore", stderr: "ignore" });
    child.unref();
    process.on("exit", () => child.kill());
    opened.add(local);
    // Any answer at all means the door is open.
    await waitFor(`http://localhost:${local}/`, 60, () => true);
  }
}
