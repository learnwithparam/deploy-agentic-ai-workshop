import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PARTS, lessonPages, lessonShapeProblems } from "./plain-english.ts";

const goodPage = `# Title

## ${PARTS[0]}

**The problem:** Something breaks.

**Your goal:** Fix it.

## ${PARTS[1]}

![A picture](../a.png)

| Piece | What it does | Why you check it |
| --- | --- | --- |
| One | Does a thing | It can fail |

## ${PARTS[2]}

### Step 1: Run it

**Expect:** it works.

**Fix if stuck:** Run it again.

## ${PARTS[3]}

The code is in \`app.ts\`.

## ${PARTS[4]}

**Question:** Why?

**Answer:** Because.
`;

test("a page with the five parts passes", () => {
  expect(lessonShapeProblems("page.md", goodPage)).toEqual([]);
});

test("a page that skips a part, a step Expect or a Fix is refused", () => {
  const skipped = goodPage.replace(`## ${PARTS[3]}`, "## Extra");
  expect(lessonShapeProblems("page.md", skipped)).toHaveLength(1);
  const noFix = goodPage.replace("**Fix if stuck:** Run it again.", "");
  expect(lessonShapeProblems("page.md", noFix).map((problem) => problem.message).join(" ")).toContain("Fix if stuck");
  const noExpect = goodPage.replace("**Expect:** it works.", "");
  expect(lessonShapeProblems("page.md", noExpect).map((problem) => problem.message).join(" ")).toContain("Expect");
});

test("lessonPages reads a page under a numbered lesson folder, and a page missing a part fails", () => {
  const root = mkdtempSync(join(tmpdir(), "lessons-"));
  mkdirSync(join(root, "docs", "learner", "04-extra"), { recursive: true });
  mkdirSync(join(root, "docs", "learner", "images"), { recursive: true });
  writeFileSync(join(root, "docs", "learner", "04-extra.md"), "# Top\n");
  writeFileSync(join(root, "docs", "learner", "04-extra", "nested.md"), "# Nested\n\n## 1. Hook & Goal\n");
  writeFileSync(join(root, "docs", "learner", "images", "skip.md"), "# Not a lesson\n");
  const pages = lessonPages(root).map((file) => file.slice(root.length + 1));
  expect(pages.sort()).toEqual(["docs/learner/04-extra.md", "docs/learner/04-extra/nested.md"]);
  const messages = lessonShapeProblems("nested.md", "# Nested\n\n## 1. Hook & Goal\n").map((problem) => problem.message).join("\n");
  expect(messages).toMatch(/a lesson page has exactly/);
});
