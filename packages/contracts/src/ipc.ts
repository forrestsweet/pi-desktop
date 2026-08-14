import type {
  PiClient,
  PiClientEvent,
  PiThreadSnapshot,
} from "@assistant-ui/react-pi";

export const PI_DESKTOP_CHANNELS = {
  activateWorkspace: "pi-desktop:activate-workspace",
  abortBash: "pi-desktop:abort-bash",
  bootstrap: "pi-desktop:bootstrap",
  chooseWorkspace: "pi-desktop:choose-workspace",
  cloneSession: "pi-desktop:clone-session",
  compactSession: "pi-desktop:compact-session",
  event: "pi-desktop:event",
  exportSession: "pi-desktop:export-session",
  executeBash: "pi-desktop:execute-bash",
  forkSession: "pi-desktop:fork-session",
  getPackageDetail: "pi-desktop:get-package-detail",
  getSessionTree: "pi-desktop:get-session-tree",
  importSession: "pi-desktop:import-session",
  invoke: "pi-desktop:invoke",
  listAgentSettings: "pi-desktop:list-agent-settings",
  listCommands: "pi-desktop:list-commands",
  listFileReferences: "pi-desktop:list-file-references",
  searchPackages: "pi-desktop:search-packages",
  sessionReplaced: "pi-desktop:session-replaced",
  listPackages: "pi-desktop:list-packages",
  installPackage: "pi-desktop:install-package",
  listResources: "pi-desktop:list-resources",
  reloadResources: "pi-desktop:reload-resources",
  updatePackage: "pi-desktop:update-package",
  updateResource: "pi-desktop:update-resource",
  removePackage: "pi-desktop:remove-package",
  listProviders: "pi-desktop:list-providers",
  listRunTimings: "pi-desktop:list-run-timings",
  loginProvider: "pi-desktop:login-provider",
  logoutProvider: "pi-desktop:logout-provider",
  navigateSessionTree: "pi-desktop:navigate-session-tree",
  providerAuthEvent: "pi-desktop:provider-auth-event",
  resolveProjectTrust: "pi-desktop:resolve-project-trust",
  respondProviderAuth: "pi-desktop:respond-provider-auth",
  cancelProviderAuth: "pi-desktop:cancel-provider-auth",
  subscribe: "pi-desktop:subscribe",
  setThreadPinned: "pi-desktop:set-thread-pinned",
  setWindowTitle: "pi-desktop:set-window-title",
  unsubscribe: "pi-desktop:unsubscribe",
  updateAgentSettings: "pi-desktop:update-agent-settings",
} as const;

export const PI_CLIENT_INVOKE_METHODS = [
  "listThreads",
  "createThread",
  "getThread",
  "sendMessage",
  "cancelRun",
  "clearQueue",
  "getAvailableModels",
  "setModel",
  "setThinkingLevel",
  "renameThread",
  "archiveThread",
  "unarchiveThread",
  "deleteThread",
  "respondToHostUiRequest",
] as const satisfies readonly Exclude<keyof PiClient, "subscribe">[];

export type PiClientInvokeMethod = (typeof PI_CLIENT_INVOKE_METHODS)[number];

export type PiClientMethodArgs<Method extends PiClientInvokeMethod> =
  PiClient[Method] extends (...args: infer Args) => unknown ? Args : never;

export type PiClientMethodResult<Method extends PiClientInvokeMethod> =
  PiClient[Method] extends (...args: never[]) => infer Result
    ? Awaited<Result>
    : never;

export type PiClientInvocation = {
  [Method in PiClientInvokeMethod]: {
    args: PiClientMethodArgs<Method>;
    method: Method;
  };
}[PiClientInvokeMethod];

export type PiDesktopBootstrap = {
  defaultWorkspacePath: string;
  effectiveWorkspacePath: string;
  pinnedThreadIds: readonly string[];
  recentWorkspacePaths: readonly string[];
  workspacePath: string | null;
};

