import type {
  PiClientInvocation,
  PiWorkerRequest,
  PiWorkerResponse,
} from "@pi-desktop/contracts";
import {
  abortPiBash,
  createPiNodeClient,
  clonePiSession,
  compactPiSession,
  exportPiSession,
  executePiBash,
  forkPiSession,
  getPiSessionTree,
  getPiAgentSettings,
  getPiPackageDetail,
  getPiThreadSupervisor,
  installPiPackage,
  installPiProjectTrustPolicy,
  installPiSessionLifecyclePolicy,
  importPiSession,
  listAvailablePiModels,
  listPiPackages,
  listPiProviders,
  listPiRunTimings,
  listPiFileReferences,
  listPiSlashCommands,
  listPiResources,
  loginPiProvider,
  navigatePiSessionTree,
  onPiSessionReplacement,
  logoutPiProvider,
  removePiPackage,
  reloadLivePiSessions,
  resolvePiProjectTrust,
  searchPiPackages,
  updatePiPackage,
  updatePiResource,
  updatePiAgentSettings,
} from "@pi-desktop/pi-runtime";
import type { AuthPrompt } from "@earendil-works/pi-ai";

type ParentPort = {
  on(event: "message", listener: (event: { data: unknown }) => void): void;
  postMessage(message: PiWorkerResponse): void;
};

const parentPort = (process as typeof process & { parentPort?: ParentPort })
  .parentPort;
if (!parentPort) {
  throw new Error("Pi runtime must run in an Electron utility process.");
}

installPiProjectTrustPolicy();
installPiSessionLifecyclePolicy();
const client = createPiNodeClient();
onPiSessionReplacement((replacement) => {
  parentPort.postMessage({ replacement, type: "sessionReplaced" });
});
const subscriptions = new Map<string, () => void>();
const authFlows = new Map<string, AbortController>();
const authPrompts = new Map<string, {
  reject: (reason: Error) => void;
  resolve: (value: string) => void;
}>();

const authPromptKey = (flowId: string, promptId: string) =>
  `${flowId}\u0000${promptId}`;

const waitForAuthPrompt = (
  flowId: string,
  promptId: string,
  prompt: AuthPrompt,
) => new Promise<string>((resolve, reject) => {
  const key = authPromptKey(flowId, promptId);
  const abort = () => {
    authPrompts.delete(key);
    reject(new Error("Login cancelled"));
  };
  if (prompt.signal?.aborted) {
    abort();
    return;
  }
  prompt.signal?.addEventListener("abort", abort, { once: true });
  authPrompts.set(key, {
    reject: (reason) => {
      prompt.signal?.removeEventListener("abort", abort);
      reject(reason);
    },
    resolve: (value) => {
      authPrompts.delete(key);
      prompt.signal?.removeEventListener("abort", abort);
      resolve(value);
    },
  });
});

const cancelAuthFlow = (flowId: string) => {
  authFlows.get(flowId)?.abort();
  authFlows.delete(flowId);
  for (const [key, prompt] of authPrompts) {
    if (!key.startsWith(`${flowId}\u0000`)) continue;
    authPrompts.delete(key);
    prompt.reject(new Error("Login cancelled"));
  }
};

const invoke = (invocation: PiClientInvocation) => {
  switch (invocation.method) {
    case "listThreads":
      return client.listThreads(...invocation.args);
    case "createThread":
      return client.createThread(...invocation.args);
    case "getThread":
      return client.getThread(...invocation.args);
    case "sendMessage":
      return client.sendMessage(...invocation.args);
    case "cancelRun":
      return client.cancelRun(...invocation.args);
    case "clearQueue":
      return client.clearQueue(...invocation.args);
    case "getAvailableModels":
      return listAvailablePiModels(
        invocation.args[0]?.workspacePath ?? process.cwd(),
      );
    case "setModel":
      return client.setModel(...invocation.args);
    case "setThinkingLevel":
      return client.setThinkingLevel(...invocation.args);
    case "renameThread":
      return client.renameThread(...invocation.args);
    case "archiveThread":
      return client.archiveThread(...invocation.args);
    case "unarchiveThread":
      return client.unarchiveThread(...invocation.args);
    case "deleteThread":
      return client.deleteThread(...invocation.args);
    case "respondToHostUiRequest":
      return client.respondToHostUiRequest(...invocation.args);
  }
};

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const dispose = async () => {
  for (const flowId of authFlows.keys()) cancelAuthFlow(flowId);
  for (const unsubscribe of subscriptions.values()) unsubscribe();
  subscriptions.clear();
  await getPiThreadSupervisor().dispose();
  parentPort.postMessage({ type: "disposed" });
};

