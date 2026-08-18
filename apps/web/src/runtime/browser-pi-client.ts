import {
  Agent,
  createBranchSummaryMessage,
  convertToLlm,
  createCompactionSummaryMessage,
  estimateContextTokens,
  generateSummary,
} from "@earendil-works/pi-agent-core";
import type {
  AgentEvent,
  AgentMessage,
  StreamFn,
} from "@earendil-works/pi-agent-core";
import { streamSimple as streamOpenAICompletions } from "@earendil-works/pi-ai/api/openai-completions";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import type { Api, Model, Models } from "@earendil-works/pi-ai";
import type {
  PiClient,
  PiClientEvent,
  PiClientEventBody,
  PiAssistantMessageDelta,
  PiModelInfo,
  PiRuntimeReadiness,
  PiSendMessageInput,
  PiThinkingLevel,
  PiThreadMetadata,
  PiThreadSnapshot,
  PiTranscriptMessage,
} from "@assistant-ui/react-pi";
import type { PiFileReference, PiSlashCommand } from "@pi-desktop/contracts";
import { i18n } from "@pi-desktop/desktop-ui/i18n";

import { BrowserResources } from "./browser-resources";
import {
  browserBuiltinProviders,
  getBrowserBuiltinModel,
  getBrowserBuiltinProvider,
  isBrowserBuiltinModel,
} from "./browser-models";
import { browserToolSystemPrompt, createBrowserTools } from "./browser-tools";
import { BrowserWorkspace } from "./browser-workspace";

const DATABASE_NAME = "pi-web";
const DATABASE_VERSION = 2;
const SESSION_STORE = "sessions";
const CONNECTION_KEY = "pi-web-connection";
const CONNECTIONS_KEY = "pi-web-connections";
const ACTIVE_CONNECTION_KEY = "pi-web-active-connection";

export type BrowserPiConnection = {
  apiKey: string;
  baseUrl: string;
  custom: boolean;
  modelId: string;
  provider: string;
  supportsThinking: boolean;
};

const defaultConnection = (): BrowserPiConnection => {
  const provider = browserBuiltinProviders.find((candidate) => candidate.id === "openai")
    ?? browserBuiltinProviders[0];
  const model = provider?.models[0];
  return {
    apiKey: "",
    baseUrl: provider?.baseUrl ?? "",
    custom: false,
    modelId: model?.id ?? "",
    provider: provider?.id ?? "openai",
    supportsThinking: model?.supportsThinking ?? false,
  };
};

type StoredThread = {
  archived: boolean;
  config: Omit<BrowserPiConnection, "apiKey">;
  createdAt: string;
  id: string;
  lastError?: string;
  messages: PiTranscriptMessage[];
  thinkingLevel: PiThinkingLevel;
  title?: string;
  updatedAt: string;
};

type LiveThread = StoredThread & {
  agent?: Agent;
  followUp: string[];
  listeners: Set<(event: PiClientEvent) => void>;
  runAcceptance?: {
    reject: (reason: unknown) => void;
    resolve: () => void;
  };
  runId?: string;
  seq: number;
  status: "failed" | "idle" | "running";
  steering: string[];
  turnIndex: number;
};

const createDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SESSION_STORE)) {
        database.createObjectStore(SESSION_STORE, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("workspace")) {
        database.createObjectStore("workspace");
      }
    };
    request.onsuccess = () => resolve(request.result);
  });

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });

const readStoredThreads = async (): Promise<StoredThread[]> => {
  const database = await createDatabase();
  try {
    return await requestResult(
      database
        .transaction(SESSION_STORE, "readonly")
        .objectStore(SESSION_STORE)
        .getAll() as IDBRequest<StoredThread[]>,
    );
  } finally {
    database.close();
  }
};

const writeStoredThread = async (thread: StoredThread): Promise<void> => {
  const database = await createDatabase();
  try {
    await requestResult(
      database
        .transaction(SESSION_STORE, "readwrite")
        .objectStore(SESSION_STORE)
        .put(thread),
    );
  } finally {
    database.close();
  }
};

const deleteStoredThread = async (threadId: string): Promise<void> => {
  const database = await createDatabase();
  try {
    await requestResult(
      database
        .transaction(SESSION_STORE, "readwrite")
        .objectStore(SESSION_STORE)
        .delete(threadId),
    );
  } finally {
    database.close();
  }
};