export type PiProjectTrustChoice =
  | "trust"
  | "trust-parent"
  | "trust-session"
  | "do-not-trust"
  | "do-not-trust-session";

export type PiProjectTrustState =
  | {
      status: "resolved";
      trusted: boolean;
    }
  | {
      parentPath?: string;
      status: "prompt";
      workspacePath: string;
    };

export type PiSessionReplacement = {
  bootstrap: PiDesktopBootstrap;
  previousThreadId: string;
  threadId: string;
  workspacePath: string;
};

export type PiAgentSettings = {
  autoCompaction: boolean;
  autoResizeImages: boolean;
  blockImages: boolean;
  defaultProjectTrust: "ask" | "always" | "never";
  enableInstallTelemetry: boolean;
  enableSkillCommands: boolean;
  followUpMode: "all" | "one-at-a-time";
  hideThinkingBlock: boolean;
  mermaidRenderingMode: "off" | "final" | "streaming";
  retryEnabled: boolean;
  steeringMode: "all" | "one-at-a-time";
  transport: "auto" | "sse" | "websocket" | "websocket-cached";
};

export type PiPackageScope = "project" | "user";
export type PiPackageResourceType = "extension" | "prompt" | "skill" | "theme";
export type PiPackageCatalogSort = "downloads" | "name" | "relevance" | "updated";

export type PiPackageInfo = {
  filtered: boolean;
  installedPath?: string;
  scope: PiPackageScope;
  source: string;
  updateAvailable: boolean;
};

export type PiPackageCatalogItem = {
  description?: string;
  keywords: readonly string[];
  monthlyDownloads: number;
  name: string;
  previewUrl?: string;
  publishedAt: string;
  publisher?: string;
  resourceTypes: readonly PiPackageResourceType[];
  source: string;
  version: string;
};

export type PiPackageDetail = PiPackageCatalogItem & {
  author?: string;
  dependencyCount: number;
  homepage?: string;
  license?: string;
  peerDependencyCount: number;
  readme?: string;
  repository?: string;
  size?: number;
  weeklyDownloads: number;
};

export type PiPackageSearchRequest = {
  offset: number;
  query: string;
  resourceType: PiPackageResourceType | "all";
  sort: PiPackageCatalogSort;
};

export type PiPackageSearchResponse = {
  items: readonly PiPackageCatalogItem[];
  nextOffset: number | null;
  total: number;
};

export type PiPackageMutationRequest = {
  scope: PiPackageScope;
  source: string;
  workspacePath: string;
};

export type PiPackageUpdateRequest = {
  source: string;
  workspacePath: string;
};

export type PiResourceType = PiPackageResourceType;
export type PiResourceConfigScope = "global" | "project";
export type PiResourceConfigState = "inherit" | "load" | "unload";

export type PiResourceInfo = {
  baseDir?: string;
  displayName: string;
  effectiveEnabled: boolean;
  inherited: boolean;
  origin: "package" | "top-level";
  path: string;
  scope: PiPackageScope;
  source: string;
  resourceType: PiResourceType;
  state: PiResourceConfigState;
};

export type PiResources = {
  global: readonly PiResourceInfo[];
  project: readonly PiResourceInfo[];
};

export type PiResourceMutationRequest = {
  configScope: PiResourceConfigScope;
  path: string;
  resourceType: PiResourceType;
  state: PiResourceConfigState;
  workspacePath: string;
};

export type PiDesktopSubscription = {
  includeSnapshot?: boolean;
  subscriptionId: string;
  threadId: string;
};

export type PiExtensionUiStatus = {
  key: string;
  text: string;
};

export type PiExtensionUiWidget = {
  key: string;
  lines: readonly string[];
  placement: "aboveEditor" | "belowEditor";
};

