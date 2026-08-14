import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import test from "node:test";

import {
  installPiPackage,
  listPiPackages,
  removePiPackage,
} from "./packages.js";
import { resolvePiProjectTrust } from "./project-trust.js";

test("lists and mutates the same configured package in user and project scopes", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-packages-"));
  const agentDir = join(root, "agent");
  const workspacePath = join(root, "workspace");
  const packagePath = join(root, "local-package");
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  try {
    await mkdir(workspacePath, { recursive: true });
    await mkdir(packagePath, { recursive: true });
    await resolvePiProjectTrust(workspacePath, "trust-session");

    await installPiPackage({
      scope: "user",
      source: packagePath,
      workspacePath,
    });
    const configured = await installPiPackage({
      scope: "project",
      source: packagePath,
      workspacePath,
    });
    const userSource = relative(agentDir, packagePath);
    const projectSource = relative(join(workspacePath, ".pi"), packagePath);

    assert.deepEqual(
      configured.map(({ scope, source }) => ({ scope, source })),
      [
        { scope: "user", source: userSource },
        { scope: "project", source: projectSource },
      ],
    );
    assert.equal((await listPiPackages(workspacePath)).length, 2);

    const projectOnly = await removePiPackage({
      scope: "user",
      source: packagePath,
      workspacePath,
    });
    assert.deepEqual(
      projectOnly.map(({ scope, source }) => ({ scope, source })),
      [{ scope: "project", source: projectSource }],
    );

    const empty = await removePiPackage({
      scope: "project",
      source: packagePath,
      workspacePath,
    });
    assert.deepEqual(empty, []);
  } finally {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    await rm(root, { recursive: true });
  }
});
