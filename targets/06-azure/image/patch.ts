// Run while the image is built. It changes one line of the app and stops if the app has changed there.
const file = "/app/packages/auth/auth.ts";
const before = 'baseURL: { allowedHosts: ALL_PORTS.map((port) => `localhost:${port}`), protocol: "http" },';
// The app's sign-in only knew localhost. Each place you deploy to names its own address.
const after = 'baseURL: { allowedHosts: process.env.AUTH_HOSTS ? [process.env.AUTH_HOSTS] : ALL_PORTS.map((port) => `localhost:${port}`), protocol: (process.env.AUTH_PROTOCOL ?? "http") as "http" | "https" },\n  advanced: { trustedProxyHeaders: process.env.AUTH_TRUST_FORWARDED_HOST === "true" },';

const source = await Bun.file(file).text();
if (!source.includes(before) || source.includes("advanced:")) throw new Error(`${file} changed. Update patch.ts to match the new version of the app.`);
await Bun.write(file, source.replace(before, after));

export {};
