import { expect, test } from "bun:test";
import { PARTS, lessonShapeProblems } from "./plain-english.ts";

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
