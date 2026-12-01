import { expect, test } from "bun:test";
import { problemsIn } from "./check-repo.ts";

test("a pretend service is refused", () => {
  expect(problemsIn("a.ts", "const queue = mockQueue();\nuse a mock here")).toEqual(["a.ts:2: pretend service (steps run against real programs)"]);
});

test("a real-looking key is refused and the teaching marker is not", () => {
  expect(problemsIn("a.ts", `sk-ant-api03-${"x".repeat(30)}`)).toHaveLength(1);
  expect(problemsIn("a.ts", "sk-ant-NOT-A-REAL-KEY")).toEqual([]);
});