const readConnection = (): BrowserPiConnection => {
  const value = window.localStorage.getItem(CONNECTION_KEY);
  const parsed = value
    ? JSON.parse(value) as Partial<BrowserPiConnection>
    : defaultConnection();
  const providerId = typeof parsed.provider === "string"
    ? parsed.provider
    : "openai";
  const builtin = browserBuiltinProviders.find((provider) => provider.id === providerId);
  const baseUrl = typeof parsed.baseUrl === "string" && parsed.baseUrl
    ? parsed.baseUrl
    : builtin?.baseUrl ?? "";
  const modelId = typeof parsed.modelId === "string" && parsed.modelId
    ? parsed.modelId
    : builtin?.models[0]?.id ?? "";
  const model = builtin?.models.find((candidate) => candidate.id === modelId);
  const custom = typeof parsed.custom === "boolean"
    ? parsed.custom
    : !builtin || baseUrl !== builtin.baseUrl;
  return {
    apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
    baseUrl,
    custom,
    modelId,
    provider: providerId,
    supportsThinking: custom
      ? parsed.supportsThinking === true
      : model?.supportsThinking ?? false,
  };
};

const readConnections = (): BrowserPiConnection[] => {
  const value = window.localStorage.getItem(CONNECTIONS_KEY);
  if (!value) {
    return window.localStorage.getItem(CONNECTION_KEY)
      ? [readConnection()].filter((connection) => connection.apiKey.trim())
      : [];
  }
  const parsed = JSON.parse(value) as Partial<BrowserPiConnection>[];
  return parsed.map((connection) => {
    const providerId = typeof connection.provider === "string"
      ? connection.provider
      : "openai";
    const builtin = browserBuiltinProviders.find((provider) => provider.id === providerId);
    const baseUrl = typeof connection.baseUrl === "string" && connection.baseUrl
      ? connection.baseUrl
      : builtin?.baseUrl ?? "";
    const modelId = typeof connection.modelId === "string" && connection.modelId
      ? connection.modelId
      : builtin?.models[0]?.id ?? "";
    const custom = typeof connection.custom === "boolean"
      ? connection.custom
      : !builtin || baseUrl !== builtin.baseUrl;
    return {
      apiKey: typeof connection.apiKey === "string" ? connection.apiKey : "",
      baseUrl,
      custom,
      modelId,
      provider: providerId,
      supportsThinking: custom
        ? connection.supportsThinking === true
        : builtin?.models.find((model) => model.id === modelId)?.supportsThinking ?? false,
    };
  }).filter((connection) =>
    Boolean(
      connection.apiKey.trim() &&
      connection.baseUrl.trim() &&
      connection.modelId.trim() &&
      connection.provider.trim(),
    ));
};

const withoutApiKey = (
  connection: BrowserPiConnection,
): Omit<BrowserPiConnection, "apiKey"> => ({
  baseUrl: connection.baseUrl,
  custom: connection.custom,
  modelId: connection.modelId,
  provider: connection.provider,
  supportsThinking: connection.supportsThinking,
});

const createModel = (
  config: Omit<BrowserPiConnection, "apiKey">,
): Model<Api> => {
  const builtin = !config.custom
    ? getBrowserBuiltinModel(config.provider, config.modelId)
    : undefined;
  if (builtin) return builtin;
  return {
    api: "openai-completions",
    baseUrl: config.baseUrl.replace(/\/$/, ""),
    contextWindow: 128_000,
    cost: {
      cacheRead: 0,
      cacheWrite: 0,
      input: 0,
      output: 0,
    },
    id: config.modelId,
    input: ["text", "image"],
    maxTokens: 16_384,
    name: config.modelId,
    provider: config.provider,
    reasoning: config.supportsThinking,
  };
};

const isConnectionReady = (connection: BrowserPiConnection) =>
  Boolean(
    connection.apiKey.trim() &&
      connection.baseUrl.trim() &&
      connection.modelId.trim() &&
      connection.provider.trim(),
  );

const streamBrowserModel: StreamFn = (model, context, options) => {
  const provider = getBrowserBuiltinProvider(model.provider);
  if (provider && isBrowserBuiltinModel(model)) {
    return (provider.streamSimple as StreamFn)(model, context, {
      ...options,
      maxRetries: 2,
    });
  }
  return streamOpenAICompletions(
    model as Model<"openai-completions">,
    context,
    { ...options, maxRetries: 2 },
  );
};

const toStoredThread = (thread: LiveThread): StoredThread => ({
  archived: thread.archived,
  config: thread.config,
  createdAt: thread.createdAt,
  id: thread.id,
  ...(thread.lastError ? { lastError: thread.lastError } : {}),
  messages: thread.messages,
  thinkingLevel: thread.thinkingLevel,
  ...(thread.title ? { title: thread.title } : {}),
  updatedAt: thread.updatedAt,
});

const userMessage = (
  content: string,
  attachments?: PiSendMessageInput["attachments"],
): AgentMessage => ({
  content: attachments?.length
    ? [{ type: "text", text: content }, ...attachments]
    : content,
  role: "user",
  timestamp: Date.now(),
});