export type PiExtensionUiState = {
  statuses: readonly PiExtensionUiStatus[];
  title?: string;
  widgets: readonly PiExtensionUiWidget[];
};

export type PiExtensionUiClientEvent =
  | {
      message: string;
      notifyType: "info" | "warning" | "error";
      seq: number;
      threadId: string;
      type: "pi_extension_ui_notify";
    }
  | {
      seq: number;
      state: PiExtensionUiState;
      threadId: string;
      type: "pi_extension_ui_state";
    }
  | {
      seq: number;
      text: string;
      threadId: string;
      type: "pi_extension_ui_set_editor_text";
    };

export type PiExtensionUiEventBody =
  | Omit<
      Extract<PiExtensionUiClientEvent, { type: "pi_extension_ui_notify" }>,
      "seq" | "threadId"
    >
  | Omit<
      Extract<PiExtensionUiClientEvent, { type: "pi_extension_ui_state" }>,
      "seq" | "threadId"
    >
  | Omit<
      Extract<
        PiExtensionUiClientEvent,
        { type: "pi_extension_ui_set_editor_text" }
      >,
      "seq" | "threadId"
    >;

export type PiDesktopThreadSnapshot = PiThreadSnapshot & {
  extensionUiEvents?: readonly PiExtensionUiEventBody[];
  extensionUiState?: PiExtensionUiState;
};

type PiSnapshotClientEvent = Extract<PiClientEvent, { type: "snapshot" }>;

export type PiDesktopClientEvent =
  | Exclude<PiClientEvent, PiSnapshotClientEvent>
  | (Omit<PiSnapshotClientEvent, "snapshot"> & {
      snapshot: PiDesktopThreadSnapshot;
    })
  | PiExtensionUiClientEvent;

export type PiDesktopEvent = {
  event: PiDesktopClientEvent;
  subscriptionId: string;
};

export type PiSlashCommand = {
  argumentHint?: string;
  description?: string;
  location?: "project" | "temporary" | "user";
  name: string;
  path?: string;
  source: "extension" | "prompt" | "skill";
};

export type PiRunTiming = {
  totalDurationMs: number;
  userMessageTimestamp: number;
};

export type PiFileReference = {
  description?: string;
  id: string;
  isDirectory: boolean;
  label: string;
};

export type PiBashRequest = PiSessionTarget & {
  command: string;
  excludeFromContext: boolean;
};

export type PiBashResult = {
  cancelled: boolean;
  exitCode: number | undefined;
  fullOutputPath?: string;
  output: string;
  truncated: boolean;
};

export type PiSessionTarget = {
  threadId: string;
  workspacePath: string;
};

export type PiSessionTreeNodeKind =
  | "assistant"
  | "bash"
  | "branch-summary"
  | "compaction"
  | "custom"
  | "label"
  | "model"
  | "other"
  | "thinking"
  | "tool"
  | "user";

export type PiSessionTreeNode = {
  children: readonly PiSessionTreeNode[];
  id: string;
  kind: PiSessionTreeNodeKind;
  label?: string;
  parentId: string | null;
  text?: string;
  timestamp: string;
};

export type PiSessionTree = {
  leafId: string | null;
  roots: readonly PiSessionTreeNode[];
};

export type PiSessionNavigateRequest = PiSessionTarget & {
  customInstructions?: string;
  summarize: boolean;
  targetId: string;
};

export type PiSessionNavigationResult = {
  cancelled: boolean;
  editorText?: string;
};

export type PiSessionReplacementResult = {
  cancelled: boolean;
  editorText?: string;
  threadId?: string;
  workspacePath?: string;
};

export type PiSessionCompactionResult = {
  estimatedTokensAfter?: number;
  tokensBefore: number;
};

export type PiSessionExportFormat = "html" | "jsonl";

export type PiSessionExportRequest = PiSessionTarget & {
  format: PiSessionExportFormat;
};

export type PiSessionFileResult = {
  cancelled: boolean;
  path?: string;
};

