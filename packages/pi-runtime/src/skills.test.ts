import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import test from "node:test";
import type { PiResourceMutationRequest } from "@pi-desktop/contracts";

import { installPiPackage } from "./packages.js";
import { resolvePiProjectTrust } from "./project-trust.js";
import { listPiResources, updatePiResource } from "./resources.js";

const listPiSkills = listPiResources;
const updatePiSkill = (
  request: Omit<PiResourceMutationRequest, "resourceType">,
) => updatePiResource({ ...request, resourceType: "skill" });

const skillDocument = (name: string) => `---
name: ${name}
description: Test skill ${name}
---

# ${name}
`;

const readSettings = async (path: string) =>
  JSON.parse(await readFile(path, "utf8")) as {
    packages?: Array<
      string | {
        autoload?: boolean;
        extensions?: string[];
        prompts?: string[];
        skills?: string[];
        source: string;
        themes?: string[];
      }
    >;
    extensions?: string[];
    prompts?: string[];
    skills?: string[];
    themes?: string[];
  };

test("projects Pi config skill load, unload, and inherit states", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-skills-"));
  const agentDir = join(root, "agent");
  const workspacePath = join(root, "workspace");
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  try {
    const globalSkillPath = join(
      agentDir,
      "skills",
      "global-test-skill",
      "SKILL.md",
    );
    const projectSkillPath = join(
      workspacePath,
      ".pi",
      "skills",
      "project-test-skill",
      "SKILL.md",
    );
    await mkdir(join(agentDir, "skills", "global-test-skill"), {
      recursive: true,
    });
    await mkdir(join(
      workspacePath,
      ".pi",
      "skills",
      "project-test-skill",
    ), { recursive: true });
    await writeFile(
      globalSkillPath,
      skillDocument("global-test-skill"),
      "utf8",
    );
    await writeFile(
      projectSkillPath,
      skillDocument("project-test-skill"),
      "utf8",
    );
    await resolvePiProjectTrust(workspacePath, "trust-session");

    const initial = await listPiSkills(workspacePath);
    assert.equal(
      initial.global.find((skill) => skill.path === globalSkillPath)?.state,
      "load",
    );
    assert.equal(
      initial.global.some((skill) => skill.path === projectSkillPath),
      false,
    );
    assert.equal(
      initial.project.find((skill) => skill.path === globalSkillPath)?.state,
      "inherit",
    );
    assert.equal(
      initial.project.find((skill) => skill.path === projectSkillPath)?.state,
      "inherit",
    );

    const globallyUnloaded = await updatePiSkill({
      configScope: "global",
      path: globalSkillPath,
      state: "unload",
      workspacePath,
    });
    assert.equal(
      globallyUnloaded.global.find((skill) => skill.path === globalSkillPath)
        ?.effectiveEnabled,
      false,
    );

    const projectLoaded = await updatePiSkill({
      configScope: "project",
      path: globalSkillPath,
      state: "load",
      workspacePath,
    });
    const loadedSkill = projectLoaded.project.find(
      (skill) => skill.path === globalSkillPath,
    );
    assert.equal(loadedSkill?.state, "load");
    assert.equal(loadedSkill?.effectiveEnabled, true);

    const inherited = await updatePiSkill({
      configScope: "project",
      path: globalSkillPath,
      state: "inherit",
      workspacePath,
    });
    const inheritedSkill = inherited.project.find(
      (skill) => skill.path === globalSkillPath,
    );
    assert.equal(inheritedSkill?.state, "inherit");
    assert.equal(inheritedSkill?.effectiveEnabled, false);

    const projectUnloaded = await updatePiSkill({
      configScope: "project",
      path: projectSkillPath,
      state: "unload",
      workspacePath,
    });
    assert.equal(
      projectUnloaded.project.find((skill) => skill.path === projectSkillPath)
        ?.effectiveEnabled,
      false,
    );
    assert.deepEqual(
      (await readSettings(join(workspacePath, ".pi", "settings.json"))).skills,
      ["-skills/project-test-skill/SKILL.md"],
    );

    const projectLocalLoaded = await updatePiSkill({
      configScope: "project",
      path: projectSkillPath,
      state: "load",
      workspacePath,
    });
    assert.equal(
      projectLocalLoaded.project.find((skill) =>
        skill.path === projectSkillPath)?.state,
      "load",
    );
    assert.deepEqual(
      (await readSettings(join(workspacePath, ".pi", "settings.json"))).skills,
      ["+skills/project-test-skill/SKILL.md"],
    );

    const projectLocalInherited = await updatePiSkill({
      configScope: "project",
      path: projectSkillPath,
      state: "inherit",
      workspacePath,
    });
    const projectLocalInheritedSkill = projectLocalInherited.project.find(
      (skill) => skill.path === projectSkillPath,
    );
    assert.equal(projectLocalInheritedSkill?.state, "inherit");
    assert.equal(projectLocalInheritedSkill?.effectiveEnabled, true);
    assert.deepEqual(
      (await readSettings(join(workspacePath, ".pi", "settings.json"))).skills,
      [],
    );
  } finally {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    await rm(root, { recursive: true });
  }
});