const firstUserText = (messages: readonly PiTranscriptMessage[]) => {
  const message = messages.find((candidate) => candidate.role === "user");
  if (!message || !("content" in message)) return undefined;
  if (typeof message.content === "string") return message.content.trim().slice(0, 60);
  if (!Array.isArray(message.content)) return undefined;
  return message.content
    .flatMap((part) =>
      typeof part === "object" && part !== null && "text" in part
        ? [String(part.text)]
        : [],
    )
    .join(" ")
    .trim()
    .slice(0, 60);
};

const downloadText = (name: string, content: string, type: string) => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.download = name;
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};

const chooseSessionFile = (): Promise<File | undefined> =>
  new Promise((resolve) => {
    const input = document.createElement("input");
    input.accept = ".json,.jsonl,application/json,application/x-ndjson";
    input.type = "file";
    input.addEventListener("change", () => resolve(input.files?.[0]), { once: true });
    input.addEventListener("cancel", () => resolve(undefined), { once: true });
    input.click();
  });

export class BrowserPiClient implements PiClient {
  readonly resources = new BrowserResources();
  readonly workspace = new BrowserWorkspace();
  private connections = readConnections();
  private activeConnection = Math.min(
    Math.max(Number(window.localStorage.getItem(ACTIVE_CONNECTION_KEY) ?? 0), 0),
    Math.max(0, this.connections.length - 1),
  );
  private readonly clearedQueues = new Map<string, { followUp: string[]; steering: string[] }>();
  private readonly ready: Promise<void>;
  private readonly threads = new Map<string, LiveThread>();

  constructor() {
    this.ready = this.restore();
  }

  getConnection(): BrowserPiConnection {
    return { ...(this.connections[this.activeConnection] ?? defaultConnection()) };
  }

  getConnections(): BrowserPiConnection[] {
    return this.connections.map((connection) => ({ ...connection }));
  }

  getActiveConnectionIndex(): number {
    return this.activeConnection;
  }

  updateConnections(connections: readonly BrowserPiConnection[], active = 0): void {
    this.connections = connections.map((connection) => ({ ...connection }));
    this.activeConnection = Math.min(Math.max(active, 0), Math.max(0, this.connections.length - 1));
    window.localStorage.setItem(CONNECTIONS_KEY, JSON.stringify(this.connections));
    window.localStorage.setItem(ACTIVE_CONNECTION_KEY, String(this.activeConnection));
    if (this.connections.length > 0) {
      window.localStorage.setItem(CONNECTION_KEY, JSON.stringify(this.getConnection()));
    } else {
      window.localStorage.removeItem(CONNECTION_KEY);
    }
  }

  selectDefaultModel(provider: string, modelId: string): void {
    const index = this.connections.findIndex(
      (connection) =>
        connection.provider === provider &&
        (!connection.custom || connection.modelId === modelId),
    );
    if (index < 0) return;
    const connection = this.connections[index]!;
    const model = connection.custom
      ? undefined
      : getBrowserBuiltinModel(provider, modelId);
    const next = this.connections.map((candidate, candidateIndex) =>
      candidateIndex === index
        ? {
            ...candidate,
            modelId,
            supportsThinking: model
              ? getSupportedThinkingLevels(model).length > 1
              : candidate.supportsThinking,
          }
        : candidate);
    this.updateConnections(next, index);
  }

  updateConnection(connection: BrowserPiConnection): void {
    this.updateConnections([connection]);
  }

  private connectionFor(config: {
    custom?: boolean;
    modelId: string;
    provider: string;
  }): BrowserPiConnection | undefined {
    return this.connections.find(
      (connection) =>
        connection.provider === config.provider &&
        (connection.custom
          ? config.custom !== false && connection.modelId === config.modelId
          : config.custom !== true),
    );
  }

  private async restore(): Promise<void> {
    for (const stored of await readStoredThreads()) {
      const storedConfig = stored.config as Partial<BrowserPiConnection> & {
        modelId: string;
        provider: string;
      };
      const provider = browserBuiltinProviders.find(
        (candidate) => candidate.id === storedConfig.provider,
      );
      const custom = typeof storedConfig.custom === "boolean"
        ? storedConfig.custom
        : !provider || (
          typeof storedConfig.baseUrl === "string" &&
          storedConfig.baseUrl !== provider.baseUrl
        );
      const model = !custom
        ? getBrowserBuiltinModel(storedConfig.provider, storedConfig.modelId)
        : undefined;
      const configured = this.connectionFor({
        custom,
        modelId: storedConfig.modelId,
        provider: storedConfig.provider,
      });
      const config: Omit<BrowserPiConnection, "apiKey"> = {
        baseUrl: storedConfig.baseUrl ?? provider?.baseUrl ?? "",
        custom,
        modelId: storedConfig.modelId,
        provider: storedConfig.provider,
        supportsThinking: model
          ? getSupportedThinkingLevels(model).length > 1
          : storedConfig.supportsThinking ?? configured?.supportsThinking ?? false,
      };
      this.threads.set(stored.id, {
        ...stored,
        config,
        followUp: [],
        listeners: new Set(),
        seq: 0,
        status: stored.lastError ? "failed" : "idle",
        steering: [],
        turnIndex: 0,
      });
    }
  }

