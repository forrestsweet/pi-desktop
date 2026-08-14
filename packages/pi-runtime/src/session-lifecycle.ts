import { getPiThreadSupervisor } from "@assistant-ui/react-pi/node";
import {
  AgentSession,
  AgentSessionRuntime,
  SettingsManager,
  createAgentSessionFromServices,
  createAgentSessionServices,
  getAgentDir,
  type AgentSessionEvent,
  type AgentSessionServices,
  type CreateAgentSessionRuntimeFactory,
  type ExtensionCommandContextActions,
} from "@earendil-works/pi-coding-agent";
import { getPiProjectTrusted } from "./project-trust.js";
import {
  createPiExtensionUiContext,
  enqueuePiExtensionUiEvent,
  getPiExtensionUiState,
  takePendingPiExtensionUiEvents,
} from "./extension-ui.js";

export type PiSessionReplacement = {
  previousThreadId: string;
  threadId: string;
  workspacePath: string;
};

type SupervisorRecord = {
  hostUiRequests: unknown[];
  lastError?: string;
  listeners: Set<(event: unknown) => void>;
  seq: number;
  session: AgentSession;
  threadId: string;
  turnIndex: number;
  uiBridge: {
    dismissAll(): void;
    pending(): unknown[];
    ui: Parameters<AgentSession["bindExtensions"]>[0]["uiContext"];
  };
  unsubscribe(): void;
  workspacePath: string;
};

export type PiLiveSessionRecord = Pick<
  SupervisorRecord,
  "session" | "threadId" | "workspacePath"
>;

type SupervisorInternals = {
  catalogInfoByThreadId: Map<string, unknown>;
  invalidateCatalog(workspacePath?: string): void;
  onSessionEvent(record: SupervisorRecord, event: AgentSessionEvent): void;
  records: Map<string, SupervisorRecord>;
  recordsBySessionFile: Map<string, SupervisorRecord>;
  snapshotOf(record: SupervisorRecord): unknown;
  emit(record: SupervisorRecord, body: unknown): void;
};

const runtimeBySession = new WeakMap<AgentSession, AgentSessionRuntime>();
const replacementListeners = new Set<(event: PiSessionReplacement) => void>();
const originalBindExtensions = AgentSession.prototype.bindExtensions;
let policyInstalled = false;

const supervisorInternals = () =>
  getPiThreadSupervisor() as unknown as SupervisorInternals;

const findRecordOrUndefined = (session: AgentSession) => {
  const supervisor = supervisorInternals();
  for (const record of new Set(supervisor.records.values())) {
    if (record.session === session) return record;
  }
  return undefined;
};

const findRecord = (session: AgentSession) => {
  const record = findRecordOrUndefined(session);
  if (record) return record;
  throw new Error("The active Pi session is not owned by the desktop runtime.");
};

const createRuntimeFactory = (): CreateAgentSessionRuntimeFactory =>
  async ({ cwd, agentDir, sessionManager, sessionStartEvent }) => {
    const services = await createAgentSessionServices({
      agentDir,
      cwd,
      settingsManager: SettingsManager.create(cwd, agentDir, {
        projectTrusted: getPiProjectTrusted(cwd),
      }),
    });
    const created = await createAgentSessionFromServices({
      services,
      sessionManager,
      sessionStartEvent,
    });
    return { ...created, services, diagnostics: services.diagnostics };
  };

const rebindRecord = async (
  runtime: AgentSessionRuntime,
  previousSession: AgentSession,
  nextSession: AgentSession,
) => {
  const supervisor = supervisorInternals();
  const record = findRecord(previousSession);
  const previousThreadId = record.threadId;
  const previousSessionFile = previousSession.sessionFile;

  record.unsubscribe();
  record.uiBridge.dismissAll();
  record.session = nextSession;
  record.threadId = nextSession.sessionId;
  record.workspacePath = runtime.cwd;
  record.turnIndex = -1;
  record.lastError = undefined;
  await nextSession.bindExtensions({
    mode: "rpc",
    uiContext: record.uiBridge.ui,
    onError: (error) => {
      record.lastError = error.error;
      supervisor.emit(record, { type: "error", error: error.error });
    },
  });
  record.unsubscribe = nextSession.subscribe((event) =>
    supervisor.onSessionEvent(record, event),
  );

  supervisor.records.delete(previousThreadId);
  supervisor.records.set(record.threadId, record);
  if (previousSessionFile) supervisor.recordsBySessionFile.delete(previousSessionFile);
  if (nextSession.sessionFile) {
    supervisor.recordsBySessionFile.set(nextSession.sessionFile, record);
  }
  supervisor.invalidateCatalog(previousSession.sessionManager.getCwd());
  supervisor.invalidateCatalog(runtime.cwd);
  runtimeBySession.delete(previousSession);
  runtimeBySession.set(nextSession, runtime);

  const replacement = {
    previousThreadId,
    threadId: record.threadId,
    workspacePath: runtime.cwd,
  };
  for (const listener of replacementListeners) listener(replacement);
};

