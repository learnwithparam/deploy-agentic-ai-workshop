// A dev server that keeps running after the command ends. "down" stops it and its children.
import { spawn } from "node:child_process";
import { existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { output } from "./shell.ts";

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

const pidFile = (work: string) => join(work, "server.pid");

export function logFile(work: string): string {
  return join(work, "server.log");
}

export function startServer(work: string, command: string[], env: Record<string, string>): void {
  stopServer(work);
  const log = openSync(logFile(work), "w");
  const child = spawn(command[0], command.slice(1), { detached: true, stdio: ["ignore", log, log], env: { ...process.env, ...env } });
  child.unref();
  writeFileSync(pidFile(work), String(child.pid));
}

export function stopServer(work: string): void {
  if (!existsSync(pidFile(work))) return;
  const pid = Number(readFileSync(pidFile(work), "utf8"));
  try {
    process.kill(-pid, "SIGTERM");
  } catch (error) {
    // ESRCH means it has already stopped.
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
  rmSync(pidFile(work), { force: true });
}

export async function serverMemoryMb(work: string): Promise<number> {
  const group = readFileSync(pidFile(work), "utf8").trim();
  const rows = await output(["ps", "-A", "-o", "pgid=,rss="]);
  const kilobytes = rows
    .split("\n")
    .map((row) => row.trim().split(/\s+/))
    .filter(([pgid]) => pgid === group)
    .reduce((sum, [, rss]) => sum + Number(rss), 0);
  return Math.round(kilobytes / 1024);
}
