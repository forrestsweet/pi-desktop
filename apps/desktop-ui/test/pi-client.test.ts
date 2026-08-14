import assert from "node:assert/strict";
import test from "node:test";

import type { PiDesktopBridge } from "@pi-desktop/contracts";

import { createPiIpcClient } from "../src/bridge/pi-client.js";

test("applies a pending model before the first Pi message", async () => {
  const calls: { args: unknown[]; method: string }[] = [];
  const bridge = {
    invoke: async (method: string, args: unknown[]) => {
      calls.push({ args, method });
      if (method === "createThread" || method === "getThread") {
        return {
          messages: [],
          metadata: { id: "thread-1", status: "idle" },
        };
      }
      return undefined;
    },
  } as unknown as PiDesktopBridge;
  const applied: string[] = [];
  const client = createPiIpcClient(bridge, {
    get: () => ({ modelId: "model-1", provider: "provider-1" }),
    onApplied: (model) => applied.push(`${model.provider}/${model.modelId}`),
  });

  await client.createThread({
    initialMessage: { content: "Hello" },
    workspacePath: "/workspace",
  });

  assert.deepEqual(calls, [
    {
      args: [{ workspacePath: "/workspace" }],
      method: "createThread",
    },
    {
      args: ["thread-1", { modelId: "model-1", provider: "provider-1" }],
      method: "setModel",
    },
    {
      args: ["thread-1", { content: "Hello" }],
      method: "sendMessage",
    },
    { args: ["thread-1"], method: "getThread" },
  ]);
  assert.deepEqual(applied, ["provider-1/model-1"]);
});

test("retains a cleared Pi queue until the composer restores it", async () => {
  const bridge = {
    invoke: async (method: string) => {
      assert.equal(method, "clearQueue");
      return { steering: ["redirect"], followUp: ["next"] };
    },
  } as unknown as PiDesktopBridge;
  const client = createPiIpcClient(bridge);

  assert.deepEqual(await client.clearQueue("thread-1"), {
    steering: ["redirect"],
    followUp: ["next"],
  });
  assert.deepEqual(client.consumeClearedQueue("thread-1"), {
    steering: ["redirect"],
    followUp: ["next"],
  });
  assert.equal(client.consumeClearedQueue("thread-1"), undefined);
});

test("projects expanded Pi skill prompts before assistant-ui renders titles", async () => {
  const expandedTitle = `<skill name="lark-base" location="/skills/lark-base/SKILL.md">
Full skill instructions.
</skill>

这是什么`;
  let subscribed:
    | ((event: Parameters<PiDesktopBridge["subscribe"]>[1] extends (
        event: infer Event,
      ) => void
        ? Event
        : never) => void)
    | undefined;
  const snapshot = {
    messages: [],
    metadata: { id: "thread-1", status: "idle" as const, title: expandedTitle },
  };
  const bridge = {
    invoke: async (method: string) => {
      if (method === "listThreads") return [snapshot.metadata];
      if (method === "getThread") return snapshot;
      throw new Error(`Unexpected method: ${method}`);
    },
    subscribe: (_subscription: unknown, listener: typeof subscribed) => {
      subscribed = listener;
    },
    unsubscribe: () => undefined,
  } as unknown as PiDesktopBridge;
  const client = createPiIpcClient(bridge);

  assert.equal((await client.listThreads())[0]?.title, "Lark Base 这是什么");
  assert.equal((await client.getThread("thread-1")).metadata.title, "Lark Base 这是什么");

  const titles: (string | undefined)[] = [];
  client.subscribe("thread-1", (event) => {
    if (event.type === "snapshot") titles.push(event.snapshot.metadata.title);
  });
  subscribed?.({ seq: 1, snapshot, threadId: "thread-1", type: "snapshot" });
  assert.deepEqual(titles, ["Lark Base 这是什么"]);
});

