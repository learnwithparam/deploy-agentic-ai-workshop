// The settings the cluster needs before the app's setup script runs. Setup adds the rest.
import { randomBytes } from "node:crypto";

const secret = () => randomBytes(24).toString("base64url");
const SERVICES = ["KEYCLOAK", "OPENFGA", "TEAMMATES", "LMAIL", "LDRIVE", "QUIRKBOOKS"] as const;
const RANDOM = ["POSTGRES_PASSWORD", "KEYCLOAK_ADMIN_PASSWORD", "FGA_API_TOKEN", "SEED_USER_PASSWORD", "S3_SECRET_ACCESS_KEY"];

export function firstSettings(): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const name of [...RANDOM, ...SERVICES.map((service) => `${service}_DB_PASSWORD`)]) settings[name] = secret();
  settings.S3_ACCESS_KEY_ID = `teammates-${randomBytes(6).toString("hex")}`;
  // Inside the cluster, services find each other by name.
  const database = (role: string, password: string) => `postgresql://${role}:${password}@postgres:5432/${role}`;
  settings.DATABASE_URL = database("teammates", settings.TEAMMATES_DB_PASSWORD);
  for (const service of ["LMAIL", "LDRIVE", "QUIRKBOOKS"]) settings[`${service}_DATABASE_URL`] = database(service.toLowerCase(), settings[`${service}_DB_PASSWORD`]);
  settings.FGA_API_URL = "http://openfga:8080";
  settings.S3_ENDPOINT = "http://minio:9000";
  // Tracing is left out of this step. The app asks for these, and nothing is sent anywhere.
  settings.LANGFUSE_PUBLIC_KEY = "pk-off";
  settings.LANGFUSE_SECRET_KEY = "sk-off";
  settings.LANGFUSE_BASE_URL = "http://127.0.0.1:1";
  return settings;
}

export const toFile = (settings: Record<string, string>) => `${Object.entries(settings).map(([name, value]) => `${name}=${value}`).join("\n")}\n`;

export function fromFile(text: string): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const at = line.indexOf("=");
    if (at > 0 && !line.startsWith("#")) settings[line.slice(0, at)] = line.slice(at + 1);
  }
  return settings;
}
