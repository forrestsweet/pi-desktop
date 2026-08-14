import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  PI_DESKTOP_CHANNELS,
  parsePiAgentSettings,
  parsePiBashRequest,
  parsePiClientInvocation,
  parsePiDesktopSubscription,
  parsePiFileReferenceQuery,
  parsePiPackageMutationRequest,
  parsePiPackageSource,
  parsePiPackageSearchRequest,
  parsePiPackageUpdateRequest,
  parsePiSessionEntryId,
  parsePiSessionExportRequest,
  parsePiSessionInstructions,
  parsePiSessionNavigateRequest,
  parsePiSessionTarget,
  parsePiResourceMutationRequest,
  parsePiWindowTitle,
  type PiDesktopBootstrap,
  type PiProjectTrustChoice,
  type PiProviderLoginInput,
  type PiSessionTarget,
  type PiWorkerRequest,
  type PiWorkerResponse,
} from "@pi-desktop/contracts";
import {
  BrowserWindow,
  Menu,
  app,
  dialog,
  ipcMain,
  shell,
  utilityProcess,
  webContents,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type UtilityProcess,
} from "electron";

const workerEntrypoint = path.resolve(__dirname, "../worker/index.js");
const preloadEntrypoint = path.resolve(__dirname, "../preload/index.cjs");
const rendererEntrypoint = path.resolve(
  app.isPackaged ? process.resourcesPath : __dirname,
  app.isPackaged ? "renderer/index.html" : "../../../desktop-ui/dist/index.html",
);
const rendererUrl = process.env.PI_DESKTOP_RENDERER_URL;

app.setName("Pi Desktop");

type Preferences = {
  pinnedThreadIds: string[];
  recentWorkspacePaths: string[];
  workspacePath: string | null;
};

type PendingRequest = {
  reject: (reason?: unknown) => void;
  resolve: (value: unknown) => void;
};

const pendingRequests = new Map<string, PendingRequest>();
const subscriptionOwners = new Map<string, number>();
const authFlowOwners = new Map<string, number>();
let mainWindow: BrowserWindow | null = null;
let mainWindowWebContentsId: number | null = null;
let piWorker: UtilityProcess | null = null;

const preferencesPath = () =>
  path.join(app.getPath("userData"), "preferences.json");

const defaultWorkspacePath = () =>
  path.resolve(app.getPath("home"));

const createDefaultPreferences = (): Preferences => {
  return { pinnedThreadIds: [], recentWorkspacePaths: [], workspacePath: null };
};

const parsePreferences = (value: unknown): Preferences => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Pi Desktop preferences must be an object.");
  }
  const preferences = value as Record<string, unknown>;
  const pinnedThreadIds = preferences.pinnedThreadIds ?? [];
  if (
    (preferences.workspacePath !== null &&
      (typeof preferences.workspacePath !== "string" ||
        preferences.workspacePath.trim().length === 0)) ||
    !Array.isArray(preferences.recentWorkspacePaths) ||
    !preferences.recentWorkspacePaths.every(
      (workspacePath) =>
        typeof workspacePath === "string" && workspacePath.trim().length > 0,
    ) ||
    !Array.isArray(pinnedThreadIds) ||
    !pinnedThreadIds.every(
      (threadId) => typeof threadId === "string" && threadId.trim().length > 0,
    )
  ) {
    throw new Error("Pi Desktop preferences are invalid.");
  }

  const workspacePath = preferences.workspacePath === null
    ? null
    : path.resolve(preferences.workspacePath as string);
  const recentWorkspacePaths = [
    ...new Set(
      preferences.recentWorkspacePaths.map((recentPath) =>
        path.resolve(recentPath as string),
      ),
    ),
  ];
  if (workspacePath !== null && !recentWorkspacePaths.includes(workspacePath)) {
    throw new Error("The active Pi workspace is missing from recent projects.");
  }
  return {
    pinnedThreadIds: [...new Set(pinnedThreadIds)],
    recentWorkspacePaths,
    workspacePath,
  };
};

