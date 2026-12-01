import { expect, test } from "bun:test";
import { cardsFrom } from "./edition.ts";

const papers = [{ id: "2611.00001", title: "A paper", summary: "A summary" }];
const summary = { headline: "H", bullets: ["B"], whyItMatters: "W", topic: "agents" };

test("the link comes from the feed, never from the model", () => {
  expect(cardsFrom(papers, [{ paper: 0, ...summary }])[0].url).toBe("https://huggingface.co/papers/2611.00001");
});

test("a card for a paper that does not exist is dropped", () => {
  expect(cardsFrom(papers, [{ paper: 7, ...summary }])).toEqual([]);
});