export type PiSessionImportWorkerResult = PiSessionReplacementResult & {
  missingCwd?: string;
};

export type PiProviderAuthType = "api_key" | "oauth";

export type PiProviderInfo = {
  configured: boolean;
  credentialType?: PiProviderAuthType;
  id: string;
  methods: readonly {
    interactive: boolean;
    label: string;
    type: PiProviderAuthType;
  }[];
  name: string;
  source?: string;
};

export type PiProviderAuthPrompt =
  | {
      message: string;
      placeholder?: string;
      type: "manual_code" | "secret" | "text";
    }
  | {
      message: string;
      options: readonly {
        description?: string;
        id: string;
        label: string;
      }[];
      type: "select";
    };

export type PiProviderAuthNotification =
  | {
      instructions?: string;
      type: "auth_url";
      url: string;
    }
  | {
      expiresInSeconds?: number;
      intervalSeconds?: number;
      type: "device_code";
      userCode: string;
      verificationUri: string;
    }
  | {
      links?: readonly { label?: string; url: string }[];
      message: string;
      type: "info";
    }
  | {
      message: string;
      type: "progress";
    };

export type PiProviderAuthEvent =
  | {
      flowId: string;
      notification: PiProviderAuthNotification;
      type: "notification";
    }
  | {
      flowId: string;
      prompt: PiProviderAuthPrompt;
      promptId: string;
      type: "prompt";
    };

export type PiProviderLoginInput = {
  authType: PiProviderAuthType;
  flowId: string;
  providerId: string;
  workspacePath: string;
};

export interface PiDesktopBridge {
  activateWorkspace(workspacePath: string | null): Promise<PiDesktopBootstrap>;
  abortBash(target: PiSessionTarget): Promise<void>;
  bootstrap(): Promise<PiDesktopBootstrap>;
  chooseWorkspace(): Promise<PiDesktopBootstrap | null>;
  cloneSession(target: PiSessionTarget): Promise<PiSessionReplacementResult>;
  compactSession(
    target: PiSessionTarget,
    customInstructions?: string,
  ): Promise<PiSessionCompactionResult>;
  exportSession(request: PiSessionExportRequest): Promise<PiSessionFileResult>;
  executeBash(request: PiBashRequest): Promise<PiBashResult>;
  forkSession(
    target: PiSessionTarget,
    entryId: string,
  ): Promise<PiSessionReplacementResult>;
  getSessionTree(target: PiSessionTarget): Promise<PiSessionTree>;
  importSession(target: PiSessionTarget): Promise<PiSessionReplacementResult>;
  invoke<Method extends PiClientInvokeMethod>(
    method: Method,
    args: PiClientMethodArgs<Method>,
  ): Promise<PiClientMethodResult<Method>>;
  getPackageDetail(source: string): Promise<PiPackageDetail>;
  listAgentSettings(workspacePath: string): Promise<PiAgentSettings>;
  listCommands(
    workspacePath: string,
    threadId?: string,
  ): Promise<readonly PiSlashCommand[]>;
  listFileReferences(
    workspacePath: string,
    query: string,
  ): Promise<readonly PiFileReference[]>;
  listPackages(workspacePath: string): Promise<readonly PiPackageInfo[]>;
  listResources(workspacePath: string): Promise<PiResources>;
  reloadResources(): Promise<void>;
  searchPackages(request: PiPackageSearchRequest): Promise<PiPackageSearchResponse>;
  installPackage(request: PiPackageMutationRequest): Promise<readonly PiPackageInfo[]>;
  updatePackage(request: PiPackageUpdateRequest): Promise<readonly PiPackageInfo[]>;
  removePackage(request: PiPackageMutationRequest): Promise<readonly PiPackageInfo[]>;
  updateResource(request: PiResourceMutationRequest): Promise<PiResources>;
  listProviders(workspacePath: string): Promise<readonly PiProviderInfo[]>;
  listRunTimings(
    workspacePath: string,
    threadId: string,
  ): Promise<readonly PiRunTiming[]>;
  loginProvider(input: PiProviderLoginInput): Promise<void>;
  logoutProvider(workspacePath: string, providerId: string): Promise<void>;
  navigateSessionTree(
    request: PiSessionNavigateRequest,
  ): Promise<PiSessionNavigationResult>;
  onProviderAuthEvent(listener: (event: PiProviderAuthEvent) => void): () => void;
  onSessionReplaced(listener: (event: PiSessionReplacement) => void): () => void;
  resolveProjectTrust(
    workspacePath: string,
    choice?: PiProjectTrustChoice,
  ): Promise<PiProjectTrustState>;
  respondProviderAuth(flowId: string, promptId: string, value: string): void;
  cancelProviderAuth(flowId: string): void;
  setThreadPinned(threadId: string, pinned: boolean): Promise<PiDesktopBootstrap>;
  setWindowTitle(title: string): void;
  subscribe(
    subscription: PiDesktopSubscription,
    listener: (event: PiDesktopClientEvent) => void,
  ): void;
  unsubscribe(subscriptionId: string): void;
  updateAgentSettings(
    workspacePath: string,
    settings: PiAgentSettings,
  ): Promise<PiAgentSettings>;
}