  private requireThread(threadId: string): LiveThread {
    const thread = this.threads.get(threadId);
    if (!thread) throw new Error(i18n.t("web.errors.unknownSession", { id: threadId }));
    return thread;
  }

  private readinessOf(thread: LiveThread): PiRuntimeReadiness {
    if (!thread.config.modelId || !thread.config.baseUrl) {
      return {
        message: i18n.t("web.errors.modelRequired"),
        state: "missing-model",
      };
    }
    if (!this.connectionFor(thread.config)?.apiKey) {
      return {
        message: i18n.t("web.errors.apiKeyRequired"),
        provider: thread.config.provider,
        state: "missing-credentials",
      };
    }
    return {
      selection: {
        modelId: thread.config.modelId,
        provider: thread.config.provider,
      },
      source: "session",
      state: "ready",
    };
  }

  private metadataOf(thread: LiveThread): PiThreadMetadata {
    const queuedMessages = [
      ...thread.steering.map((content, index) => ({
        content,
        id: `steer-${index}`,
        mode: "steer" as const,
      })),
      ...thread.followUp.map((content, index) => ({
        content,
        id: `follow-up-${index}`,
        mode: "followUp" as const,
      })),
    ];
    const tokens = estimateContextTokens(thread.messages as AgentMessage[]).tokens;
    const contextWindow = createModel(thread.config).contextWindow;
    return {
      archived: thread.archived,
      config: {
        modelId: thread.config.modelId,
        provider: thread.config.provider,
        thinkingLevel: thread.thinkingLevel,
      },
      contextUsage: {
        contextWindow,
        percent: Math.min(100, tokens / contextWindow * 100),
        tokens,
      },
      createdAt: thread.createdAt,
      id: thread.id,
      messageCount: thread.messages.length,
      ...(queuedMessages.length ? { queuedMessages } : {}),
      ...(thread.runId ? { runningRunId: thread.runId } : {}),
      status: thread.status,
      ...(thread.title ? { title: thread.title } : {}),
      updatedAt: thread.updatedAt,
      workspacePath: "browser",
    };
  }

  private snapshotOf(thread: LiveThread): PiThreadSnapshot {
    return {
      ...(thread.lastError ? { lastError: thread.lastError } : {}),
      messages: [...thread.messages],
      metadata: this.metadataOf(thread),
      readiness: this.readinessOf(thread),
    };
  }

  private emit(thread: LiveThread, body: PiClientEventBody): void {
    const event = {
      ...body,
      seq: ++thread.seq,
      threadId: thread.id,
    } as PiClientEvent;
    for (const listener of thread.listeners) listener(event);
  }

  private emitQueue(thread: LiveThread): void {
    this.emit(thread, {
      followUp: [...thread.followUp],
      steering: [...thread.steering],
      type: "queue_update",
    });
  }

  private createAgent(thread: LiveThread): Agent {
    const agent = new Agent({
      convertToLlm,
      getApiKey: () => this.connectionFor(thread.config)?.apiKey,
      initialState: {
        messages: thread.messages as AgentMessage[],
        model: createModel(thread.config),
        systemPrompt: [browserToolSystemPrompt, this.resources.systemPrompt()]
          .filter(Boolean)
          .join("\n\n"),
        thinkingLevel: thread.thinkingLevel,
        tools: createBrowserTools(this.workspace, this.resources),
      },
      sessionId: thread.id,
      streamFn: streamBrowserModel,
    });
    agent.subscribe((event) => {
      this.onAgentEvent(thread, event);
    });
    return agent;
  }