const ensureRuntime = (session: AgentSession) => {
  const existing = runtimeBySession.get(session);
  if (existing) return existing;
  const services: AgentSessionServices = {
    agentDir: getAgentDir(),
    cwd: session.sessionManager.getCwd(),
    diagnostics: [],
    modelRuntime: session.modelRuntime,
    resourceLoader: session.resourceLoader,
    settingsManager: session.settingsManager,
  };
  const runtime = new AgentSessionRuntime(
    session,
    services,
    createRuntimeFactory(),
  );
  let currentSession = session;
  runtime.setRebindSession(async (nextSession) => {
    await rebindRecord(runtime, currentSession, nextSession);
    currentSession = nextSession;
  });
  runtimeBySession.set(session, runtime);
  return runtime;
};

export const getPiSessionRuntime = (session: AgentSession) =>
  ensureRuntime(session);

export const openPiLiveSession = async (
  workspacePath: string,
  threadId: string,
): Promise<PiLiveSessionRecord> => {
  const supervisor = supervisorInternals();
  let record = supervisor.records.get(threadId);
  if (!record) {
    await new Promise<void>((resolve, reject) => {
      let unsubscribe = () => {};
      unsubscribe = getPiThreadSupervisor().subscribe(
        threadId,
        (event) => {
          unsubscribe();
          if (event.type === "error") reject(new Error(event.error));
          else resolve();
        },
        { includeSnapshot: true },
      );
    });
    record = supervisor.records.get(threadId);
  }
  if (!record) throw new Error(`Unknown Pi thread: ${threadId}`);
  if (record.workspacePath !== workspacePath) {
    throw new Error("Pi session request does not match the active workspace.");
  }
  return record;
};

const emitSnapshot = (session: AgentSession) => {
  const supervisor = supervisorInternals();
  const record = findRecord(session);
  supervisor.emit(record, {
    type: "snapshot",
    snapshot: supervisor.snapshotOf(record),
  });
};

export const emitPiSessionSnapshot = emitSnapshot;

const commandActions = (session: AgentSession): ExtensionCommandContextActions => ({
  waitForIdle: () => session.waitForIdle(),
  newSession: (options) => ensureRuntime(session).newSession(options),
  fork: async (entryId, options) => {
    const result = await ensureRuntime(session).fork(entryId, options);
    return { cancelled: result.cancelled };
  },
  navigateTree: async (targetId, options) => {
    const result = await session.navigateTree(targetId, options);
    if (!result.cancelled) emitSnapshot(session);
    return { cancelled: result.cancelled };
  },
  switchSession: (sessionPath, options) =>
    ensureRuntime(session).switchSession(sessionPath, options),
  reload: async () => {
    await session.reload();
    emitSnapshot(session);
  },
});

export const installPiSessionLifecyclePolicy = () => {
  if (policyInstalled) return;
  policyInstalled = true;
  AgentSession.prototype.bindExtensions = function (bindings) {
    const session = this;
    return originalBindExtensions.call(this, {
      ...bindings,
      mode: bindings.mode ?? "rpc",
      ...(bindings.uiContext
        ? {
            uiContext: createPiExtensionUiContext(
              session,
              bindings.uiContext,
              (event) => {
                const record = findRecordOrUndefined(session);
                if (record) {
                  supervisorInternals().emit(record, event);
                } else if (event.type !== "pi_extension_ui_state") {
                  enqueuePiExtensionUiEvent(session, event);
                }
              },
            ),
          }
        : {}),
      commandContextActions:
        bindings.commandContextActions ?? commandActions(this),
    });
  };

  const supervisor = supervisorInternals();
  const snapshotOf = supervisor.snapshotOf.bind(supervisor);
  supervisor.snapshotOf = (record) => {
    const extensionUiEvents = takePendingPiExtensionUiEvents(record.session);
    return {
      ...(snapshotOf(record) as object),
      ...(extensionUiEvents.length > 0 ? { extensionUiEvents } : {}),
      extensionUiState: getPiExtensionUiState(record.session),
    };
  };
};

export const onPiSessionReplacement = (
  listener: (event: PiSessionReplacement) => void,
) => {
  replacementListeners.add(listener);
  return () => replacementListeners.delete(listener);
};
