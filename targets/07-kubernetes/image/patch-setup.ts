// Run while the setup image is built. The app's setup script starts containers with Docker.
// In a cluster Kubernetes has already started them, so those lines are removed.
import { readFileSync, writeFileSync } from "node:fs";

function change(file: string, find: RegExp, put: string, times: number) {
  const source = readFileSync(file, "utf8");
  const found = source.match(find)?.length ?? 0;
  if (found !== times) throw new Error(`${file} changed. Update patch-setup.ts to match the new version of the app.`);
  writeFileSync(file, source.replace(find, put));
}

change("/app/scripts/setup.ts", /^ {2}execFileSync\("docker", \["compose".*\n/gm, "", 2);
// The permission rules are turned into JSON before the image is built, where Docker is at hand.
change("/app/scripts/fga-model.ts", /const out = execFileSync\("docker", cli\(\["model", "transform".*\n/g, 'const out = (await import("node:fs")).readFileSync("/app/model.json", "utf8");\n', 1);
change("/app/scripts/fga-model.ts", /export function modelJson\(\): WriteAuthorizationModelRequest \{/g, "export async function modelJson(): Promise<WriteAuthorizationModelRequest> {", 1);
change("/app/scripts/setup.ts", /const wanted = modelJson\(\);/g, "const wanted = await modelJson();", 1);
// The browser uses each port plus 10000, so this cluster can run beside the teammates app itself.
change("/app/scripts/addresses.ts", /`http:\/\/localhost:\$\{port\}`/g, "`http://localhost:${port + 10000}`", 1);