  private onAgentEvent(thread: LiveThread, event: AgentEvent): void {
    if (event.type === "agent_start") {
      thread.status = "running";
      thread.lastError = undefined;
      this.emit(thread, { type: "agent_start" });
      return;
    }
    if (event.type === "agent_end") {
      const error = thread.agent?.state.errorMessage;
      thread.status = error ? "failed" : "idle";
      thread.lastError = error;
      thread.runId = undefined;
      this.emit(thread, {
        type: "agent_end",
        willRetry: "willRetry" in event ? Boolean(event.willRetry) : false,
      });
      if (error) this.emit(thread, { error, type: "error" });
      void writeStoredThread(toStoredThread(thread));
      return;
    }
    if (event.type === "turn_start") {
      thread.turnIndex += 1;
      this.emit(thread, { turnIndex: thread.turnIndex, type: "turn_start" });
      return;
    }
    if (event.type === "turn_end") {
      this.emit(thread, { turnIndex: thread.turnIndex, type: "turn_end" });
      return;
    }
    if (event.type === "message_start") {
      if (event.message.role === "user") {
        const content = typeof event.message.content === "string"
          ? event.message.content
          : "";
        const steeringIndex = thread.steering.indexOf(content);
        const followUpIndex = thread.followUp.indexOf(content);
        if (steeringIndex >= 0) thread.steering.splice(steeringIndex, 1);
        if (followUpIndex >= 0) thread.followUp.splice(followUpIndex, 1);
        if (steeringIndex >= 0 || followUpIndex >= 0) this.emitQueue(thread);
      }
      this.emit(thread, {
        message: event.message as PiTranscriptMessage,
        type: "message_start",
      });
      return;
    }
    if (event.type === "message_update") {
      this.emit(thread, {
        assistantMessageEvent:
          event.assistantMessageEvent as unknown as PiAssistantMessageDelta,
        message: event.message as PiTranscriptMessage,
        type: "message_update",
      });
      return;
    }
    if (event.type === "message_end") {
      thread.messages = [...(thread.agent?.state.messages ?? [])] as PiTranscriptMessage[];
      const previousTitle = thread.title;
      thread.title ??= firstUserText(thread.messages);
      thread.updatedAt = new Date().toISOString();
      this.emit(thread, {
        message: event.message as PiTranscriptMessage,
        type: "message_end",
      });
      if (thread.title !== previousTitle) {
        this.emit(thread, {
          name: thread.title,
          type: "session_info_changed",
        });
      }
      if (event.message.role === "user" && thread.runAcceptance) {
        const { resolve } = thread.runAcceptance;
        thread.runAcceptance = undefined;
        resolve();
      }
      void writeStoredThread(toStoredThread(thread));
      return;
    }
    if (event.type === "tool_execution_start") {
      this.emit(thread, {
        args: event.args,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        type: "tool_execution_start",
      });
      return;
    }
    if (event.type === "tool_execution_update") {
      this.emit(thread, {
        partialResult: event.partialResult,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        type: "tool_execution_update",
      });
      return;
    }
    if (event.type === "tool_execution_end") {
      this.emit(thread, {
        isError: event.isError,
        result: event.result,
        toolCallId: event.toolCallId,
        type: "tool_execution_end",
      });
    }
  }

  private startRun(
    thread: LiveThread,
    input: PiSendMessageInput,
  ): Promise<void> {
    const usage = estimateContextTokens(thread.messages as AgentMessage[]).tokens;
    if (thread.messages.length > 4 && usage > createModel(thread.config).contextWindow - 20_000) {
      return this.compactThread(thread.id, undefined, "threshold").then(() =>
        this.startRun(thread, input));
    }
    const connection = this.connectionFor(thread.config);
    if (!connection || !isConnectionReady(connection)) {
      throw new Error(i18n.t("web.errors.connectionRequired"));
    }
    if (connection.custom) {
      thread.config = withoutApiKey(connection);
    } else {
      const model = getBrowserBuiltinModel(
        connection.provider,
        thread.config.modelId,
      );
      if (!model) {
        throw new Error(i18n.t("web.errors.modelUnavailable", {
          model: `${thread.config.provider}/${thread.config.modelId}`,
        }));
      }
      thread.config = {
        ...withoutApiKey(connection),
        modelId: model.id,
        supportsThinking: getSupportedThinkingLevels(model).length > 1,
      };
    }
    if (thread.agent) {
      thread.agent.state.model = createModel(thread.config);
      thread.agent.state.systemPrompt = [browserToolSystemPrompt, this.resources.systemPrompt()]
        .filter(Boolean)
        .join("\n\n");
      thread.agent.state.tools = createBrowserTools(this.workspace, this.resources);
    } else {
      thread.agent = this.createAgent(thread);
    }
    thread.runId = crypto.randomUUID();
    thread.status = "running";
    thread.lastError = undefined;
    thread.updatedAt = new Date().toISOString();
    const accepted = new Promise<void>((resolve, reject) => {
      thread.runAcceptance = { reject, resolve };
    });
    void writeStoredThread(toStoredThread(thread));
    void thread.agent
      .prompt(this.resources.expandPrompt(input.content), input.attachments)
      .catch((reason: unknown) => {
        thread.status = "failed";
        thread.runId = undefined;
        thread.lastError = reason instanceof Error ? reason.message : String(reason);
        thread.runAcceptance?.reject(reason);
        thread.runAcceptance = undefined;
        this.emit(thread, { error: thread.lastError, type: "error" });
        void writeStoredThread(toStoredThread(thread));
      })
      .finally(() => {
        this.emit(thread, { type: "agent_settled" });
      });
    return accepted;
  }

  async listThreads(input?: {
    workspacePath?: string;
    includeArchived?: boolean;
  }): Promise<PiThreadMetadata[]> {
    await this.ready;
    return [...this.threads.values()]
      .filter((thread) => input?.includeArchived || !thread.archived)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .map((thread) => this.metadataOf(thread));
  }