const handleRequest = async (request: PiWorkerRequest) => {
  switch (request.type) {
    case "invoke":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await invoke(request.invocation),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "listAgentSettings":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: getPiAgentSettings(request.workspacePath),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "resolveProjectTrust":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await resolvePiProjectTrust(
            request.workspacePath,
            request.choice,
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "listCommands":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await listPiSlashCommands(
            request.workspacePath,
            request.threadId,
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "listFileReferences":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await listPiFileReferences(
            request.workspacePath,
            request.query,
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "executeBash":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await executePiBash(
            request.workspacePath,
            request.threadId,
            request.command,
            request.excludeFromContext,
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "abortBash":
      try {
        await abortPiBash(request.workspacePath, request.threadId);
        parentPort.postMessage({
          requestId: request.requestId,
          result: undefined,
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "getSessionTree":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await getPiSessionTree(request.workspacePath, request.threadId),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "navigateSessionTree":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await navigatePiSessionTree(
            request.workspacePath,
            request.threadId,
            request.targetId,
            {
              summarize: request.summarize,
              ...(request.customInstructions
                ? { customInstructions: request.customInstructions }
                : {}),
            },
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "forkSession":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await forkPiSession(
            request.workspacePath,
            request.threadId,
            request.entryId,
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "cloneSession":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await clonePiSession(request.workspacePath, request.threadId),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "compactSession":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await compactPiSession(
            request.workspacePath,
            request.threadId,
            request.customInstructions,
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "exportSession":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await exportPiSession(
            request.workspacePath,
            request.threadId,
            request.format,
            request.outputPath,
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "importSession":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await importPiSession(
            request.workspacePath,
            request.threadId,
            request.inputPath,
            request.cwdOverride,
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "listPackages":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await listPiPackages(request.workspacePath),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "listResources":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await listPiResources(request.workspacePath),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "searchPackages":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await searchPiPackages(request.request),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "getPackageDetail":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await getPiPackageDetail(request.source),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "installPackage":
    case "removePackage":
      try {
        const operation = request.type === "installPackage"
          ? installPiPackage
          : removePiPackage;
        const result = await operation(request);
        await reloadLivePiSessions();
        parentPort.postMessage({
          requestId: request.requestId,
          result,
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "updatePackage":
      try {
        const result = await updatePiPackage(request);
        await reloadLivePiSessions();
        parentPort.postMessage({
          requestId: request.requestId,
          result,
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "updateResource":
      try {
        const result = await updatePiResource(request);
        await reloadLivePiSessions();
        parentPort.postMessage({
          requestId: request.requestId,
          result,
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "reloadResources":
      try {
        await reloadLivePiSessions();
        parentPort.postMessage({
          requestId: request.requestId,
          result: undefined,
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "listProviders":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await listPiProviders(request.workspacePath),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "listRunTimings":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await listPiRunTimings(
            request.workspacePath,
            request.threadId,
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "loginProvider": {
      if (authFlows.has(request.flowId)) {
        parentPort.postMessage({
          error: "Duplicate Pi provider login flow.",
          requestId: request.requestId,
          type: "error",
        });
        return;
      }
      const controller = new AbortController();
      authFlows.set(request.flowId, controller);
      try {
        await loginPiProvider({
          ...request,
          onEvent: (event) => parentPort.postMessage({
            event,
            type: "providerAuthEvent",
          }),
          prompt: (promptId, prompt) =>
            waitForAuthPrompt(request.flowId, promptId, prompt),
          signal: controller.signal,
        });
        parentPort.postMessage({
          requestId: request.requestId,
          result: undefined,
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      } finally {
        cancelAuthFlow(request.flowId);
      }
      return;
    }
    case "logoutProvider":
      try {
        await logoutPiProvider(request.workspacePath, request.providerId);
        parentPort.postMessage({
          requestId: request.requestId,
          result: undefined,
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "respondProviderAuth": {
      const prompt = authPrompts.get(authPromptKey(request.flowId, request.promptId));
      if (!prompt) return;
      prompt.resolve(request.value);
      return;
    }
    case "updateAgentSettings":
      try {
        parentPort.postMessage({
          requestId: request.requestId,
          result: await updatePiAgentSettings(
            request.workspacePath,
            request.settings,
          ),
          type: "result",
        });
      } catch (error) {
        parentPort.postMessage({
          error: errorText(error),
          requestId: request.requestId,
          type: "error",
        });
      }
      return;
    case "cancelProviderAuth":
      cancelAuthFlow(request.flowId);
      return;
    case "subscribe": {
      if (subscriptions.has(request.subscriptionId)) {
        throw new Error("Duplicate Pi worker subscription.");
      }
      const unsubscribe = client.subscribe(
        request.threadId,
        (event) => {
          parentPort.postMessage({
            event,
            subscriptionId: request.subscriptionId,
            type: "event",
          });
        },
        { includeSnapshot: request.includeSnapshot },
      );
      subscriptions.set(request.subscriptionId, unsubscribe);
      return;
    }
    case "unsubscribe":
      subscriptions.get(request.subscriptionId)?.();
      subscriptions.delete(request.subscriptionId);
      return;
    case "dispose":
      await dispose();
  }
};

parentPort.on("message", (event) => {
  void handleRequest(event.data as PiWorkerRequest);
});
