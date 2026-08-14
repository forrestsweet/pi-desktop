import assert from "node:assert/strict";
import test from "node:test";

import { decorateMarkdownStreamingWords } from "../src/lib/markdown-streaming-words.js";

type TestNode = {
  children?: TestNode[];
  data?: { hProperties?: { className?: string[] } };
  type: string;
  value?: string;
};

const words = (tree: TestNode) => {
  const result: { fresh: boolean; value: string }[] = [];
  const visit = (node: TestNode) => {
    const classes = node.data?.hProperties?.className ?? [];
    if (classes.includes("aui-md-stream-word")) {
      result.push({
        fresh: classes.includes("text-blue-500"),
        value: node.children?.[0]?.value ?? "",
      });
    }
    node.children?.forEach(visit);
  };
  visit(tree);
  return result;
};

test("keeps Markdown structure while highlighting the latest streamed words", () => {
  const tree: TestNode = {
    type: "root",
    children: [
      {
        type: "paragraph",
        children: [
          { type: "text", value: "Hello " },
          {
            type: "strong",
            children: [{ type: "text", value: "bold" }],
          },
          { type: "text", value: " world now" },
        ],
      },
    ],
  };

  decorateMarkdownStreamingWords(tree, true);

  assert.equal(
    tree.children?.[0]?.children?.some((child) => child.type === "strong"),
    true,
  );
  assert.deepEqual(words(tree), [
    { fresh: false, value: "Hello" },
    { fresh: false, value: "bold" },
    { fresh: true, value: "world" },
    { fresh: true, value: "now" },
  ]);
});

test("settles all streamed words back to the normal Markdown color", () => {
  const tree: TestNode = {
    type: "root",
    children: [
      {
        type: "paragraph",
        children: [{ type: "text", value: "one two three" }],
      },
    ],
  };

  decorateMarkdownStreamingWords(tree, false);

  assert.deepEqual(words(tree), [
    { fresh: false, value: "one" },
    { fresh: false, value: "two" },
    { fresh: false, value: "three" },
  ]);
});
