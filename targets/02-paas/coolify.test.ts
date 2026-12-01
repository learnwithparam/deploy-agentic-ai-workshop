// down must leave nothing of ours on your own Coolify, not even an empty project.
import { expect, test } from "bun:test";
import { removeAll } from "./coolify.ts";

// Answers the way Coolify does: the project cannot go while the service is still being removed.
function platform(refusals: number) {
  const asked: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname.replace("/api/v1", "");
      asked.push(`${request.method} ${path}`);
      if (request.method === "GET") return Response.json([{ uuid: path === "/services" ? "s1" : "p1", name: "dw-paas" }]);
      if (path === "/projects/p1" && refusals-- > 0) return Response.json({ message: "Project has resources" }, { status: 400 });
      return Response.json({ message: "ok" });
    },
  });
  return { asked, server, coolify: { url: `http://localhost:${server.port}`, token: "t" } };
}

test("it deletes the service, then asks for the project until Coolify agrees", async () => {
  const { asked, server, coolify } = platform(1);
  await removeAll(coolify);
  server.stop(true);
  expect(asked).toEqual(["GET /services", "DELETE /services/s1", "GET /projects", "DELETE /projects/p1", "DELETE /projects/p1"]);
});

test("it says so when the project never goes", async () => {
  const { server, coolify } = platform(100);
  await expect(removeAll(coolify, 0)).rejects.toThrow("Project has resources");
  server.stop(true);
});
