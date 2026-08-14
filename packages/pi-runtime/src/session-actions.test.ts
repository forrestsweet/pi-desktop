import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  createPiNodeClient,
  getPiThreadSupervisor,
} from "@assistant-ui/react-pi/node";
import {
  installPiProjectTrustPolicy,
  resolvePiProjectTrust,
} from "./project-trust.js";
import {
  installPiSessionLifecyclePolicy,
  openPiLiveSession,
} from "./session-lifecycle.js";
import {
  clonePiSession,
  exportPiSession,
  forkPiSession,
  getPiSessionTree,
  importPiSession,
  navigatePiSessionTree,
} from "./session-actions.js";
import { listPiRunTimings } from "./run-timings.js";

test("uses Pi's live session for tree navigation, fork, clone, and JSONL export", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-session-actions-"));
  const workspacePath = join(root, "workspace");
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = join(root, "agent");

  try {
    await mkdir(workspacePath, { recursive: true });
    await resolvePiProjectTrust(workspacePath, "trust-session");
    installPiProjectTrustPolicy();
    installPiSessionLifecyclePolicy();

    const client = createPiNodeClient({ workspacePath });
    const created = await client.createThread({ workspacePath });
    assert.deepEqual(
      await listPiRunTimings(workspacePath, created.metadata.id),
      [],
    );
    const record = await openPiLiveSession(workspacePath, created.metadata.id);
    const firstId = record.session.sessionManager.appendMessage({
      role: "user",
      content: "first prompt",
      timestamp: Date.now(),
    });
    const assistantId = record.session.sessionManager.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: "first response" }],
      api: "anthropic-messages",
      provider: "anthropic",
      model: "claude",
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: Date.now() + 1,
    });
    const secondId = record.session.sessionManager.appendMessage({
      role: "user",
      content: "second prompt",
      timestamp: Date.now() + 2,
    });

    const tree = await getPiSessionTree(workspacePath, created.metadata.id);
    const flatten = (nodes: typeof tree.roots): typeof tree.roots[number][] =>
      nodes.flatMap((node) => [node, ...flatten(node.children)]);
    const entries = flatten(tree.roots);
    const first = entries.find((entry) => entry.id === firstId);
    const second = entries.find((entry) => entry.id === secondId);
    assert.equal(tree.leafId, secondId);
    assert.equal(first?.kind, "user");
    assert.equal(first?.text, "first prompt");
    assert.equal(second?.parentId, assistantId);

    const navigation = await navigatePiSessionTree(
      workspacePath,
      created.metadata.id,
      firstId,
      { summarize: false },
    );
    assert.deepEqual(navigation, {
      cancelled: false,
      editorText: "first prompt",
    });

    const forked = await forkPiSession(
      workspacePath,
      created.metadata.id,
      secondId,
    );
    assert.equal(forked.cancelled, false);
    assert.equal(forked.editorText, "second prompt");
    assert.notEqual(forked.threadId, created.metadata.id);

    const cloned = await clonePiSession(workspacePath, forked.threadId!);
    assert.equal(cloned.cancelled, false);
    assert.notEqual(cloned.threadId, forked.threadId);

    const outputPath = join(root, "exported.jsonl");
    assert.equal(
      await exportPiSession(
        workspacePath,
        cloned.threadId!,
        "jsonl",
        outputPath,
      ),
      outputPath,
    );
    const exported = await readFile(outputPath, "utf8");
    assert.match(exported, /"type":"session"/);
    assert.match(exported, /first prompt/);

    const lines = exported.trimEnd().split("\n");
    const header = JSON.parse(lines[0]!) as { id: string };
    header.id = randomUUID();
    lines[0] = JSON.stringify(header);
    await writeFile(outputPath, `${lines.join("\n")}\n`, "utf8");
    const imported = await importPiSession(
      workspacePath,
      cloned.threadId!,
      outputPath,
      workspacePath,
    );
    assert.equal(imported.cancelled, false);
    assert.equal(imported.threadId, header.id);
    assert.equal(imported.workspacePath, workspacePath);
  } finally {
    await getPiThreadSupervisor().dispose();
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    await rm(root, { recursive: true });
  }
});
