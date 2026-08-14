import assert from "node:assert/strict";
import test from "node:test";

import {
  parsePiAgentSettings,
  parsePiBashRequest,
  parsePiClientInvocation,
  parsePiDesktopSubscription,
  parsePiFileReferenceQuery,
  parsePiPackageMutationRequest,
  parsePiPackageSearchRequest,
  parsePiPackageSource,
  parsePiPackageUpdateRequest,
  parsePiSessionExportRequest,
  parsePiSessionNavigateRequest,
  parsePiSessionTarget,
  parsePiResourceMutationRequest,
  parsePiWindowTitle,
} from "./ipc.js";

const agentSettings = {
  autoCompaction: true,
  autoResizeImages: true,
  blockImages: false,
  defaultProjectTrust: "ask" as const,
  enableInstallTelemetry: false,
  enableSkillCommands: true,
  followUpMode: "one-at-a-time" as const,
  hideThinkingBlock: false,
  mermaidRenderingMode: "final" as const,
  retryEnabled: true,
  steeringMode: "all" as const,
  transport: "auto" as const,
};

test("validates official Pi agent settings", () => {
  assert.deepEqual(parsePiAgentSettings(agentSettings), agentSettings);
  assert.throws(() =>
    parsePiAgentSettings({ ...agentSettings, transport: "polling" }),
  );
});

test("accepts official PiClient invocation shapes", () => {
  assert.deepEqual(
    parsePiClientInvocation({
      args: [{ workspacePath: "/tmp/project" }],
      method: "listThreads",
    }),
    {
      args: [{ workspacePath: "/tmp/project" }],
      method: "listThreads",
    },
  );
  assert.deepEqual(
    parsePiClientInvocation({
      args: ["thread-id", { content: "Hello" }],
      method: "sendMessage",
    }),
    {
      args: ["thread-id", { content: "Hello" }],
      method: "sendMessage",
    },
  );
  assert.deepEqual(
    parsePiClientInvocation({
      args: ["thread-id", "max"],
      method: "setThinkingLevel",
    }),
    {
      args: ["thread-id", "max"],
      method: "setThinkingLevel",
    },
  );
});

test("rejects malformed PiClient invocations", () => {
  assert.throws(() =>
    parsePiClientInvocation({ args: [], method: "sendMessage" }),
  );
  assert.throws(() =>
    parsePiClientInvocation({
      args: ["thread-id", "extreme"],
      method: "setThinkingLevel",
    }),
  );
});

test("validates event subscriptions", () => {
  assert.deepEqual(
    parsePiDesktopSubscription({
      includeSnapshot: false,
      subscriptionId: "subscription-id",
      threadId: "thread-id",
    }),
    {
      includeSnapshot: false,
      subscriptionId: "subscription-id",
      threadId: "thread-id",
    },
  );
  assert.throws(() =>
    parsePiDesktopSubscription({ subscriptionId: "", threadId: "thread-id" }),
  );
});

test("preserves Pi extension window titles at the IPC boundary", () => {
  assert.equal(parsePiWindowTitle("pi - project"), "pi - project");
  assert.equal(parsePiWindowTitle(""), "");
  assert.throws(() => parsePiWindowTitle(undefined));
});

test("validates Pi session operation boundaries", () => {
  const target = { threadId: "thread-id", workspacePath: "/tmp/project" };
  assert.deepEqual(parsePiSessionTarget(target), target);
  assert.deepEqual(
    parsePiSessionNavigateRequest({
      ...target,
      customInstructions: "preserve decisions",
      summarize: true,
      targetId: "entry-id",
    }),
    {
      ...target,
      customInstructions: "preserve decisions",
      summarize: true,
      targetId: "entry-id",
    },
  );
  assert.deepEqual(parsePiSessionExportRequest({ ...target, format: "jsonl" }), {
    ...target,
    format: "jsonl",
  });
  assert.throws(() => parsePiSessionTarget({ ...target, threadId: "" }));
  assert.throws(() =>
    parsePiSessionNavigateRequest({
      ...target,
      summarize: "yes",
      targetId: "entry-id",
    }),
  );
  assert.throws(() =>
    parsePiSessionExportRequest({ ...target, format: "markdown" }),
  );
});

test("validates Pi file completion and shell boundaries", () => {
  const target = { threadId: "thread-id", workspacePath: "/tmp/project" };
  assert.equal(parsePiFileReferenceQuery("src/ind"), "src/ind");
  assert.throws(() => parsePiFileReferenceQuery("bad\0query"));

  const request = {
    ...target,
    command: "git status",
    excludeFromContext: true,
  };
  assert.deepEqual(parsePiBashRequest(request), request);
  assert.throws(() => parsePiBashRequest({ ...request, command: " " }));
  assert.throws(() =>
    parsePiBashRequest({ ...request, excludeFromContext: "yes" }),
  );
});

test("validates Pi package catalog and mutation requests", () => {
  const search = {
    offset: 0,
    query: "tools",
    resourceType: "extension" as const,
    sort: "downloads" as const,
  };
  assert.deepEqual(parsePiPackageSearchRequest(search), search);
  assert.throws(() => parsePiPackageSearchRequest({ ...search, offset: -1 }));
  assert.throws(() => parsePiPackageSearchRequest({ ...search, sort: "stars" }));

  const mutation = {
    scope: "project" as const,
    source: "npm:pi-tools",
    workspacePath: "/tmp/project",
  };
  assert.deepEqual(parsePiPackageMutationRequest(mutation), mutation);
  assert.throws(() => parsePiPackageMutationRequest({ ...mutation, source: "" }));
  assert.throws(() => parsePiPackageMutationRequest({ ...mutation, scope: "temporary" }));
  const update = {
    source: mutation.source,
    workspacePath: mutation.workspacePath,
  };
  assert.deepEqual(parsePiPackageUpdateRequest(update), update);
  assert.throws(() => parsePiPackageUpdateRequest({ ...update, source: "" }));
  assert.equal(parsePiPackageSource(" npm:pi-tools "), "npm:pi-tools");
  assert.throws(() => parsePiPackageSource(""));
});

test("validates official Pi resource configuration states", () => {
  const globalMutation = {
    configScope: "global" as const,
    path: "/tmp/skills/pdf/SKILL.md",
    resourceType: "skill" as const,
    state: "unload" as const,
    workspacePath: "/tmp/project",
  };
  assert.deepEqual(parsePiResourceMutationRequest(globalMutation), globalMutation);
  assert.deepEqual(
    parsePiResourceMutationRequest({
      ...globalMutation,
      configScope: "project",
      state: "inherit",
    }),
    { ...globalMutation, configScope: "project", state: "inherit" },
  );
  assert.throws(() =>
    parsePiResourceMutationRequest({ ...globalMutation, state: "inherit" }),
  );
  assert.throws(() =>
    parsePiResourceMutationRequest({ ...globalMutation, path: "" }),
  );
  assert.throws(() =>
    parsePiResourceMutationRequest({ ...globalMutation, resourceType: "all" }),
  );
});
