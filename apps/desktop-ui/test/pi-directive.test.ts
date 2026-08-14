import assert from "node:assert/strict";
import test from "node:test";

import {
  formatPiSkillName,
  piSlashDirectiveFormatter,
  projectPiThreadTitle,
} from "../src/lib/pi-directive.js";

test("projects Pi skill blocks as a skill directive and user text", () => {
  const text = `<skill name="openspec-propose" location="/skills/openspec-propose/SKILL.md">
References are relative to /skills/openspec-propose.

Full skill instructions that must remain in the canonical transcript.
</skill>

这是用户问题`;

  assert.deepEqual(piSlashDirectiveFormatter.parse(text), [
    {
      id: "openspec-propose",
      kind: "mention",
      label: "Openspec Propose",
      type: "skill",
    },
    { kind: "text", text: " 这是用户问题" },
  ]);
});

test("serializes a selected command back to Pi slash syntax", () => {
  assert.equal(
    piSlashDirectiveFormatter.serialize({
      id: "skill:template-creator",
      label: "Template Creator",
      type: "command",
    }),
    "/skill:template-creator",
  );
  assert.equal(
    piSlashDirectiveFormatter.serialize({
      id: "template-creator",
      label: "Template Creator",
      type: "skill",
    }),
    "/skill:template-creator",
  );
  assert.equal(
    piSlashDirectiveFormatter.serialize({
      id: '@"docs/my file.md"',
      label: "my file.md",
      type: "file",
    }),
    '@"docs/my file.md"',
  );
});

test("projects Pi file references without changing their wire text", () => {
  assert.deepEqual(
    piSlashDirectiveFormatter.parse(
      'Review @src/index.ts and @"docs/my file.md" with a@b.com unchanged',
    ),
    [
      { kind: "text", text: "Review " },
      {
        id: "@src/index.ts",
        kind: "mention",
        label: "src/index.ts",
        type: "file",
      },
      { kind: "text", text: " and " },
      {
        id: '@"docs/my file.md"',
        kind: "mention",
        label: "docs/my file.md",
        type: "file",
      },
      { kind: "text", text: " with a@b.com unchanged" },
    ],
  );
});

test("preserves the space needed to trigger another slash menu", () => {
  assert.deepEqual(
    piSlashDirectiveFormatter.parse("/skill:lark-approval /"),
    [
      {
        id: "lark-approval",
        kind: "mention",
        label: "Lark Approval",
        type: "skill",
      },
      { kind: "text", text: " /" },
    ],
  );
});

test("projects every skill selected in the composer", () => {
  assert.deepEqual(
    piSlashDirectiveFormatter.parse(
      "/skill:lark-approval /skill:lark-attendance 这都是什么技能",
    ),
    [
      {
        id: "lark-approval",
        kind: "mention",
        label: "Lark Approval",
        type: "skill",
      },
      { kind: "text", text: " " },
      {
        id: "lark-attendance",
        kind: "mention",
        label: "Lark Attendance",
        type: "skill",
      },
      { kind: "text", text: " 这都是什么技能" },
    ],
  );
});

test("projects later skill selections from Pi's expanded user message", () => {
  const text = `<skill name="lark-approval" location="/skills/lark-approval/SKILL.md">
References are relative to /skills/lark-approval.

Full skill instructions.
</skill>

/skill:lark-attendance 这都是什么技能`;

  assert.deepEqual(piSlashDirectiveFormatter.parse(text), [
    {
      id: "lark-approval",
      kind: "mention",
      label: "Lark Approval",
      type: "skill",
    },
    { kind: "text", text: " " },
    {
      id: "lark-attendance",
      kind: "mention",
      label: "Lark Attendance",
      type: "skill",
    },
    { kind: "text", text: " 这都是什么技能" },
  ]);
});

test("keeps ordinary user text untouched", () => {
  assert.deepEqual(piSlashDirectiveFormatter.parse("普通消息"), [
    { kind: "text", text: "普通消息" },
  ]);
  assert.equal(formatPiSkillName("template_creator"), "Template Creator");
});

test("projects an expanded Pi skill prompt into its visible thread title", () => {
  const title = `<skill name="lark-base" location="/skills/lark-base/SKILL.md">
Full skill instructions.
</skill>

这是什么`;

  assert.equal(projectPiThreadTitle(title), "Lark Base 这是什么");
  assert.equal(
    projectPiThreadTitle("/skill:lark-approval 这是什么"),
    "Lark Approval 这是什么",
  );
  assert.equal(projectPiThreadTitle("普通标题"), "普通标题");
});
