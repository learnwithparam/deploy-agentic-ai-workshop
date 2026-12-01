// Asks one question of a database you can reach over the network, such as your own cloud database.
import { output } from "./shell.ts";

export function remoteQuery(databaseUrl: string, sql: string, label: string): Promise<string> {
  // The address goes in by name, never on the command line.
  const env = { DATABASE_URL: databaseUrl, SQL: sql };
  const psql = 'psql "$DATABASE_URL" --tuples-only --no-align --command "$SQL"';
  return output(["docker", "run", "--rm", "--label", label, "--env", "DATABASE_URL", "--env", "SQL", "pgvector/pgvector:0.8.1-pg17", "sh", "-c", psql], { env });
}
