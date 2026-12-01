// Which server this step talks to. Your laptop's machine by default, any server you name when DEPLOY_TO=cloud.
import { deployTo, need, setting } from "../../scripts/env.ts";
import { output, run } from "../../scripts/shell.ts";

export const MACHINE = "dw-vps";

export type Server = {
  cloud: boolean;
  // Anything ssh accepts. It must log in as root.
  host: string;
  // The public address of the app.
  site: string;
  // Caddy's TLS line. Empty means Caddy gets a real certificate for the name.
  tls: string;
};

export function server(): Server {
  const cloud = deployTo() === "cloud";
  // OrbStack gives each Linux machine an SSH name and passes its ports to localhost.
  if (!cloud) return { cloud, host: `root@${MACHINE}@orb`, site: "https://localhost:8443", tls: "tls internal" };
  return checked({ cloud, host: need("VPS_HOST"), site: need("VPS_SITE").replace(/\/$/, ""), tls: setting("VPS_TLS") });
}

// These two values are written into a shell script, so only plain ones pass.
export function checked(one: Server): Server {
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(one.site)) throw new Error(`VPS_SITE must look like https://name.example.com, not "${one.site}".`);
  if (!/^(|tls internal|tls [\w.+-]+@[\w.-]+)$/.test(one.tls)) throw new Error(`VPS_TLS must be empty, "tls internal" or "tls you@example.com".`);
  return one;
}

// Runs a shell script on the server. The script goes in on standard input.
export async function onServer(script: string, quiet = true): Promise<string> {
  const command = ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", server().host, `bash -c 'eval "$(cat)"'`];
  return (await run(command, { input: `set -euo pipefail\n${script}`, quiet })).out;
}

// The address other computers would use to reach the server.
export async function networkAddress(): Promise<string> {
  const { cloud, host } = server();
  if (!cloud) return (await onServer("ip -4 -br addr show eth0 | awk '{print $3}'")).split("/")[0];
  const config = await output(["ssh", "-G", host]);
  return setting("VPS_ADDRESS", config.match(/^hostname (.+)$/m)?.[1] ?? "");
}
