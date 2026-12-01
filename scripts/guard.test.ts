import { expect, test } from "bun:test";
import { availableBytes, headroomProblem, leftovers, type Resources } from "./guard.ts";

const GIGABYTE = 1024 ** 3;
const nothing: Resources = { containers: [], volumes: [], networks: [], images: [], machines: [], clusters: [] };

test("refuses to start with little free memory", () => {
  expect(headroomProblem({ freeBytes: 2 * GIGABYTE, swapFreeBytes: 4 * GIGABYTE, dockerFreeBytes: null })).toContain("2.0 GB");
});

test("refuses full swap only when memory is tight too", () => {
  expect(headroomProblem({ freeBytes: 4 * GIGABYTE, swapFreeBytes: 0, dockerFreeBytes: null })).toContain("swap");
  expect(headroomProblem({ freeBytes: 8 * GIGABYTE, swapFreeBytes: 0, dockerFreeBytes: null })).toBeUndefined();
});

test("refuses when Docker's own machine is short, even if your laptop is not", () => {
  const meminfo = "MemTotal:        8196600 kB\nMemAvailable:    1730932 kB\n";
  expect(headroomProblem({ freeBytes: 8 * GIGABYTE, swapFreeBytes: 4 * GIGABYTE, dockerFreeBytes: availableBytes(meminfo) })).toContain("Docker has only 1.7 GB");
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