test("keeps the first Pi message as the live thread title before catalog persistence", async () => {
  const initialMessage = "/skill:lark-approval 这是什么";
  const bridge = {
    invoke: async (method: string) => {
      if (method === "createThread") {
        return {
          messages: [],
          metadata: { id: "thread-new", status: "running" as const },
        };
      }
      if (method === "listThreads") {
        return [{ id: "thread-new", status: "running" as const }];
      }
      throw new Error(`Unexpected method: ${method}`);
    },
  } as unknown as PiDesktopBridge;
  const client = createPiIpcClient(bridge);

  const created = await client.createThread({
    initialMessage: { content: initialMessage },
    workspacePath: "/workspace",
  });

  assert.equal(created.metadata.title, "Lark Approval 这是什么");
  assert.equal(
    (await client.listThreads({ workspacePath: "/workspace" }))[0]?.title,
    "Lark Approval 这是什么",
  );
});

test("recovers a missing catalog title from the Pi snapshot after switching", async () => {
  const expandedTitle = `<skill name="lark-approval" location="/skills/lark-approval/SKILL.md">
Full skill instructions.
</skill>

这是什么`;
  const calls: string[] = [];
  const bridge = {
    invoke: async (method: string) => {
      calls.push(method);
      if (method === "listThreads") {
        return [{ id: "thread-latest", status: "idle" as const }];
      }
      if (method === "getThread") {
        return {
          messages: [
            { content: expandedTitle, role: "user" as const, timestamp: 1 },
          ],
          metadata: { id: "thread-latest", status: "idle" as const },
        };
      }
      throw new Error(`Unexpected method: ${method}`);
    },
  } as unknown as PiDesktopBridge;
  const client = createPiIpcClient(bridge);

  assert.equal((await client.listThreads())[0]?.title, "Lark Approval 这是什么");
  assert.deepEqual(calls, ["listThreads", "getThread"]);
});

test("projects Pi extension UI state and keeps host events out of the core runtime", async () => {
  let subscribed:
    | ((event: Parameters<PiDesktopBridge["subscribe"]>[1] extends (
        event: infer Event,
      ) => void
        ? Event
        : never) => void)
    | undefined;
  const bridge = {
    invoke: async (method: string) => {
      assert.equal(method, "getThread");
      return {
        extensionUiEvents: [
          {
            message: "Started",
            notifyType: "info",
            type: "pi_extension_ui_notify",
          },
          {
            text: "Startup draft",
            type: "pi_extension_ui_set_editor_text",
          },
        ],
        extensionUiState: {
          statuses: [{ key: "ext", text: "Ready" }],
          title: "Pi extension",
          widgets: [],
        },
        messages: [],
        metadata: { id: "thread-1", status: "idle" },
      };
    },
    subscribe: (_subscription: unknown, listener: typeof subscribed) => {
      subscribed = listener;
    },
    unsubscribe: () => undefined,
  } as unknown as PiDesktopBridge;
  const client = createPiIpcClient(bridge);
  const extensionEvents: string[] = [];
  const runtimeEvents: string[] = [];
  client.subscribeToExtensionUi((event) => extensionEvents.push(event.type));

  await client.getThread("thread-1");
  assert.deepEqual(client.getExtensionUiState("thread-1"), {
    statuses: [{ key: "ext", text: "Ready" }],
    title: "Pi extension",
    widgets: [],
  });

  client.subscribe("thread-1", (event) => runtimeEvents.push(event.type));
  subscribed?.({
    message: "Watch out",
    notifyType: "warning",
    seq: 2,
    threadId: "thread-1",
    type: "pi_extension_ui_notify",
  });
  subscribed?.({
    seq: 3,
    threadId: "thread-1",
    type: "agent_start",
  });

  assert.deepEqual(extensionEvents, [
    "pi_extension_ui_state",
    "pi_extension_ui_notify",
    "pi_extension_ui_set_editor_text",
    "pi_extension_ui_notify",
  ]);
  assert.deepEqual(runtimeEvents, ["agent_start"]);
});
