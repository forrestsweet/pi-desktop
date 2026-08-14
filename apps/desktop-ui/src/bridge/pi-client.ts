import type {
  PiDesktopBridge,
  PiDesktopClientEvent,
  PiDesktopThreadSnapshot,
  PiExtensionUiClientEvent,
  PiExtensionUiState,
} from "@pi-desktop/contracts";
import type {
  PiClient,
  PiClientEvent,
  PiThreadMetadata,
} from "@assistant-ui/react-pi";

import { projectPiThreadTitle } from "../lib/pi-directive.js";

export type PendingPiModel = {
  modelId: string;
  provider: string;
};

export type ClearedPiQueue = {
  followUp: string[];
  steering: string[];
};

export type PiDesktopClient = PiClient & {
  consumeClearedQueue(threadId: string): ClearedPiQueue | undefined;
  getExtensionUiState(threadId: string): PiExtensionUiState | undefined;
  subscribeToExtensionUi(
    listener: (event: PiExtensionUiClientEvent) => void,
  ): () => void;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isExtensionUiState = (value: unknown): value is PiExtensionUiState =>
  isRecord(value) &&
  (value.title === undefined || typeof value.title === "string") &&
  Array.isArray(value.statuses) &&
  value.statuses.every(
    (status) =>
      isRecord(status) &&
      typeof status.key === "string" &&
      typeof status.text === "string",
  ) &&
  Array.isArray(value.widgets) &&
  value.widgets.every(
    (widget) =>
      isRecord(widget) &&
      typeof widget.key === "string" &&
      Array.isArray(widget.lines) &&
      widget.lines.every((line) => typeof line === "string") &&
      (widget.placement === "aboveEditor" ||
        widget.placement === "belowEditor"),
  );

const isExtensionUiEvent = (
  event: PiDesktopClientEvent,
): event is PiExtensionUiClientEvent => {
  if (
    event.type === "pi_extension_ui_state" &&
    isExtensionUiState(event.state)
  ) {
    return true;
  }
  if (
    event.type === "pi_extension_ui_notify" &&
    typeof event.message === "string" &&
    (event.notifyType === "info" ||
      event.notifyType === "warning" ||
      event.notifyType === "error")
  ) {
    return true;
  }
  return (
    event.type === "pi_extension_ui_set_editor_text" &&
    typeof event.text === "string"
  );
};

const projectThreadMetadata = (
  metadata: PiThreadMetadata,
  fallbackTitle?: string,
): PiThreadMetadata => {
  const title = projectPiThreadTitle(metadata.title ?? fallbackTitle);
  return title === metadata.title ? metadata : { ...metadata, title };
};

const firstUserMessageText = (snapshot: PiDesktopThreadSnapshot) => {
  const message = snapshot.messages.find((candidate) => candidate.role === "user");
  if (!message || !("content" in message)) return undefined;
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return undefined;
  return message.content
    .filter(
      (part): part is { text: string; type: "text" } =>
        isRecord(part) && part.type === "text" && typeof part.text === "string",
    )
    .map((part) => part.text)
    .join(" ");
};

const projectThreadSnapshot = (
  snapshot: PiDesktopThreadSnapshot,
  fallbackTitle?: string,
): PiDesktopThreadSnapshot => ({
  ...snapshot,
  metadata: projectThreadMetadata(
    snapshot.metadata,
    firstUserMessageText(snapshot) ?? fallbackTitle,
  ),
});

export const createPiIpcClient = (
  bridge: PiDesktopBridge,
  pendingModel?: {
    get: () => PendingPiModel | null;
    onApplied: (model: PendingPiModel) => void;
  },
): PiDesktopClient => {
  const clearedQueues = new Map<string, ClearedPiQueue>();
  const derivedTitles = new Map<string, string>();
  const extensionUiStates = new Map<string, PiExtensionUiState>();
  const extensionUiListeners = new Set<
    (event: PiExtensionUiClientEvent) => void
  >();

  const rememberSnapshot = (snapshot: PiDesktopThreadSnapshot) => {
    if (snapshot.metadata.title) {
      derivedTitles.set(snapshot.metadata.id, snapshot.metadata.title);
    }
    if (isExtensionUiState(snapshot.extensionUiState)) {
      extensionUiStates.set(snapshot.metadata.id, snapshot.extensionUiState);
      const event: PiExtensionUiClientEvent = {
        seq: 0,
        state: snapshot.extensionUiState,
        threadId: snapshot.metadata.id,
        type: "pi_extension_ui_state",
      };
      for (const listener of extensionUiListeners) listener(event);
    }
    const pendingBodies = Array.isArray(snapshot.extensionUiEvents)
      ? snapshot.extensionUiEvents
      : [];
    for (const body of pendingBodies) {
      const pending = {
        ...body,
        seq: 0,
        threadId: snapshot.metadata.id,
      } as PiDesktopClientEvent;
      if (!isExtensionUiEvent(pending)) continue;
      for (const listener of extensionUiListeners) listener(pending);
    }
  };

  const publishExtensionUiEvent = (event: PiExtensionUiClientEvent) => {
    if (event.type === "pi_extension_ui_state") {
      extensionUiStates.set(event.threadId, event.state);
    }
    for (const listener of extensionUiListeners) listener(event);
  };

  return {
    listThreads: async (...args) => {
      const listed = await bridge.invoke("listThreads", args);
      return Promise.all(listed.map(async (metadata) => {
        let fallbackTitle = derivedTitles.get(metadata.id);
        if (metadata.title === undefined && fallbackTitle === undefined) {
          const snapshot = projectThreadSnapshot(
            await bridge.invoke("getThread", [metadata.id]),
          );
          fallbackTitle = snapshot.metadata.title;
          if (fallbackTitle) derivedTitles.set(metadata.id, fallbackTitle);
        }
        const projected = projectThreadMetadata(metadata, fallbackTitle);
        if (projected.title) derivedTitles.set(projected.id, projected.title);
        return projected;
      }));
    },
    createThread: async (input) => {
      const modelState = pendingModel;
      if (!modelState) {
        const snapshot = projectThreadSnapshot(
          await bridge.invoke("createThread", [input]),
          input?.initialMessage?.content,
        );
        rememberSnapshot(snapshot);
        return snapshot;
      }
      const model = modelState.get();
      if (!model) {
        const snapshot = projectThreadSnapshot(
          await bridge.invoke("createThread", [input]),
          input?.initialMessage?.content,
        );
        rememberSnapshot(snapshot);
        return snapshot;
      }
      const { initialMessage, ...createInput } = input ?? {};
      const snapshot = await bridge.invoke("createThread", [createInput]);
      await bridge.invoke("setModel", [snapshot.metadata.id, model]);
      modelState.onApplied(model);
      if (initialMessage) {
        await bridge.invoke("sendMessage", [snapshot.metadata.id, initialMessage]);
      }
      const current = projectThreadSnapshot(
        await bridge.invoke("getThread", [snapshot.metadata.id]),
        initialMessage?.content,
      );
      rememberSnapshot(current);
      return current;
    },
    getThread: async (...args) => {
      const snapshot = projectThreadSnapshot(
        await bridge.invoke("getThread", args),
      );
      rememberSnapshot(snapshot);
      return snapshot;
    },
    sendMessage: (...args) => bridge.invoke("sendMessage", args),
    cancelRun: (...args) => bridge.invoke("cancelRun", args),
    clearQueue: async (...args) => {
      const queue = await bridge.invoke("clearQueue", args);
      if (queue.steering.length + queue.followUp.length > 0) {
        clearedQueues.set(args[0], queue);
      } else {
        clearedQueues.delete(args[0]);
      }
      return queue;
    },
    consumeClearedQueue: (threadId) => {
      const queue = clearedQueues.get(threadId);
      clearedQueues.delete(threadId);
      return queue;
    },
    getExtensionUiState: (threadId) => extensionUiStates.get(threadId),
    subscribeToExtensionUi: (listener) => {
      extensionUiListeners.add(listener);
      return () => extensionUiListeners.delete(listener);
    },
    getAvailableModels: (...args) => bridge.invoke("getAvailableModels", args),
    setModel: (...args) => bridge.invoke("setModel", args),
    setThinkingLevel: (...args) => bridge.invoke("setThinkingLevel", args),
    renameThread: async (...args) => {
      await bridge.invoke("renameThread", args);
      derivedTitles.set(args[0], args[1]);
    },
    archiveThread: (...args) => bridge.invoke("archiveThread", args),
    unarchiveThread: (...args) => bridge.invoke("unarchiveThread", args),
    deleteThread: async (...args) => {
      await bridge.invoke("deleteThread", args);
      derivedTitles.delete(args[0]);
    },
    respondToHostUiRequest: (...args) =>
      bridge.invoke("respondToHostUiRequest", args),
    subscribe: (threadId, listener, options) => {
      const subscriptionId = crypto.randomUUID();
      bridge.subscribe(
        {
          includeSnapshot: options?.includeSnapshot,
          subscriptionId,
          threadId,
        },
        (event) => {
          const projectedEvent = event.type === "snapshot"
            ? { ...event, snapshot: projectThreadSnapshot(event.snapshot) }
            : event;
          if (projectedEvent.type === "snapshot") {
            rememberSnapshot(projectedEvent.snapshot);
          }
          if (projectedEvent.type === "session_info_changed") {
            if (projectedEvent.name) {
              derivedTitles.set(projectedEvent.threadId, projectedEvent.name);
            } else {
              derivedTitles.delete(projectedEvent.threadId);
            }
          }
          if (isExtensionUiEvent(projectedEvent)) {
            publishExtensionUiEvent(projectedEvent);
            return;
          }
          listener(projectedEvent as PiClientEvent);
        },
      );
      return () => bridge.unsubscribe(subscriptionId);
    },
  };
};
