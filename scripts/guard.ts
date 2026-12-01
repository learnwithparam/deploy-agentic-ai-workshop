// The guard keeps your laptop healthy. It checks free memory before a step starts,
// and after "down" it proves that the step left nothing behind.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./env.ts";
import { output } from "./shell.ts";

const GIGABYTE = 1024 ** 3;
const LEAST_FREE = 3 * GIGABYTE;
const LOW_SWAP = 1 * GIGABYTE;
const COMFORTABLE_FREE = 5 * GIGABYTE;
// A small pinned image, used to read the memory of the Linux machine Docker runs in.
const PROBE = "busybox:musl@sha256:80e38f9a1b39188b8bdb28879178edb322a4402b081a9aedda1924609decd6f6";

// dockerFreeBytes is the memory left inside Docker's own Linux machine. On a Mac it is a separate limit.
export type Headroom = { freeBytes: number; swapFreeBytes: number | null; dockerFreeBytes: number | null };
// project is the compose project the container belongs to, or an empty string.
export type Container = { id: string; name: string; project?: string };
export type Snapshot = { containers: Container[] };
export type Resources = { containers: string[]; volumes: string[]; networks: string[]; images: string[]; machines: string[]; clusters: string[] };

export function headroomProblem(room: Headroom): string | undefined {
  const free = (room.freeBytes / GIGABYTE).toFixed(1);
  if (room.freeBytes < LEAST_FREE) return `only ${free} GB of memory is free; this step needs 3 GB`;
  // macOS grows swap when it must, so low swap only matters when memory is also tight.
  if (room.swapFreeBytes !== null && room.swapFreeBytes < LOW_SWAP && room.freeBytes < COMFORTABLE_FREE) {
    return `swap is nearly full and only ${free} GB of memory is free`;
  }
  if (room.dockerFreeBytes !== null && room.dockerFreeBytes < LEAST_FREE) {
    return `Docker has only ${(room.dockerFreeBytes / GIGABYTE).toFixed(1)} GB of memory free; this step needs 3 GB`;
  }
  return undefined;
}

export function leftovers(before: Snapshot, now: Snapshot, labelled: Resources): string[] {
  const known = new Set(before.containers.map((one) => one.id));
  // You may start other work while a step runs. A container in someone else's compose project is theirs.
  // Everything else that is new is ours, such as a function an emulator started.
  const theirs = (one: Container) => Boolean(one.project) && !one.project?.startsWith("dw-");
  const added = now.containers.filter((one) => !known.has(one.id) && !theirs(one)).map((one) => `container still here: ${one.name}`);
  const marked = Object.entries(labelled).flatMap(([kind, names]) => (names as string[]).map((name) => `${kind}: ${name}`));
  return [...added, ...marked];
}

async function lines(command: string[]): Promise<string[]> {
  const text = await output(command, { allowFail: true }).catch(() => "");
  return text.split("\n").filter(Boolean);
}

export function availableBytes(meminfo: string): number {
  return Number(meminfo.match(/MemAvailable:\s+(\d+)/)?.[1] ?? 0) * 1024;
}

export async function readHeadroom(): Promise<Headroom> {
  // On Linux, Docker shares the memory of your machine.
  if (process.platform !== "darwin") return { freeBytes: availableBytes(readFileSync("/proc/meminfo", "utf8")), swapFreeBytes: null, dockerFreeBytes: null };
  const total = Number(await output(["sysctl", "-n", "hw.memsize"]));
  const pressure = await output(["memory_pressure"]);
  const percent = Number(pressure.match(/free percentage:\s*(\d+)%/)?.[1] ?? 0);
  const swap = await output(["sysctl", "-n", "vm.swapusage"]);
  const swapFree = Number(swap.match(/free = ([\d.]+)M/)?.[1] ?? 0);
  const inside = await output(["docker", "run", "--rm", PROBE, "cat", "/proc/meminfo"]);
  return { freeBytes: (total * percent) / 100, swapFreeBytes: swapFree * 1024 * 1024, dockerFreeBytes: availableBytes(inside) };
}

export async function snapshot(): Promise<Snapshot> {
  const format = '{{.ID}} {{.Names}} {{.Label "com.docker.compose.project"}}';
  const rows = await lines(["docker", "ps", "-a", "--format", format]);
  return { containers: rows.map((row) => row.split(" ")).map(([id, name, project]) => ({ id, name, project })) };
}

export async function labelled(stepName: string): Promise<Resources> {
  const filter = `label=dw.step=${stepName}`;
  const machines = await lines(["orb", "list", "--quiet"]);
  const clusters = await lines(["k3d", "cluster", "list", "--no-headers"]);
  return {
    containers: await lines(["docker", "ps", "-a", "--filter", filter, "--format", "{{.Names}}"]),
    volumes: await lines(["docker", "volume", "ls", "--filter", filter, "--format", "{{.Name}}"]),
    networks: await lines(["docker", "network", "ls", "--filter", filter, "--format", "{{.Name}}"]),
    images: await lines(["docker", "images", "--filter", filter, "--format", "{{.Repository}}:{{.Tag}}"]),
    machines: machines.filter((name) => name === `dw-${stepName}`),
    clusters: clusters.map((row) => row.split(/\s+/)[0]).filter((name) => name === `dw-${stepName}`),
  };
}

function baselineFile(stepName: string): string {
  return join(ROOT, ".dw", `baseline-${stepName}.json`);
}

export async function startGuard(stepName: string): Promise<void> {
  const problem = headroomProblem(await readHeadroom());
  if (problem) {
    const heavy = await lines(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}  {{.Name}}"]);
    throw new Error(`Not starting: ${problem}.\nRunning containers:\n${heavy.join("\n")}\nStop what you do not need, then try again.`);
  }
  mkdirSync(join(ROOT, ".dw"), { recursive: true });
  const file = baselineFile(stepName);
  if (!existsSync(file)) writeFileSync(file, JSON.stringify(await snapshot()));
}

export async function finishGuard(stepName: string): Promise<void> {
  const file = baselineFile(stepName);
  const before: Snapshot = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : await snapshot();
  const found = leftovers(before, await snapshot(), await labelled(stepName));
  if (found.length > 0) throw new Error(`"${stepName}" left things behind:\n  ${found.join("\n  ")}`);
  rmSync(file, { force: true });
}
