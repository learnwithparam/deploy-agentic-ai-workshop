import { expect, test } from "bun:test";
import { percentile, toMb } from "./load.ts";

test("percentiles use the sorted values", () => {
  expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
  expect(percentile([5, 1, 3, 2, 4], 95)).toBe(5);
});

test("memory text turns into megabytes", () => {
  expect(toMb("1.5GiB")).toBe(1536);
  expect(toMb("12MiB")).toBe(12);
  expect(toMb("512KiB")).toBe(0.5);
});
