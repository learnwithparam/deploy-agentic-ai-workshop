// The same step on your Azure account, done with the `az` tool. target.ts picks this or floci-az.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deployTo, need, setting } from "../../scripts/env.ts";
import { output, run } from "../../scripts/shell.ts";
import type { Context } from "../../scripts/target.ts";

export const onAzure = () => deployTo() === "cloud";

export function names() {
  return {
    group: need("AZURE_RESOURCE_GROUP"),
    location: setting("AZURE_LOCATION", "eastus"),
    // The vault, database and registry names must be unique across all of Azure.
    vault: need("AZURE_VAULT"),
    postgres: need("AZURE_POSTGRES"),
    registry: need("AZURE_REGISTRY"),
  };
}

export const image = () => (onAzure() ? `${names().registry}.azurecr.io/dw-azure-intake:1` : "dw-azure-intake:1");

export const databaseAddress = (password: string) => `postgres://dw:${password}@${names().postgres}.postgres.database.azure.com:5432/dw?sslmode=require`;

// Writes a file only you can read, hands it to one command, then removes it.
async function withPrivateFile<T>(file: string, content: string, use: () => Promise<T>): Promise<T> {
  writeFileSync(file, content, { mode: 0o600 });
  try {
    return await use();
  } finally {
    rmSync(file, { force: true });
  }
}

// Values go to Azure in that private file, never on a command line.
export function deployFile(context: Context, file: "infra" | "app", values: Record<string, unknown>): Promise<Record<string, { value: string }>> {
  const parameters = join(context.work, `${file}-parameters.json`);
  const wrapped = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value }]));
  return withPrivateFile(parameters, JSON.stringify({ parameters: wrapped }), async () => {
    const command = ["az", "deployment", "group", "create", "--resource-group", names().group, "--name", file, "--template-file", join(context.dir, `${file}.bicep`)];
    return JSON.parse(await output([...command, "--parameters", `@${parameters}`, "--query", "properties.outputs", "--output", "json"])) ?? {};
  });
}

export function keepSecret(context: Context, name: string, value: string): Promise<void> {
  const file = join(context.work, name);
  return withPrivateFile(file, value, () => run(["az", "keyvault", "secret", "set", "--vault-name", names().vault, "--name", name, "--file", file], { quiet: true }).then(() => {}));
}

export async function describeApp(): Promise<{ env: { name: string; value?: string }[]; revision: string }> {
  const shown = await output(["az", "containerapp", "show", "--resource-group", names().group, "--name", "dw-azure", "--output", "json"]);
  const { properties } = JSON.parse(shown);
  return { env: properties.template.containers[0].env, revision: properties.latestRevisionName };
}

// Removes only what this step made, by name. Your resource group and registry stay.
export async function removeEverything() {
  const { group, vault, postgres } = names();
  const azure = (...command: string[]) => run(["az", ...command], { quiet: true, allowFail: true });
  await azure("containerapp", "delete", "--resource-group", group, "--name", "dw-azure", "--yes");
  await azure("containerapp", "env", "delete", "--resource-group", group, "--name", "dw-azure-env", "--yes");
  await azure("postgres", "flexible-server", "delete", "--resource-group", group, "--name", postgres, "--yes");
  await azure("keyvault", "delete", "--resource-group", group, "--name", vault);
  // A deleted vault keeps its name until it is purged.
  await azure("keyvault", "purge", "--name", vault);
  await azure("identity", "delete", "--resource-group", group, "--name", "dw-azure-identity");
}
