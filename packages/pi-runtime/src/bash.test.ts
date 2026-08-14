import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  createPiNodeClient,
  getPiThreadSupervisor,
} from "@assistant-ui/react-pi/node";
import { executePiBash } from "./bash.js";
import {
  installPiProjectTrustPolicy,
  resolvePiProjectTrust,
} from "./project-trust.js";
import { installPiSessionLifecyclePolicy } from "./session-lifecycle.js";

test("executes and persists Pi shell input with context exclusion", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-bash-"));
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
    const result = await executePiBash(
      workspacePath,
      created.metadata.id,
      `"${process.execPath}" -e "process.stdout.write('pi-desktop-bash')"`,
      true,
    );

    assert.equal(result.exitCode, 0);
    assert.equal(result.output, "pi-desktop-bash");
    const snapshot = await client.getThread(created.metadata.id);
    const message = snapshot.messages.at(-1);
    assert.equal(message?.role, "bashExecution");
    if (message?.role === "bashExecution") {
      const bashMessage = message as unknown as {
        command: string;
        excludeFromContext?: boolean;
      };
      assert.equal(bashMessage.command.includes("pi-desktop-bash"), true);
      assert.equal(bashMessage.excludeFromContext, true);
    }
  } finally {
    await getPiThreadSupervisor().dispose();
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    await rm(root, { recursive: true });
  }
});