test("writes Pi package skill filters and project deltas", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-package-skills-"));
  const agentDir = join(root, "agent");
  const workspacePath = join(root, "workspace");
  const packagePath = join(root, "skill-package");
  const packageSkillPath = join(
    packagePath,
    "skills",
    "package-test-skill",
    "SKILL.md",
  );
  const packageSkillPattern = "skills/package-test-skill/SKILL.md";
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  try {
    await mkdir(join(packagePath, "skills", "package-test-skill"), {
      recursive: true,
    });
    await mkdir(workspacePath, { recursive: true });
    await resolvePiProjectTrust(workspacePath, "trust-session");
    await writeFile(
      join(packagePath, "package.json"),
      JSON.stringify({
        name: "pi-desktop-package-skill-test",
        pi: { skills: ["skills"] },
      }),
      "utf8",
    );
    await writeFile(
      packageSkillPath,
      skillDocument("package-test-skill"),
      "utf8",
    );
    await installPiPackage({
      scope: "user",
      source: packagePath,
      workspacePath,
    });

    const initial = await listPiSkills(workspacePath);
    assert.equal(
      initial.global.find((skill) => skill.path === packageSkillPath)?.state,
      "load",
    );
    assert.equal(
      initial.project.find((skill) => skill.path === packageSkillPath)?.state,
      "inherit",
    );

    const globallyUnloaded = await updatePiSkill({
      configScope: "global",
      path: packageSkillPath,
      state: "unload",
      workspacePath,
    });
    assert.equal(
      globallyUnloaded.global.find((skill) => skill.path === packageSkillPath)
        ?.effectiveEnabled,
      false,
    );
    assert.deepEqual(
      (await readSettings(join(agentDir, "settings.json"))).packages,
      [{
        source: relative(agentDir, packagePath),
        skills: [`-${packageSkillPattern}`],
      }],
    );

    const projectLoaded = await updatePiSkill({
      configScope: "project",
      path: packageSkillPath,
      state: "load",
      workspacePath,
    });
    assert.equal(
      projectLoaded.project.find((skill) => skill.path === packageSkillPath)
        ?.effectiveEnabled,
      true,
    );
    assert.deepEqual(
      (await readSettings(join(workspacePath, ".pi", "settings.json")))
        .packages,
      [{
        source: relative(join(workspacePath, ".pi"), packagePath),
        autoload: false,
        skills: [`+${packageSkillPattern}`],
      }],
    );

    const projectUnloaded = await updatePiSkill({
      configScope: "project",
      path: packageSkillPath,
      state: "unload",
      workspacePath,
    });
    const projectUnloadedSkill = projectUnloaded.project.find(
      (skill) => skill.path === packageSkillPath,
    );
    assert.equal(projectUnloadedSkill?.state, "unload");
    assert.equal(projectUnloadedSkill?.effectiveEnabled, false);
    assert.deepEqual(
      (await readSettings(join(workspacePath, ".pi", "settings.json")))
        .packages,
      [{
        source: relative(join(workspacePath, ".pi"), packagePath),
        autoload: false,
        skills: [`-${packageSkillPattern}`],
      }],
    );

    const inherited = await updatePiSkill({
      configScope: "project",
      path: packageSkillPath,
      state: "inherit",
      workspacePath,
    });
    const inheritedSkill = inherited.project.find(
      (skill) => skill.path === packageSkillPath,
    );
    assert.equal(inheritedSkill?.state, "inherit");
    assert.equal(inheritedSkill?.effectiveEnabled, false);
    assert.deepEqual(
      (await readSettings(join(workspacePath, ".pi", "settings.json")))
        .packages,
      [],
    );
  } finally {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    await rm(root, { recursive: true });
  }
});

