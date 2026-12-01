import { expect, test } from "bun:test";
import { headroomProblem, leftovers, type Resources } from "./guard.ts";

const GIGABYTE = 1024 ** 3;
const nothing: Resources = { containers: [], volumes: [], networks: [], images: [], machines: [], clusters: [] };

test("refuses to start with little free memory", () => {
  expect(headroomProblem({ freeBytes: 2 * GIGABYTE, swapFreeBytes: 4 * GIGABYTE })).toContain("2.0 GB");
});

test("refuses full swap only when memory is tight too", () => {
  expect(headroomProblem({ freeBytes: 4 * GIGABYTE, swapFreeBytes: 0 })).toContain("swap");
  expect(headroomProblem({ freeBytes: 8 * GIGABYTE, swapFreeBytes: 0 })).toBeUndefined();
});

test("a new container or a labelled volume is a leftover", () => {
  const before = { containers: [{ id: "a", name: "yours" }] };
  const after = { containers: [{ id: "a", name: "yours" }, { id: "b", name: "lambda-1" }] };
  expect(leftovers(before, after, { ...nothing, volumes: ["dw_data"] })).toEqual(["container still here: lambda-1", "volumes: dw_data"]);
  expect(leftovers(before, before, nothing)).toEqual([]);
});

test("a container in another compose project is not ours", () => {
  const before = { containers: [] };
  const after = { containers: [{ id: "a", name: "langfuse-web-1", project: "langfuse" }, { id: "b", name: "dw-web-1", project: "dw-paas" }] };
  expect(leftovers(before, after, nothing)).toEqual(["container still here: dw-web-1"]);
});
