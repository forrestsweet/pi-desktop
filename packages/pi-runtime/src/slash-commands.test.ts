import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { listPiSlashCommands } from "./slash-commands.js";

test("lists Pi commands before a persistent session exists", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-commands-"));
  const workspacePath = join(root, "workspace");
  const agentDir = join(root, "agent");
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  try {
    await Promise.all([
      mkdir(join(agentDir, "extensions"), { recursive: true }),
      mkdir(join(agentDir, "prompts"), { recursive: true }),
      mkdir(join(agentDir, "skills", "review"), { recursive: true }),
      mkdir(workspacePath, { recursive: true }),
    ]);
    await Promise.all([
      writeFile(
        join(agentDir, "extensions", "commands.ts"),
        `export default function (pi) {
  pi.registerCommand("from-extension", {
    description: "Extension command",
    handler: async () => {},
  });
}\n`,
        "utf8",
      ),
      writeFile(
        join(agentDir, "prompts", "from-prompt.md"),
        `---
description: Prompt command
argument-hint: "<path>"
---
Review \${1}.
`,
        "utf8",
      ),
      writeFile(
        join(agentDir, "skills", "review", "SKILL.md"),
        `---
name: review
description: Skill command
---
Review the project.
`,
        "utf8",
      ),
    ]);

    const commands = await listPiSlashCommands(workspacePath);

    const byName = new Map(commands.map((command) => [command.name, command]));
    assert.equal(byName.get("from-extension")?.source, "extension");
    assert.equal(byName.get("from-prompt")?.source, "prompt");
    assert.equal(byName.get("from-prompt")?.argumentHint, "<path>");
    assert.equal(byName.get("skill:review")?.source, "skill");
  } finally {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    await rm(root, { recursive: true });
  }
});
