// Run while the image is built. It changes two lines of the app and stops if either line has moved.
async function change(file: string, before: string, after: string) {
  const source = await Bun.file(file).text();
  if (!source.includes(before)) throw new Error(`${file} changed. Update patch.ts to match the new version of the app.`);
  await Bun.write(file, source.replace(before, after));
}

// The app's sign-in only knew localhost. Each place you deploy to names its own address.
await change(
  "/app/packages/auth/auth.ts",
  'baseURL: { allowedHosts: ALL_PORTS.map((port) => `localhost:${port}`), protocol: "http" },',
  'baseURL: { allowedHosts: process.env.AUTH_HOSTS ? [process.env.AUTH_HOSTS] : ALL_PORTS.map((port) => `localhost:${port}`), protocol: (process.env.AUTH_PROTOCOL ?? "http") as "http" | "https" },',
);

// The app researches after it has answered. With a queue, it hands the work to another function instead.
const actions = "/app/06-research-agent/app/actions.ts";
await change(
  actions,
  'after(() => Promise.all(ids.map((id, index) => runResearch(id, companies[index] ?? ""))));',
  'if (process.env.SEND_TO_QUEUE === "yes") await enqueue(ids.map((id, index) => ({ id, company: companies[index] ?? "" })));\n  else after(() => Promise.all(ids.map((id, index) => runResearch(id, companies[index] ?? ""))));',
);
await change(actions, '"use server";\n', '"use server";\n\nimport { enqueue } from "../enqueue";');