export type PiWorkerRequest =
  | {
      invocation: PiClientInvocation;
      requestId: string;
      type: "invoke";
    }
  | ({ type: "subscribe" } & PiDesktopSubscription)
  | {
      requestId: string;
      type: "listAgentSettings";
      workspacePath: string;
    }
  | {
      requestId: string;
      threadId?: string;
      type: "listCommands";
      workspacePath: string;
    }
  | {
      query: string;
      requestId: string;
      type: "listFileReferences";
      workspacePath: string;
    }
  | ({ requestId: string; type: "executeBash" } & PiBashRequest)
  | ({ requestId: string; type: "abortBash" } & PiSessionTarget)
  | ({ requestId: string; type: "getSessionTree" } & PiSessionTarget)
  | ({ requestId: string; type: "navigateSessionTree" } & PiSessionNavigateRequest)
  | ({
      entryId: string;
      requestId: string;
      type: "forkSession";
    } & PiSessionTarget)
  | ({ requestId: string; type: "cloneSession" } & PiSessionTarget)
  | ({
      customInstructions?: string;
      requestId: string;
      type: "compactSession";
    } & PiSessionTarget)
  | ({
      format: PiSessionExportFormat;
      outputPath: string;
      requestId: string;
      type: "exportSession";
    } & PiSessionTarget)
  | ({
      cwdOverride?: string;
      inputPath: string;
      requestId: string;
      type: "importSession";
    } & PiSessionTarget)
  | {
      requestId: string;
      type: "listPackages";
      workspacePath: string;
    }
  | {
      requestId: string;
      type: "listResources";
      workspacePath: string;
    }
  | {
      requestId: string;
      type: "reloadResources";
    }
  | {
      request: PiPackageSearchRequest;
      requestId: string;
      type: "searchPackages";
    }
  | {
      requestId: string;
      source: string;
      type: "getPackageDetail";
    }
  | ({ requestId: string; type: "installPackage" } & PiPackageMutationRequest)
  | ({ requestId: string; type: "updatePackage" } & PiPackageUpdateRequest)
  | ({ requestId: string; type: "removePackage" } & PiPackageMutationRequest)
  | ({ requestId: string; type: "updateResource" } & PiResourceMutationRequest)
  | {
      requestId: string;
      type: "listProviders";
      workspacePath: string;
    }
  | {
      requestId: string;
      threadId: string;
      type: "listRunTimings";
      workspacePath: string;
    }
  | ({ requestId: string; type: "loginProvider" } & PiProviderLoginInput)
  | {
      providerId: string;
      requestId: string;
      type: "logoutProvider";
      workspacePath: string;
    }
  | {
      choice?: PiProjectTrustChoice;
      requestId: string;
      type: "resolveProjectTrust";
      workspacePath: string;
    }
  | {
      flowId: string;
      promptId: string;
      type: "respondProviderAuth";
      value: string;
    }
  | {
      flowId: string;
      type: "cancelProviderAuth";
    }
  | {
      requestId: string;
      settings: PiAgentSettings;
      type: "updateAgentSettings";
      workspacePath: string;
    }
  | {
      subscriptionId: string;
      type: "unsubscribe";
    }
  | {
      type: "dispose";
    };

