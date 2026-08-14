import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  createPiNodeClient,
  getPiThreadSupervisor,
} from "@assistant-ui/react-pi/node";
import type {
  PiDesktopThreadSnapshot,
  PiExtensionUiClientEvent,
} from "@pi-desktop/contracts";
import {
  installPiProjectTrustPolicy,
  resolvePiProjectTrust,
} from "./project-trust.js";
import {
  installPiSessionLifecyclePolicy,
  onPiSessionReplacement,
  openPiLiveSession,
} from "./session-lifecycle.js";
import { listPiSlashCommands } from "./slash-commands.js";

const collectExtensionUiEvents = async (
  client: ReturnType<typeof createPiNodeClient>,
  threadId: string,
) => {
  const events: PiExtensionUiClientEvent[] = [];
  const unsubscribe = client.subscribe(threadId, (event) => {
    if (event.type.startsWith("pi_extension_ui_")) {
      events.push(event as unknown as PiExtensionUiClientEvent);
    }
  });
  await client.sendMessage(threadId, { content: "/desktop-extension-ui" });
  unsubscribe();
  return events;
};

test("runs extension session lifecycle commands through Pi AgentSessionRuntime", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-lifecycle-"));
  const workspacePath = join(root, "workspace");
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = join(root, "agent");

  try {
    const extensionDir = join(workspacePath, ".pi", "extensions");
    await mkdir(extensionDir, { recursive: true });
    await writeFile(
      join(extensionDir, "new-session.ts"),
      `export default function (pi) {
	  pi.on("session_start", (_event, ctx) => {
	    ctx.ui.notify("Session started");
	    ctx.ui.setEditorText("Startup draft");
	  });
	  pi.registerCommand("desktop-new-session", {
    description: "Create a replacement session",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "rpc") throw new Error("Expected RPC mode");
      await ctx.newSession();
	    },
	  });
	  pi.registerCommand("desktop-extension-ui", {
	    description: "Exercise the desktop Extension UI host",
	    handler: async (_args, ctx) => {
	      ctx.ui.notify("Notice", "warning");
	      ctx.ui.setStatus("z", "Last");
	      ctx.ui.setStatus("a", "First");
	      ctx.ui.setWidget("details", ["Line one", "Line two"], {
	        placement: "belowEditor",
	      });
	      ctx.ui.setTitle("Pi extension title");
	      ctx.ui.setEditorText("Extension draft");
	    },
	  });
	}\n`,
      "utf8",
    );
    await resolvePiProjectTrust(workspacePath, "trust-session");
    installPiProjectTrustPolicy();
    installPiSessionLifecyclePolicy();

    let client = createPiNodeClient({ workspacePath });
    const initial = await client.createThread({ workspacePath });
    assert.deepEqual(
      (initial as PiDesktopThreadSnapshot).extensionUiEvents,
      [
        {
          message: "Session started",
          notifyType: "info",
          type: "pi_extension_ui_notify",
        },
        {
          text: "Startup draft",
          type: "pi_extension_ui_set_editor_text",
        },
      ],
    );
    assert.equal(
      (await listPiSlashCommands(workspacePath, initial.metadata.id)).some(
        (command) => command.name === "desktop-new-session",
      ),
      true,
    );
    const freshEvents = await collectExtensionUiEvents(
      client,
      initial.metadata.id,
    );
    assert.deepEqual(
      freshEvents.map((event) => event.type),
      [
        "pi_extension_ui_notify",
        "pi_extension_ui_state",
        "pi_extension_ui_state",
        "pi_extension_ui_state",
        "pi_extension_ui_state",
        "pi_extension_ui_set_editor_text",
      ],
    );
    assert.deepEqual(
      (await client.getThread(initial.metadata.id) as PiDesktopThreadSnapshot)
        .extensionUiState,
      {
        statuses: [
          { key: "a", text: "First" },
          { key: "z", text: "Last" },
        ],
        title: "Pi extension title",
        widgets: [
          {
            key: "details",
            lines: ["Line one", "Line two"],
            placement: "belowEditor",
          },
        ],
      },
    );

    const live = await openPiLiveSession(workspacePath, initial.metadata.id);
    live.session.sessionManager.appendMessage({
      content: "persist this session",
      role: "user",
      timestamp: Date.now(),
    });
    live.session.sessionManager.appendMessage({
      api: "anthropic-messages",
      content: [{ text: "persisted", type: "text" }],
      model: "test-model",
      provider: "anthropic",
      role: "assistant",
      stopReason: "stop",
      timestamp: Date.now() + 1,
      usage: {
        cacheRead: 0,
        cacheWrite: 0,
        cost: {
          cacheRead: 0,
          cacheWrite: 0,
          input: 0,
          output: 0,
          total: 0,
        },
        input: 0,
        output: 0,
        totalTokens: 0,
      },
    });
    await client.renameThread(initial.metadata.id, "Resumable Extension UI");
    const listedThreads = await client.listThreads({ workspacePath });
    assert.ok(
      listedThreads.some((thread) => thread.id === initial.metadata.id),
      JSON.stringify(listedThreads),
    );
    await getPiThreadSupervisor().dispose();
    client = createPiNodeClient({ workspacePath });
    const resumedEvents = await collectExtensionUiEvents(
      client,
      initial.metadata.id,
    );
    assert.equal(
      resumedEvents.some(
        (event) => event.type === "pi_extension_ui_notify",
      ),
      true,
    );
    assert.equal(
      resumedEvents.some(
        (event) => event.type === "pi_extension_ui_set_editor_text",
      ),
      true,
    );
    const replacementPromise = new Promise<{
      previousThreadId: string;
      threadId: string;
    }>((resolve) => {
      const unsubscribe = onPiSessionReplacement((replacement) => {
        unsubscribe();
        resolve(replacement);
      });
    });

    await client.sendMessage(initial.metadata.id, {
      content: "/desktop-new-session",
    });
    const replacement = await replacementPromise;
    assert.equal(replacement.previousThreadId, initial.metadata.id);
    assert.notEqual(replacement.threadId, initial.metadata.id);
    assert.equal(
      (await client.getThread(replacement.threadId)).metadata.id,
      replacement.threadId,
    );
  } finally {
    await getPiThreadSupervisor().dispose();
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    await rm(root, { recursive: true });
  }
});
