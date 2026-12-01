// The file Coolify gets. NAIVE=1 takes the release step out of it.
type Compose = { services: Record<string, { depends_on?: Record<string, unknown> }> };

export function composeFor(text: string, naive: boolean): string {
  if (!naive) return text;
  const compose = Bun.YAML.parse(text) as Compose;
  // THE NAIVE WAY: no step between the build and the traffic.
  delete compose.services.release;
  delete compose.services.web.depends_on?.release;
  // JSON is also valid YAML.
  return JSON.stringify(compose, null, 2);
}
