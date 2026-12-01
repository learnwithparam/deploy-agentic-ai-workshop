import { expect, test } from "bun:test";
import { proveBroken } from "./walk.ts";

const answers = (up: boolean, verify: boolean) => async (command: string) => (command === "up" ? up : verify);

test("a broken way that deploys and is rejected is proof", async () => {
  await proveBroken("edge", answers(true, false));
});

test("a broken way that never deploys proves nothing", async () => {
  await expect(proveBroken("edge", answers(false, false))).rejects.toThrow("did not deploy");
});

test("a broken way that passes verify fails the walk", async () => {
  await expect(proveBroken("edge", answers(true, true))).rejects.toThrow("passed verify");
});