export type PiWorkerResponse =
  | {
      requestId: string;
      result: unknown;
      type: "result";
    }
  | {
      error: string;
      requestId: string;
      type: "error";
    }
  | ({ type: "event" } & PiDesktopEvent)
  | {
      event: PiProviderAuthEvent;
      type: "providerAuthEvent";
    }
  | {
      replacement: Omit<PiSessionReplacement, "bootstrap">;
      type: "sessionReplaced";
    }
  | {
      type: "disposed";
    };

const invokeMethods = new Set<string>(PI_CLIENT_INVOKE_METHODS);
const thinkingLevels = new Set<string>([
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);
const deliveryModes = new Set<string>(["all", "one-at-a-time"]);
const projectTrustModes = new Set<string>(["ask", "always", "never"]);
const mermaidRenderingModes = new Set<string>(["off", "final", "streaming"]);
const transports = new Set<string>([
  "auto",
  "sse",
  "websocket",
  "websocket-cached",
]);
const packageScopes = new Set<string>(["project", "user"]);
const packageResourceTypes = new Set<string>([
  "all",
  "extension",
  "prompt",
  "skill",
  "theme",
]);
const resourceTypes = new Set<string>([
  "extension",
  "prompt",
  "skill",
  "theme",
]);
const packageSorts = new Set<string>([
  "downloads",
  "name",
  "relevance",
  "updated",
]);
const resourceConfigScopes = new Set<string>(["global", "project"]);
const resourceConfigStates = new Set<string>(["inherit", "load", "unload"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

export const parsePiSessionTarget = (value: unknown): PiSessionTarget => {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.threadId) ||
    !isNonEmptyString(value.workspacePath)
  ) {
    throw new Error("Invalid Pi session target.");
  }
  return value as PiSessionTarget;
};

export const parsePiWindowTitle = (value: unknown): string => {
  if (typeof value !== "string") {
    throw new Error("Invalid Pi window title.");
  }
  return value;
};

export const parsePiFileReferenceQuery = (value: unknown): string => {
  if (
    typeof value !== "string" ||
    value.length > 4096 ||
    value.includes("\0") ||
    value.includes("\n") ||
    value.includes("\r")
  ) {
    throw new Error("Invalid Pi file reference query.");
  }
  return value;
};

export const parsePiBashRequest = (value: unknown): PiBashRequest => {
  const target = parsePiSessionTarget(value);
  if (
    !isRecord(value) ||
    typeof value.command !== "string" ||
    value.command.trim().length === 0 ||
    value.command.length > 100_000 ||
    value.command.includes("\0") ||
    typeof value.excludeFromContext !== "boolean"
  ) {
    throw new Error("Invalid Pi shell request.");
  }
  return {
    ...target,
    command: value.command,
    excludeFromContext: value.excludeFromContext,
  };
};

export const parsePiSessionEntryId = (value: unknown): string => {
  if (!isNonEmptyString(value) || value.length > 200) {
    throw new Error("Invalid Pi session entry identifier.");
  }
  return value;
};

export const parsePiSessionInstructions = (
  value: unknown,
): string | undefined => {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || value.length > 10_000) {
    throw new Error("Invalid Pi session instructions.");
  }
  return value;
};