  async createThread(input?: {
    workspacePath?: string;
    title?: string;
    initialMessage?: PiSendMessageInput;
  }): Promise<PiThreadSnapshot> {
    await this.ready;
    const now = new Date().toISOString();
    const thread: LiveThread = {
      archived: false,
      config: withoutApiKey(this.getConnection()),
      createdAt: now,
      followUp: [],
      id: crypto.randomUUID(),
      listeners: new Set(),
      messages: [],
      seq: 0,
      status: "idle",
      steering: [],
      thinkingLevel: "off",
      ...(input?.title ? { title: input.title } : {}),
      turnIndex: 0,
      updatedAt: now,
    };
    this.threads.set(thread.id, thread);
    await writeStoredThread(toStoredThread(thread));
    if (input?.initialMessage) await this.startRun(thread, input.initialMessage);
    return this.snapshotOf(thread);
  }

  async getThread(threadId: string): Promise<PiThreadSnapshot> {
    await this.ready;
    return this.snapshotOf(this.requireThread(threadId));
  }

  async sendMessage(threadId: string, input: PiSendMessageInput): Promise<void> {
    await this.ready;
    const thread = this.requireThread(threadId);
    if (thread.status === "running" && thread.agent) {
      const expandedContent = this.resources.expandPrompt(input.content);
      const message = userMessage(expandedContent, input.attachments);
      if (input.streamingBehavior === "steer") {
        thread.steering.push(expandedContent);
        thread.agent.steer(message);
      } else {
        thread.followUp.push(expandedContent);
        thread.agent.followUp(message);
      }
      this.emitQueue(thread);
      return;
    }
    await this.startRun(thread, input);
  }

  async cancelRun(threadId: string): Promise<void> {
    await this.ready;
    const thread = this.requireThread(threadId);
    if (thread.steering.length + thread.followUp.length > 0) {
      this.clearedQueues.set(threadId, {
        followUp: [...thread.followUp],
        steering: [...thread.steering],
      });
      thread.steering = [];
      thread.followUp = [];
      thread.agent?.clearAllQueues();
      this.emitQueue(thread);
    }
    thread.agent?.abort();
  }

  async clearQueue(
    threadId: string,
  ): Promise<{ steering: string[]; followUp: string[] }> {
    await this.ready;
    const thread = this.requireThread(threadId);
    const cleared = {
      followUp: [...thread.followUp],
      steering: [...thread.steering],
    };
    thread.followUp = [];
    thread.steering = [];
    thread.agent?.clearAllQueues();
    this.emitQueue(thread);
    if (cleared.steering.length + cleared.followUp.length > 0) {
      this.clearedQueues.set(threadId, cleared);
    }
    return cleared;
  }

  consumeClearedQueue(threadId: string): { steering: string[]; followUp: string[] } | undefined {
    const queue = this.clearedQueues.get(threadId);
    this.clearedQueues.delete(threadId);
    return queue;
  }

  async getAvailableModels(): Promise<PiModelInfo[]> {
    const models = this.connections.flatMap((connection): PiModelInfo[] => {
      if (connection.custom) {
        return [{
          availableThinkingLevels: connection.supportsThinking
            ? ["off", "minimal", "low", "medium", "high"] as PiThinkingLevel[]
            : ["off"] as PiThinkingLevel[],
          modelId: connection.modelId,
          name: connection.modelId,
          provider: connection.provider,
          supportsThinking: connection.supportsThinking,
        }];
      }
      const provider = getBrowserBuiltinProvider(connection.provider);
      return provider?.getModels().map((model) => {
        const levels = getSupportedThinkingLevels(model) as PiThinkingLevel[];
        return {
          availableThinkingLevels: levels,
          modelId: model.id,
          name: model.name,
          provider: model.provider,
          supportsThinking: levels.length > 1,
        };
      }) ?? [];
    });
    return [...new Map(
      models.map((model) => [`${model.provider}\u0000${model.modelId}`, model]),
    ).values()];
  }

  async setModel(
    threadId: string,
    input: { provider: string; modelId: string },
  ): Promise<void> {
    await this.ready;
    const thread = this.requireThread(threadId);
    const connection = this.connectionFor(input);
    if (!connection) {
      throw new Error(i18n.t("web.errors.modelUnavailable", {
        model: `${input.provider}/${input.modelId}`,
      }));
    }
    const model = connection.custom
      ? undefined
      : getBrowserBuiltinModel(input.provider, input.modelId);
    if (!connection.custom && !model) {
      throw new Error(i18n.t("web.errors.modelUnavailable", {
        model: `${input.provider}/${input.modelId}`,
      }));
    }
    thread.config = {
      ...withoutApiKey(connection),
      modelId: input.modelId,
      supportsThinking: model
        ? getSupportedThinkingLevels(model).length > 1
        : connection.supportsThinking,
    };
    if (thread.agent) thread.agent.state.model = createModel(thread.config);
    await writeStoredThread(toStoredThread(thread));
    this.emit(thread, { snapshot: this.snapshotOf(thread), type: "snapshot" });
  }