const toBootstrap = (preferences: Preferences): PiDesktopBootstrap => ({
  defaultWorkspacePath: defaultWorkspacePath(),
  effectiveWorkspacePath:
    preferences.workspacePath ?? defaultWorkspacePath(),
  pinnedThreadIds: preferences.pinnedThreadIds,
  recentWorkspacePaths: preferences.recentWorkspacePaths,
  workspacePath: preferences.workspacePath,
});

const readPreferences = async (): Promise<Preferences> => {
  try {
    return parsePreferences(JSON.parse(await readFile(preferencesPath(), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return createDefaultPreferences();
    }
    throw error;
  }
};

const writePreferences = async (preferences: Preferences) => {
  await mkdir(path.dirname(preferencesPath()), { recursive: true });
  await writeFile(
    preferencesPath(),
    `${JSON.stringify(preferences, null, 2)}\n`,
    "utf8",
  );
};

const activateWorkspace = async (
  workspacePath: string | null,
  preferences: Preferences,
): Promise<Preferences> => {
  const resolvedPath = workspacePath === null ? null : path.resolve(workspacePath);
  const nextPreferences = {
    pinnedThreadIds: preferences.pinnedThreadIds,
    recentWorkspacePaths: resolvedPath === null || preferences.recentWorkspacePaths.includes(resolvedPath)
      ? preferences.recentWorkspacePaths
      : [...preferences.recentWorkspacePaths, resolvedPath],
    workspacePath: resolvedPath,
  };
  await writePreferences(nextPreferences);
  return nextPreferences;
};

const requireActiveWorkspace = (
  workspacePath: unknown,
  preferences: Preferences,
) => {
  if (typeof workspacePath !== "string" || workspacePath.trim().length === 0) {
    throw new Error("Invalid Pi workspace path.");
  }
  const resolvedPath = path.resolve(workspacePath);
  if (resolvedPath !== (preferences.workspacePath ?? defaultWorkspacePath())) {
    throw new Error("Pi request does not match the active workspace.");
  }
  return resolvedPath;
};

const requireActiveSessionTarget = async (
  value: unknown,
): Promise<PiSessionTarget> => {
  const target = parsePiSessionTarget(value);
  return {
    threadId: target.threadId,
    workspacePath: requireActiveWorkspace(
      target.workspacePath,
      await readPreferences(),
    ),
  };
};

const requireMainWindowSender = (
  event: IpcMainEvent | IpcMainInvokeEvent,
) => {
  if (
    mainWindowWebContentsId === null ||
    event.sender.id !== mainWindowWebContentsId
  ) {
    throw new Error("Pi Desktop rejected an unknown renderer.");
  }
};

const requireWorker = () => {
  if (!piWorker) {
    throw new Error("Pi runtime is not running.");
  }
  return piWorker;
};

const postToWorker = (request: PiWorkerRequest) => {
  requireWorker().postMessage(request);
};

const invokeWorker = (invocation: unknown) => {
  const requestId = crypto.randomUUID();
  const result = new Promise<unknown>((resolve, reject) => {
    pendingRequests.set(requestId, { reject, resolve });
  });
  postToWorker({
    invocation: parsePiClientInvocation(invocation),
    requestId,
    type: "invoke",
  });
  return result;
};

const listWorkerCommands = (workspacePath: string, threadId?: string) => {
  const requestId = crypto.randomUUID();
  const result = new Promise<unknown>((resolve, reject) => {
    pendingRequests.set(requestId, { reject, resolve });
  });
  postToWorker({ requestId, threadId, type: "listCommands", workspacePath });
  return result;
};

const requestWorker = (
  request: (requestId: string) => PiWorkerRequest,
) => {
  const requestId = crypto.randomUUID();
  const result = new Promise<unknown>((resolve, reject) => {
    pendingRequests.set(requestId, { reject, resolve });
  });
  postToWorker(request(requestId));
  return result;
};

const unsubscribeOwnedBy = (webContentsId: number) => {
  for (const [subscriptionId, ownerId] of subscriptionOwners) {
    if (ownerId !== webContentsId) continue;
    subscriptionOwners.delete(subscriptionId);
    postToWorker({ subscriptionId, type: "unsubscribe" });
  }
  for (const [flowId, ownerId] of authFlowOwners) {
    if (ownerId !== webContentsId) continue;
    authFlowOwners.delete(flowId);
    postToWorker({ flowId, type: "cancelProviderAuth" });
  }
};

const handleWorkerMessage = (message: PiWorkerResponse) => {
  if (message.type === "event") {
    const ownerId = subscriptionOwners.get(message.subscriptionId);
    if (ownerId === undefined) return;
    webContents.fromId(ownerId)?.send(PI_DESKTOP_CHANNELS.event, message);
    return;
  }
  if (message.type === "providerAuthEvent") {
    const ownerId = authFlowOwners.get(message.event.flowId);
    if (ownerId === undefined) return;
    webContents.fromId(ownerId)?.send(
      PI_DESKTOP_CHANNELS.providerAuthEvent,
      message.event,
    );
    return;
  }
  if (message.type === "sessionReplaced") {
    void readPreferences()
      .then((preferences) =>
        activateWorkspace(message.replacement.workspacePath, preferences),
      )
      .then((preferences) => {
        mainWindow?.webContents.send(PI_DESKTOP_CHANNELS.sessionReplaced, {
          ...message.replacement,
          bootstrap: toBootstrap(preferences),
        });
      });
    return;
  }
  if (message.type === "disposed") return;

  const pending = pendingRequests.get(message.requestId);
  if (!pending) return;
  pendingRequests.delete(message.requestId);
  if (message.type === "result") {
    pending.resolve(message.result);
  } else {
    pending.reject(new Error(message.error));
  }
};

const startWorker = () => {
  const worker = utilityProcess.fork(workerEntrypoint, [], {
    serviceName: "Pi Runtime",
  });
  worker.on("message", (message) => {
    handleWorkerMessage(message as PiWorkerResponse);
  });
  worker.on("exit", (code) => {
    const error = new Error(`Pi runtime exited with code ${code}.`);
    for (const pending of pendingRequests.values()) pending.reject(error);
    pendingRequests.clear();
    subscriptionOwners.clear();
    authFlowOwners.clear();
    if (piWorker === worker) piWorker = null;
  });
  piWorker = worker;
};

const registerIpc = () => {
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.activateWorkspace,
    async (event, workspacePath: unknown): Promise<PiDesktopBootstrap> => {
      requireMainWindowSender(event);
      if (
        workspacePath !== null &&
        (typeof workspacePath !== "string" || workspacePath.trim().length === 0)
      ) {
        throw new Error("Invalid Pi workspace path.");
      }
      const preferences = await readPreferences();
      const resolvedPath = workspacePath === null
        ? null
        : path.resolve(workspacePath as string);
      if (resolvedPath !== null && !preferences.recentWorkspacePaths.includes(resolvedPath)) {
        throw new Error("Pi Desktop can only activate a recent project.");
      }
      return toBootstrap(await activateWorkspace(resolvedPath, preferences));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.bootstrap,
    async (event): Promise<PiDesktopBootstrap> => {
      requireMainWindowSender(event);
      return toBootstrap(await readPreferences());
    },
  );
  ipcMain.handle(PI_DESKTOP_CHANNELS.chooseWorkspace, async (event) => {
    requireMainWindowSender(event);
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const workspacePath = path.resolve(result.filePaths[0]);
    return toBootstrap(await activateWorkspace(workspacePath, await readPreferences()));
  });
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.resolveProjectTrust,
    async (event, workspacePath: unknown, choice: unknown) => {
      requireMainWindowSender(event);
      const resolvedPath = requireActiveWorkspace(
        workspacePath,
        await readPreferences(),
      );
      const choices = new Set<PiProjectTrustChoice>([
        "trust",
        "trust-parent",
        "trust-session",
        "do-not-trust",
        "do-not-trust-session",
      ]);
      if (choice !== undefined && !choices.has(choice as PiProjectTrustChoice)) {
        throw new Error("Invalid Pi project trust choice.");
      }
      return requestWorker((requestId) => ({
        choice: choice as PiProjectTrustChoice | undefined,
        requestId,
        type: "resolveProjectTrust",
        workspacePath: resolvedPath,
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.listAgentSettings,
    async (event, workspacePath: unknown) => {
      requireMainWindowSender(event);
      const preferences = await readPreferences();
      const resolvedPath = requireActiveWorkspace(workspacePath, preferences);
      return requestWorker((requestId) => ({
        requestId,
        type: "listAgentSettings",
        workspacePath: resolvedPath,
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.listCommands,
    async (event, workspacePath: unknown, threadId: unknown) => {
      requireMainWindowSender(event);
      const preferences = await readPreferences();
      const resolvedPath = requireActiveWorkspace(workspacePath, preferences);
      if (
        threadId !== undefined &&
        (typeof threadId !== "string" || threadId.trim().length === 0)
      ) {
        throw new Error("Invalid Pi thread identifier.");
      }
      return listWorkerCommands(resolvedPath, threadId as string | undefined);
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.listFileReferences,
    async (event, workspacePath: unknown, query: unknown) => {
      requireMainWindowSender(event);
      const resolvedPath = requireActiveWorkspace(
        workspacePath,
        await readPreferences(),
      );
      return requestWorker((requestId) => ({
        query: parsePiFileReferenceQuery(query),
        requestId,
        type: "listFileReferences",
        workspacePath: resolvedPath,
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.executeBash,
    async (event, value: unknown) => {
      requireMainWindowSender(event);
      const request = parsePiBashRequest(value);
      const target = await requireActiveSessionTarget(request);
      return requestWorker((requestId) => ({
        ...request,
        ...target,
        requestId,
        type: "executeBash",
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.abortBash,
    async (event, value: unknown) => {
      requireMainWindowSender(event);
      const target = await requireActiveSessionTarget(value);
      return requestWorker((requestId) => ({
        ...target,
        requestId,
        type: "abortBash",
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.getSessionTree,
    async (event, value: unknown) => {
      requireMainWindowSender(event);
      const target = await requireActiveSessionTarget(value);
      return requestWorker((requestId) => ({
        ...target,
        requestId,
        type: "getSessionTree",
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.navigateSessionTree,
    async (event, value: unknown) => {
      requireMainWindowSender(event);
      const request = parsePiSessionNavigateRequest(value);
      const target = await requireActiveSessionTarget(request);
      return requestWorker((requestId) => ({
        ...request,
        ...target,
        requestId,
        type: "navigateSessionTree",
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.forkSession,
    async (event, value: unknown, entryId: unknown) => {
      requireMainWindowSender(event);
      const target = await requireActiveSessionTarget(value);
      return requestWorker((requestId) => ({
        ...target,
        entryId: parsePiSessionEntryId(entryId),
        requestId,
        type: "forkSession",
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.cloneSession,
    async (event, value: unknown) => {
      requireMainWindowSender(event);
      const target = await requireActiveSessionTarget(value);
      return requestWorker((requestId) => ({
        ...target,
        requestId,
        type: "cloneSession",
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.compactSession,
    async (event, value: unknown, customInstructions: unknown) => {
      requireMainWindowSender(event);
      const target = await requireActiveSessionTarget(value);
      const instructions = parsePiSessionInstructions(customInstructions);
      return requestWorker((requestId) => ({
        ...target,
        ...(instructions ? { customInstructions: instructions } : {}),
        requestId,
        type: "compactSession",
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.exportSession,
    async (event, value: unknown) => {
      requireMainWindowSender(event);
      const request = parsePiSessionExportRequest(value);
      const target = await requireActiveSessionTarget(request);
      const extension = request.format === "html" ? "html" : "jsonl";
      const selection = await dialog.showSaveDialog(mainWindow!, {
        defaultPath: path.join(
          app.getPath("documents"),
          `pi-session-${target.threadId.slice(0, 8)}.${extension}`,
        ),
        filters: [{ extensions: [extension], name: extension.toUpperCase() }],
      });
      if (selection.canceled || !selection.filePath) return { cancelled: true };
      const exportedPath = await requestWorker((requestId) => ({
        ...target,
        format: request.format,
        outputPath: path.resolve(selection.filePath),
        requestId,
        type: "exportSession",
      }));
      return { cancelled: false, path: exportedPath };
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.importSession,
    async (event, value: unknown) => {
      requireMainWindowSender(event);
      const target = await requireActiveSessionTarget(value);
      const selection = await dialog.showOpenDialog(mainWindow!, {
        filters: [{ extensions: ["jsonl"], name: "JSONL" }],
        properties: ["openFile"],
      });
      if (selection.canceled || !selection.filePaths[0]) {
        return { cancelled: true };
      }
      const inputPath = path.resolve(selection.filePaths[0]);
      return requestWorker((requestId) => ({
        ...target,
        cwdOverride: target.workspacePath,
        inputPath,
        requestId,
        type: "importSession",
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.listPackages,
    async (event, workspacePath: unknown) => {
      requireMainWindowSender(event);
      const preferences = await readPreferences();
      const resolvedPath = requireActiveWorkspace(workspacePath, preferences);
      return requestWorker((requestId) => ({
        requestId,
        type: "listPackages",
        workspacePath: resolvedPath,
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.listResources,
    async (event, workspacePath: unknown) => {
      requireMainWindowSender(event);
      const preferences = await readPreferences();
      const resolvedPath = requireActiveWorkspace(workspacePath, preferences);
      return requestWorker((requestId) => ({
        requestId,
        type: "listResources",
        workspacePath: resolvedPath,
      }));
    },
  );
  ipcMain.handle(PI_DESKTOP_CHANNELS.reloadResources, (event) => {
    requireMainWindowSender(event);
    return requestWorker((requestId) => ({
      requestId,
      type: "reloadResources",
    }));
  });
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.getPackageDetail,
    (event, value: unknown) => {
      requireMainWindowSender(event);
      return requestWorker((requestId) => ({
        requestId,
        source: parsePiPackageSource(value),
        type: "getPackageDetail",
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.searchPackages,
    (event, value: unknown) => {
      requireMainWindowSender(event);
      const request = parsePiPackageSearchRequest(value);
      return requestWorker((requestId) => ({
        request,
        requestId,
        type: "searchPackages",
      }));
    },
  );
  for (const [channel, type] of [
    [PI_DESKTOP_CHANNELS.installPackage, "installPackage"],
    [PI_DESKTOP_CHANNELS.removePackage, "removePackage"],
  ] as const) {
    ipcMain.handle(channel, async (event, value: unknown) => {
      requireMainWindowSender(event);
      const request = parsePiPackageMutationRequest(value);
      const preferences = await readPreferences();
      const workspacePath = requireActiveWorkspace(
        request.workspacePath,
        preferences,
      );
      return requestWorker((requestId) => ({
        ...request,
        requestId,
        type,
        workspacePath,
      }));
    });
  }
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.updatePackage,
    async (event, value: unknown) => {
      requireMainWindowSender(event);
      const request = parsePiPackageUpdateRequest(value);
      const preferences = await readPreferences();
      const workspacePath = requireActiveWorkspace(
        request.workspacePath,
        preferences,
      );
      return requestWorker((requestId) => ({
        ...request,
        requestId,
        type: "updatePackage",
        workspacePath,
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.updateResource,
    async (event, value: unknown) => {
      requireMainWindowSender(event);
      const request = parsePiResourceMutationRequest(value);
      const preferences = await readPreferences();
      const workspacePath = requireActiveWorkspace(
        request.workspacePath,
        preferences,
      );
      return requestWorker((requestId) => ({
        ...request,
        requestId,
        type: "updateResource",
        workspacePath,
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.listProviders,
    async (event, workspacePath: unknown) => {
      requireMainWindowSender(event);
      const preferences = await readPreferences();
      const resolvedPath = requireActiveWorkspace(workspacePath, preferences);
      return requestWorker((requestId) => ({
        requestId,
        type: "listProviders",
        workspacePath: resolvedPath,
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.listRunTimings,
    async (event, workspacePath: unknown, threadId: unknown) => {
      requireMainWindowSender(event);
      if (typeof threadId !== "string" || threadId.trim().length === 0) {
        throw new Error("Invalid Pi thread identifier.");
      }
      const preferences = await readPreferences();
      const resolvedPath = requireActiveWorkspace(workspacePath, preferences);
      return requestWorker((requestId) => ({
        requestId,
        threadId,
        type: "listRunTimings",
        workspacePath: resolvedPath,
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.loginProvider,
    async (event, input: unknown) => {
      requireMainWindowSender(event);
      if (
        typeof input !== "object" || input === null || Array.isArray(input) ||
        typeof (input as PiProviderLoginInput).flowId !== "string" ||
        typeof (input as PiProviderLoginInput).providerId !== "string" ||
        typeof (input as PiProviderLoginInput).workspacePath !== "string" ||
        !["api_key", "oauth"].includes((input as PiProviderLoginInput).authType)
      ) {
        throw new Error("Invalid Pi provider login request.");
      }
      const login = input as PiProviderLoginInput;
      const preferences = await readPreferences();
      const workspacePath = requireActiveWorkspace(login.workspacePath, preferences);
      if (authFlowOwners.has(login.flowId)) {
        throw new Error("Invalid Pi provider login flow.");
      }
      authFlowOwners.set(login.flowId, event.sender.id);
      try {
        await requestWorker((requestId) => ({
          ...login,
          requestId,
          type: "loginProvider",
          workspacePath,
        }));
      } finally {
        authFlowOwners.delete(login.flowId);
      }
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.logoutProvider,
    async (event, workspacePath: unknown, providerId: unknown) => {
      requireMainWindowSender(event);
      if (
        typeof workspacePath !== "string" || workspacePath.trim().length === 0 ||
        typeof providerId !== "string" || providerId.trim().length === 0
      ) {
        throw new Error("Invalid Pi provider logout request.");
      }
      const preferences = await readPreferences();
      const resolvedPath = requireActiveWorkspace(workspacePath, preferences);
      return requestWorker((requestId) => ({
        providerId,
        requestId,
        type: "logoutProvider",
        workspacePath: resolvedPath,
      }));
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.setThreadPinned,
    async (
      event,
      threadId: unknown,
      pinned: unknown,
    ): Promise<PiDesktopBootstrap> => {
      requireMainWindowSender(event);
      if (
        typeof threadId !== "string" || threadId.trim().length === 0 ||
        typeof pinned !== "boolean"
      ) {
        throw new Error("Invalid pinned Pi thread preference.");
      }
      const preferences = await readPreferences();
      const pinnedThreadIds = pinned
        ? preferences.pinnedThreadIds.includes(threadId)
          ? preferences.pinnedThreadIds
          : [...preferences.pinnedThreadIds, threadId]
        : preferences.pinnedThreadIds.filter((id) => id !== threadId);
      const nextPreferences = { ...preferences, pinnedThreadIds };
      await writePreferences(nextPreferences);
      return toBootstrap(nextPreferences);
    },
  );
  ipcMain.handle(
    PI_DESKTOP_CHANNELS.updateAgentSettings,
    async (event, workspacePath: unknown, settings: unknown) => {
      requireMainWindowSender(event);
      const preferences = await readPreferences();
      const resolvedPath = requireActiveWorkspace(workspacePath, preferences);
      return requestWorker((requestId) => ({
        requestId,
        settings: parsePiAgentSettings(settings),
        type: "updateAgentSettings",
        workspacePath: resolvedPath,
      }));
    },
  );
  ipcMain.handle(PI_DESKTOP_CHANNELS.invoke, (event, invocation: unknown) => {
    requireMainWindowSender(event);
    return invokeWorker(invocation);
  });
  ipcMain.on(PI_DESKTOP_CHANNELS.subscribe, (event, value: unknown) => {
    requireMainWindowSender(event);
    const subscription = parsePiDesktopSubscription(value);
    if (subscriptionOwners.has(subscription.subscriptionId)) {
      throw new Error("Duplicate Pi subscription identifier.");
    }
    subscriptionOwners.set(subscription.subscriptionId, event.sender.id);
    postToWorker({ ...subscription, type: "subscribe" });
  });
  ipcMain.on(PI_DESKTOP_CHANNELS.setWindowTitle, (event, title: unknown) => {
    requireMainWindowSender(event);
    mainWindow?.setTitle(parsePiWindowTitle(title));
  });
  ipcMain.on(
    PI_DESKTOP_CHANNELS.respondProviderAuth,
    (event, flowId: unknown, promptId: unknown, value: unknown) => {
      requireMainWindowSender(event);
      if (
        typeof flowId !== "string" ||
        typeof promptId !== "string" ||
        typeof value !== "string" ||
        authFlowOwners.get(flowId) !== event.sender.id
      ) {
        throw new Error("Invalid Pi provider authentication response.");
      }
      postToWorker({ flowId, promptId, type: "respondProviderAuth", value });
    },
  );
  ipcMain.on(
    PI_DESKTOP_CHANNELS.cancelProviderAuth,
    (event, flowId: unknown) => {
      requireMainWindowSender(event);
      if (typeof flowId !== "string" || authFlowOwners.get(flowId) !== event.sender.id) {
        throw new Error("Invalid Pi provider authentication flow.");
      }
      authFlowOwners.delete(flowId);
      postToWorker({ flowId, type: "cancelProviderAuth" });
    },
  );
  ipcMain.on(
    PI_DESKTOP_CHANNELS.unsubscribe,
    (event, subscriptionId: unknown) => {
      requireMainWindowSender(event);
      if (
        typeof subscriptionId !== "string" ||
        subscriptionOwners.get(subscriptionId) !== event.sender.id
      ) {
        throw new Error("Invalid Pi subscription identifier.");
      }
      subscriptionOwners.delete(subscriptionId);
      postToWorker({ subscriptionId, type: "unsubscribe" });
    },
  );
};

const createMainWindow = async () => {
  const window = new BrowserWindow({
    backgroundColor: "#0a0a0a",
    height: 820,
    minHeight: 640,
    minWidth: 960,
    show: false,
    title: "Pi Desktop",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: preloadEntrypoint,
      sandbox: true,
    },
    width: 1280,
  });
  const webContentsId = window.webContents.id;
  mainWindow = window;
  mainWindowWebContentsId = webContentsId;
  window.once("ready-to-show", () => window.show());
  window.on("closed", () => {
    unsubscribeOwnedBy(webContentsId);
    if (mainWindow === window) {
      mainWindow = null;
      mainWindowWebContentsId = null;
    }
  });
  window.webContents.on("did-start-navigation", () => {
    unsubscribeOwnedBy(webContentsId);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });

  if (rendererUrl) {
    await window.loadURL(rendererUrl);
  } else {
    await window.loadFile(rendererEntrypoint);
  }
};

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  startWorker();
  registerIpc();
  await createMainWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  if (piWorker) postToWorker({ type: "dispose" });
});