export const parsePiSessionNavigateRequest = (
  value: unknown,
): PiSessionNavigateRequest => {
  const target = parsePiSessionTarget(value);
  if (
    !isRecord(value) ||
    typeof value.summarize !== "boolean" ||
    !isNonEmptyString(value.targetId)
  ) {
    throw new Error("Invalid Pi session navigation request.");
  }
  return {
    ...target,
    summarize: value.summarize,
    targetId: parsePiSessionEntryId(value.targetId),
    ...(parsePiSessionInstructions(value.customInstructions)
      ? { customInstructions: value.customInstructions as string }
      : {}),
  };
};

export const parsePiSessionExportRequest = (
  value: unknown,
): PiSessionExportRequest => {
  const target = parsePiSessionTarget(value);
  if (
    !isRecord(value) ||
    (value.format !== "html" && value.format !== "jsonl")
  ) {
    throw new Error("Invalid Pi session export request.");
  }
  return { ...target, format: value.format };
};

export const parsePiPackageSearchRequest = (
  value: unknown,
): PiPackageSearchRequest => {
  if (
    !isRecord(value) ||
    typeof value.query !== "string" ||
    value.query.length > 200 ||
    !Number.isInteger(value.offset) ||
    Number(value.offset) < 0 ||
    !packageResourceTypes.has(String(value.resourceType)) ||
    !packageSorts.has(String(value.sort))
  ) {
    throw new Error("Invalid Pi package search request.");
  }
  return value as PiPackageSearchRequest;
};

export const parsePiPackageMutationRequest = (
  value: unknown,
): PiPackageMutationRequest => {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.workspacePath) ||
    !isNonEmptyString(value.source) ||
    value.source.length > 500 ||
    !packageScopes.has(String(value.scope))
  ) {
    throw new Error("Invalid Pi package request.");
  }
  return value as PiPackageMutationRequest;
};

export const parsePiPackageUpdateRequest = (
  value: unknown,
): PiPackageUpdateRequest => {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.workspacePath) ||
    !isNonEmptyString(value.source) ||
    value.source.length > 500
  ) {
    throw new Error("Invalid Pi package update request.");
  }
  return value as PiPackageUpdateRequest;
};

export const parsePiPackageSource = (value: unknown): string => {
  if (!isNonEmptyString(value) || value.length > 500) {
    throw new Error("Invalid Pi package source.");
  }
  return value.trim();
};

export const parsePiResourceMutationRequest = (
  value: unknown,
): PiResourceMutationRequest => {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.workspacePath) ||
    !isNonEmptyString(value.path) ||
    value.path.length > 4096 ||
    !resourceConfigScopes.has(String(value.configScope)) ||
    !resourceConfigStates.has(String(value.state)) ||
    !resourceTypes.has(String(value.resourceType)) ||
    (value.configScope === "global" && value.state === "inherit")
  ) {
    throw new Error("Invalid Pi resource configuration request.");
  }
  return value as PiResourceMutationRequest;
};

export const parsePiAgentSettings = (value: unknown): PiAgentSettings => {
  if (!isRecord(value)) throw new Error("Invalid Pi agent settings.");
  const booleanKeys = [
    "autoCompaction",
    "autoResizeImages",
    "blockImages",
    "enableInstallTelemetry",
    "enableSkillCommands",
    "hideThinkingBlock",
    "retryEnabled",
  ] as const;
  if (
    booleanKeys.some((key) => typeof value[key] !== "boolean") ||
    !projectTrustModes.has(String(value.defaultProjectTrust)) ||
    !deliveryModes.has(String(value.followUpMode)) ||
    !mermaidRenderingModes.has(String(value.mermaidRenderingMode)) ||
    !deliveryModes.has(String(value.steeringMode)) ||
    !transports.has(String(value.transport))
  ) {
    throw new Error("Invalid Pi agent settings.");
  }
  return value as PiAgentSettings;
};

