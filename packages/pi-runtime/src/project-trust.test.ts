import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  SessionManager,
  createAgentSession,
} from "@earendil-works/pi-coding-agent";
import {
  installPiProjectTrustPolicy,
  resolvePiProjectTrust,
} from "./project-trust.js";

test("applies the resolved Pi project trust before session resources load", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-desktop-trust-"));
  try {
    await mkdir(join(cwd, ".pi"));
    await writeFile(join(cwd, ".pi", "SYSTEM.md"), "project-only prompt\n");
    assert.deepEqual(
      await resolvePiProjectTrust(cwd, "do-not-trust-session"),
      { status: "resolved", trusted: false },
    );

    installPiProjectTrustPolicy();
    const { session } = await createAgentSession({
      cwd,
      noTools: "all",
      sessionManager: SessionManager.inMemory(cwd),
    });
    try {
      assert.equal(session.settingsManager.isProjectTrusted(), false);
      assert.equal(session.resourceLoader.getSystemPromptSource(), undefined);
    } finally {
      session.dispose();
    }
  } finally {
    await rm(cwd, { recursive: true });
  }
});