test("configures every official Pi package resource type", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-package-resources-"));
  const agentDir = join(root, "agent");
  const workspacePath = join(root, "workspace");
  const packagePath = join(root, "resource-package");
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const fixtures = [
    { key: "extensions", path: "extensions/example.ts", type: "extension" },
    { key: "skills", path: "skills/example/SKILL.md", type: "skill" },
    { key: "prompts", path: "prompts/example.md", type: "prompt" },
    { key: "themes", path: "themes/example.json", type: "theme" },
  ] as const;

  try {
    await Promise.all([
      mkdir(join(packagePath, "extensions"), { recursive: true }),
      mkdir(join(packagePath, "skills", "example"), { recursive: true }),
      mkdir(join(packagePath, "prompts"), { recursive: true }),
      mkdir(join(packagePath, "themes"), { recursive: true }),
      mkdir(workspacePath, { recursive: true }),
    ]);
    await Promise.all([
      writeFile(join(packagePath, "extensions", "example.ts"), "export {};\n"),
      writeFile(
        join(packagePath, "skills", "example", "SKILL.md"),
        skillDocument("example"),
      ),
      writeFile(join(packagePath, "prompts", "example.md"), "Example prompt\n"),
      writeFile(join(packagePath, "themes", "example.json"), "{}\n"),
      writeFile(
        join(packagePath, "package.json"),
        JSON.stringify({
          name: "pi-desktop-package-resource-test",
          pi: {
            extensions: ["extensions"],
            prompts: ["prompts"],
            skills: ["skills"],
            themes: ["themes"],
          },
        }),
      ),
    ]);
    await resolvePiProjectTrust(workspacePath, "trust-session");
    await installPiPackage({
      scope: "user",
      source: packagePath,
      workspacePath,
    });

    const initial = await listPiResources(workspacePath);
    for (const fixture of fixtures) {
      const path = join(packagePath, fixture.path);
      assert.equal(
        initial.global.find((resource) =>
          resource.resourceType === fixture.type && resource.path === path)
          ?.state,
        "load",
      );
      const globallyUnloaded = await updatePiResource({
        configScope: "global",
        path,
        resourceType: fixture.type,
        state: "unload",
        workspacePath,
      });
      assert.equal(
        globallyUnloaded.global.find((resource) => resource.path === path)
          ?.effectiveEnabled,
        false,
      );
      const projectLoaded = await updatePiResource({
        configScope: "project",
        path,
        resourceType: fixture.type,
        state: "load",
        workspacePath,
      });
      assert.equal(
        projectLoaded.project.find((resource) => resource.path === path)
          ?.effectiveEnabled,
        true,
      );
    }

    const globalPackage = (await readSettings(join(agentDir, "settings.json")))
      .packages?.[0];
    const projectPackage = (await readSettings(
      join(workspacePath, ".pi", "settings.json"),
    )).packages?.[0];
    assert.equal(typeof globalPackage, "object");
    assert.equal(typeof projectPackage, "object");
    for (const fixture of fixtures) {
      assert.deepEqual(
        typeof globalPackage === "object" ? globalPackage[fixture.key] : null,
        [`-${fixture.path}`],
      );
      assert.deepEqual(
        typeof projectPackage === "object" ? projectPackage[fixture.key] : null,
        [`+${fixture.path}`],
      );
    }
  } finally {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    await rm(root, { recursive: true });
  }
});