const isOptionalWorkspaceInput = (value: unknown) =>
  value === undefined ||
  (isRecord(value) &&
    (value.workspacePath === undefined ||
      isNonEmptyString(value.workspacePath)));

const isSendInput = (value: unknown) =>
  isRecord(value) &&
  typeof value.content === "string" &&
  (value.streamingBehavior === undefined ||
    value.streamingBehavior === "followUp" ||
    value.streamingBehavior === "steer") &&
  (value.attachments === undefined ||
    (Array.isArray(value.attachments) &&
      value.attachments.every(
        (attachment) =>
          isRecord(attachment) &&
          attachment.type === "image" &&
          typeof attachment.data === "string" &&
          isNonEmptyString(attachment.mimeType),
      )));

const hasThreadId = (args: unknown[]) => isNonEmptyString(args[0]);

export const parsePiClientInvocation = (
  value: unknown,
): PiClientInvocation => {
  if (!isRecord(value) || !invokeMethods.has(String(value.method))) {
    throw new Error("Invalid Pi client method.");
  }
  if (!Array.isArray(value.args)) {
    throw new Error("Invalid Pi client arguments.");
  }

  const args = value.args;
  switch (value.method) {
    case "listThreads":
    case "getAvailableModels":
      if (args.length > 1 || !isOptionalWorkspaceInput(args[0])) {
        throw new Error("Invalid workspace options.");
      }
      break;
    case "createThread":
      if (
        args.length > 1 ||
        (args[0] !== undefined &&
          (!isRecord(args[0]) ||
            !isOptionalWorkspaceInput(args[0]) ||
            (args[0].title !== undefined &&
              typeof args[0].title !== "string") ||
            (args[0].initialMessage !== undefined &&
              !isSendInput(args[0].initialMessage))))
      ) {
        throw new Error("Invalid thread creation input.");
      }
      break;
    case "getThread":
    case "cancelRun":
    case "clearQueue":
    case "archiveThread":
    case "unarchiveThread":
    case "deleteThread":
      if (args.length !== 1 || !hasThreadId(args)) {
        throw new Error("Invalid thread identifier.");
      }
      break;
    case "sendMessage":
      if (args.length !== 2 || !hasThreadId(args) || !isSendInput(args[1])) {
        throw new Error("Invalid Pi message.");
      }
      break;
    case "setModel":
      if (
        args.length !== 2 ||
        !hasThreadId(args) ||
        !isRecord(args[1]) ||
        !isNonEmptyString(args[1].provider) ||
        !isNonEmptyString(args[1].modelId)
      ) {
        throw new Error("Invalid Pi model selection.");
      }
      break;
    case "setThinkingLevel":
      if (
        args.length !== 2 ||
        !hasThreadId(args) ||
        !thinkingLevels.has(String(args[1]))
      ) {
        throw new Error("Invalid Pi thinking level.");
      }
      break;
    case "renameThread":
      if (
        args.length !== 2 ||
        !hasThreadId(args) ||
        !isNonEmptyString(args[1])
      ) {
        throw new Error("Invalid Pi thread title.");
      }
      break;
    case "respondToHostUiRequest":
      if (
        args.length !== 2 ||
        !hasThreadId(args) ||
        !isRecord(args[1]) ||
        !isNonEmptyString(args[1].requestId)
      ) {
        throw new Error("Invalid Pi UI response.");
      }
      break;
  }

  return value as PiClientInvocation;
};

export const parsePiDesktopSubscription = (
  value: unknown,
): PiDesktopSubscription => {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.subscriptionId) ||
    !isNonEmptyString(value.threadId) ||
    (value.includeSnapshot !== undefined &&
      typeof value.includeSnapshot !== "boolean")
  ) {
    throw new Error("Invalid Pi subscription.");
  }
  return value as PiDesktopSubscription;
};
