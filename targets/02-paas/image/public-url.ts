// Run while the image is built. The app's sign-in only knew localhost, so on a real address every page failed.
// This makes the sign-in use PUBLIC_URL. Render sets RENDER_EXTERNAL_URL itself, so that works too.
const file = "/app/packages/auth/auth.ts";
const before = "baseURL: { allowedHosts:";
const after = "baseURL: process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || { allowedHosts:";

const source = await Bun.file(file).text();
if (!source.includes(before)) throw new Error(`${file} changed. Update public-url.ts to match the new version of the app.`);
await Bun.write(file, source.replace(before, after));
