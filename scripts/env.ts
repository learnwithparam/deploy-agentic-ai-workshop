// Settings come from the process. Bun loads your local settings file for you.
import { join } from "node:path";

export const ROOT = join(import.meta.dir, "..");

export function setting(name: string, fallback = ""): string {
  return process.env[name] || fallback;
}

export function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing. Add it to your settings file, or set it before the command.`);
  return value;
}

export type Where = "local" | "cloud";

export function deployTo(): Where {
  const where = setting("DEPLOY_TO", "local");
  if (where !== "local" && where !== "cloud") throw new Error(`DEPLOY_TO must be local or cloud, not "${where}".`);
  return where;
}