  async setThinkingLevel(
    threadId: string,
    level: PiThinkingLevel,
  ): Promise<void> {
    await this.ready;
    const thread = this.requireThread(threadId);
    thread.thinkingLevel = level;
    if (thread.agent) thread.agent.state.thinkingLevel = level;
    await writeStoredThread(toStoredThread(thread));
    this.emit(thread, { level, type: "thinking_level_changed" });
  }

  async listCommands(): Promise<readonly PiSlashCommand[]> {
    return this.resources.commands();
  }

  async listFileReferences(
    _workspacePath: string,
    query: string,
  ): Promise<readonly PiFileReference[]> {
    if (!this.workspace.selected) return [];
    const normalized = query.trim().toLowerCase().replace(/^@/, "");
    const entries = await this.workspace.walk({ limit: 1_500 });
    return entries
      .filter((entry) => !normalized || entry.path.toLowerCase().includes(normalized))
      .slice(0, 100)
      .map((entry) => ({
        description: entry.kind === "directory" ? i18n.t("web.directory") : i18n.t("web.file"),
        id: entry.path.replace(/^\//, ""),
        isDirectory: entry.kind === "directory",
        label: entry.path.replace(/^\//, ""),
      }));
  }

  async compactThread(
    threadId: string,
    customInstructions?: string,
    reason: "manual" | "threshold" | "overflow" = "manual",
  ): Promise<{ tokensBefore: number; estimatedTokensAfter: number }> {
    await this.ready;
    const thread = this.requireThread(threadId);
    if (thread.status === "running") throw new Error(i18n.t("web.errors.compactionRunning"));
    const allMessages = thread.messages as AgentMessage[];
    const lastUserIndex = allMessages.findLastIndex((message) => message.role === "user");
    const cut = lastUserIndex > 1 ? lastUserIndex : Math.max(1, allMessages.length - 2);
    const messagesToSummarize = allMessages.slice(0, cut);
    if (messagesToSummarize.length < 2) throw new Error(i18n.t("web.errors.compactionEmpty"));
    const retained = allMessages.slice(cut);
    const tokensBefore = estimateContextTokens(allMessages).tokens;
    const model = createModel(thread.config);
    const connection = this.connectionFor(thread.config);
    if (!connection?.apiKey) throw new Error(i18n.t("web.errors.sessionApiKeyRequired"));
    const models = {
      completeSimple: async (
        requestModel: Model<Api>,
        context: Parameters<StreamFn>[1],
        options?: Parameters<StreamFn>[2],
      ) => {
        const stream = await streamBrowserModel(requestModel, context, {
          ...options,
          apiKey: connection.apiKey,
          maxRetries: 2,
        });
        return stream.result();
      },
    } as unknown as Models;

    this.emit(thread, { reason, type: "compaction_start" });
    const previous = messagesToSummarize.findLast(
      (message) => message.role === "compactionSummary",
    ) as { summary?: string } | undefined;
    const summary = await generateSummary(
      messagesToSummarize,
      models,
      model,
      16_384,
      undefined,
      customInstructions,
      previous?.summary,
      thread.thinkingLevel,
    );
    if (!summary.ok) {
      this.emit(thread, { aborted: false, type: "compaction_end", willRetry: false });
      throw summary.error;
    }
    const message = createCompactionSummaryMessage(summary.value, tokensBefore, Date.now());
    thread.messages = [message, ...retained] as PiTranscriptMessage[];
    if (thread.agent) thread.agent.state.messages = thread.messages as AgentMessage[];
    thread.updatedAt = new Date().toISOString();
    await writeStoredThread(toStoredThread(thread));
    this.emit(thread, { message, type: "message_start" });
    this.emit(thread, { message, type: "message_end" });
    this.emit(thread, { aborted: false, type: "compaction_end", willRetry: false });
    this.emit(thread, { snapshot: this.snapshotOf(thread), type: "snapshot" });
    return {
      estimatedTokensAfter: estimateContextTokens(thread.messages as AgentMessage[]).tokens,
      tokensBefore,
    };
  }

  async exportThread(threadId: string, format: "json" | "jsonl"): Promise<void> {
    await this.ready;
    const thread = this.requireThread(threadId);
    const safeTitle = (thread.title || "pi-session").replace(/[^a-zA-Z0-9._-]+/g, "-");
    if (format === "json") {
      downloadText(`${safeTitle}.json`, JSON.stringify(toStoredThread(thread), null, 2), "application/json");
      return;
    }
    const timestamp = thread.createdAt;
    const header = { cwd: "/", id: thread.id, timestamp, type: "session", version: 3 };
    let parentId: string | null = null;
    const entries: Record<string, unknown>[] = [];
    if (thread.title) {
      const id = crypto.randomUUID();
      entries.push({ id, name: thread.title, parentId, timestamp, type: "session_info" });
      parentId = id;
    }
    for (const message of thread.messages) {
      const id = crypto.randomUUID();
      const entry = { id, message, parentId, timestamp: new Date(message.timestamp ?? Date.now()).toISOString(), type: "message" };
      parentId = id;
      entries.push(entry);
    }
    downloadText(
      `${safeTitle}.jsonl`,
      [header, ...entries].map((entry) => JSON.stringify(entry)).join("\n"),
      "application/x-ndjson",
    );
  }

  async importThread(): Promise<string | undefined> {
    await this.ready;
    const file = await chooseSessionFile();
    if (!file) return undefined;
    const text = await file.text();
    let messages: PiTranscriptMessage[];
    let title = file.name.replace(/\.(jsonl?|ndjson)$/i, "");
    if (file.name.toLowerCase().endsWith(".jsonl") || text.trimStart().startsWith('{"type":"session"')) {
      const records = text.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
      const nameRecord = records.find(
        (record) => record.type === "session_info" && typeof record.name === "string",
      );
      if (nameRecord && typeof nameRecord.name === "string") title = nameRecord.name;
      messages = records.flatMap((record): PiTranscriptMessage[] => {
        if (
          record.type === "message" &&
          record.message &&
          typeof record.message === "object"
        ) {
          return [record.message as PiTranscriptMessage];
        }
        if (
          record.kind === "entry" &&
          record.type === "message" &&
          record.message &&
          typeof record.message === "object"
        ) {
          return [record.message as PiTranscriptMessage];
        }
        const timestamp = typeof record.timestamp === "number"
          ? record.timestamp
          : typeof record.timestamp === "string"
            ? record.timestamp
            : Date.now();
        if (record.type === "compaction" && typeof record.summary === "string") {
          return [createCompactionSummaryMessage(
            record.summary,
            typeof record.tokensBefore === "number" ? record.tokensBefore : 0,
            timestamp,
          )];
        }
        if (
          record.type === "branch_summary" &&
          typeof record.summary === "string" &&
          typeof record.fromId === "string"
        ) {
          return [createBranchSummaryMessage(record.summary, record.fromId, timestamp)];
        }
        return [];
      });
    } else {
      const value = JSON.parse(text) as Partial<StoredThread> & { messages?: PiTranscriptMessage[] };
      messages = Array.isArray(value.messages) ? value.messages : [];
      title = value.title || title;
    }
    if (!messages.length) throw new Error(i18n.t("web.errors.invalidSessionFile"));
    const now = new Date().toISOString();
    const thread: LiveThread = {
      archived: false,
      config: withoutApiKey(this.getConnection()),
      createdAt: now,
      followUp: [],
      id: crypto.randomUUID(),
      listeners: new Set(),
      messages,
      seq: 0,
      status: "idle",
      steering: [],
      thinkingLevel: "off",
      title,
      turnIndex: 0,
      updatedAt: now,
    };
    this.threads.set(thread.id, thread);
    await writeStoredThread(toStoredThread(thread));
    return thread.id;
  }

  async renameThread(threadId: string, title: string): Promise<void> {
    await this.ready;
    const thread = this.requireThread(threadId);
    thread.title = title;
    thread.updatedAt = new Date().toISOString();
    await writeStoredThread(toStoredThread(thread));
  }

  async archiveThread(threadId: string): Promise<void> {
    await this.ready;
    const thread = this.requireThread(threadId);
    thread.archived = true;
    await writeStoredThread(toStoredThread(thread));
  }

  async unarchiveThread(threadId: string): Promise<void> {
    await this.ready;
    const thread = this.requireThread(threadId);
    thread.archived = false;
    await writeStoredThread(toStoredThread(thread));
  }

  async deleteThread(threadId: string): Promise<void> {
    await this.ready;
    const thread = this.requireThread(threadId);
    thread.agent?.abort();
    this.threads.delete(threadId);
    await deleteStoredThread(threadId);
  }

  async respondToHostUiRequest(): Promise<void> {
    throw new Error(i18n.t("web.errors.noHostRequest"));
  }

  subscribe(
    threadId: string,
    listener: (event: PiClientEvent) => void,
    options?: { includeSnapshot?: boolean },
  ): () => void {
    let active = true;
    void this.ready.then(() => {
      if (!active) return;
      const thread = this.requireThread(threadId);
      thread.listeners.add(listener);
      if (options?.includeSnapshot !== false) {
        this.emit(thread, { snapshot: this.snapshotOf(thread), type: "snapshot" });
      }
    });
    return () => {
      active = false;
      this.threads.get(threadId)?.listeners.delete(listener);
    };
  }
}
