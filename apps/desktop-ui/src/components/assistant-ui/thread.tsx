import {
  ComposerAddAttachment,
  ComposerAttachments,
  UserMessageAttachments,
} from "@/components/assistant-ui/attachment";
import { ContextDisplay } from "@/components/assistant-ui/context-display";
import { ComposerTriggerPopover } from "@/components/assistant-ui/composer-trigger-popover";
import { createDirectiveText } from "@/components/assistant-ui/directive-text-factory";
import { Badge } from "@/components/assistant-ui/badge";
import { Image } from "@/components/assistant-ui/image";
import { MarkdownText } from "@/components/assistant-ui/markdown-text";
import {
  ModelSelector,
  type ModelOption,
} from "@/components/assistant-ui/model-selector";
import { PiData } from "@/components/assistant-ui/pi-data";
import { PiSessionActions } from "@/components/pi-session-actions";
import {
  PiExtensionStatuses,
  PiExtensionWidgets,
} from "@/components/pi-host-ui";
import {
  Reasoning,
  ReasoningContent,
  ReasoningRoot,
  ReasoningText,
  ReasoningTrigger,
} from "@/components/assistant-ui/reasoning";
import { ToolFallback } from "@/components/assistant-ui/tool-fallback";
import { TooltipIconButton } from "@/components/assistant-ui/tooltip-icon-button";
import { GenerationLoader } from "@/components/elements/loading-state";
import { Button } from "@/components/ui/button";
import type {
  ClearedPiQueue,
  PendingPiModel,
  PiDesktopClient,
} from "@/bridge/pi-client";
import {
  formatPiSkillName,
  piDirectiveFormatter,
  projectPiThreadTitleFromParts,
} from "@/lib/pi-directive";
import { parsePiBashInput } from "@/lib/pi-bash-input";
import { getReadyPiSessionId } from "@/lib/pi-session-readiness";
import { getWorkspaceName } from "@/lib/workspace";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  ActionBarPrimitive,
  AuiIf,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
  QueueItemPrimitive,
  ThreadListItemPrimitive,
  ThreadPrimitive,
  unstable_useLiveCompletionAdapter,
  unstable_useSlashCommandAdapter,
  useAui,
  useAuiState,
  useMessageTiming,
  type TextMessagePartComponent,
} from "@assistant-ui/react";
import {
  LexicalComposerInput,
  type DirectiveChipProps,
} from "@assistant-ui/react-lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  COMMAND_PRIORITY_NORMAL,
  KEY_ENTER_COMMAND,
} from "lexical";
import type {
  PiClient,
  PiModelInfo as AssistantUiPiModelInfo,
  PiThinkingLevel as AssistantUiPiThinkingLevel,
} from "@assistant-ui/react-pi";
import {
  usePiRuntimeExtras,
  usePiSession,
  usePiThreadState,
} from "@assistant-ui/react-pi";
import type {
  PiDesktopBootstrap,
  PiFileReference,
  PiRunTiming,
  PiSlashCommand,
} from "@pi-desktop/contracts";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BoxIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  FileIcon,
  FileTextIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderXIcon,
  PlusIcon,
  PuzzleIcon,
  SlashIcon,
  SquareIcon,
  TerminalIcon,
  Trash2Icon,
} from "lucide-react";
import {
  createContext,
  type ComponentType,
  useCallback,
  useEffect,
  useContext,
  useMemo,
  useRef,
  useState,
  type FC,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";

type PiThinkingLevel = AssistantUiPiThinkingLevel | "max";
type PiModelInfo = Omit<AssistantUiPiModelInfo, "availableThinkingLevels"> & {
  availableThinkingLevels?: readonly PiThinkingLevel[];
};

const modelsAreEqual = (
  left: Pick<PiModelInfo, "provider" | "modelId"> | undefined,
  right: Pick<PiModelInfo, "provider" | "modelId"> | undefined,
) => left?.provider === right?.provider && left?.modelId === right?.modelId;

const modelSelectionId = (
  model: Pick<PiModelInfo, "provider" | "modelId">,
) => `${model.provider}/${model.modelId}`;

type PiThreadClient = PiClient & {
  consumeClearedQueue(threadId: string): ClearedPiQueue | undefined;
};

export type ThreadProps = {
  bootstrap: PiDesktopBootstrap;
  client: PiThreadClient;
  listCommands?: (
    workspacePath: string,
    sessionId: string | undefined,
  ) => Promise<readonly PiSlashCommand[]>;
  listFileReferences?: (
    workspacePath: string,
    query: string,
  ) => Promise<readonly PiFileReference[]>;
  onChooseWorkspace: () => void;
  onPendingModelChange: (model: PendingPiModel) => void;
  onSelectWorkspace: (workspacePath: string | null) => void;
  pendingModel: PendingPiModel | null;
  platform?: "browser" | "desktop";
  SessionActions?: ComponentType<{ title: string; workspacePath: string }>;
  switchingWorkspacePath: string | null | undefined;
  workspaceDisplayName?: string | null;
  workspacePresentation?: "folder" | "project";
  WorkspacePicker?: ComponentType;
};

type PiRunTimingsState = {
  state: "error" | "loading" | "ready";
  timings: ReadonlyMap<number, number>;
};

const PiRunTimingsContext = createContext<PiRunTimingsState>({
  state: "loading",
  timings: new Map(),
});

type PiBashPresentation = {
  abort(): void;
  clearError(): void;
  error: string | null;
  execute(text: string): boolean;
  running: boolean;
};

const PiBashContext = createContext<PiBashPresentation>({
  abort: () => undefined,
  clearError: () => undefined,
  error: null,
  execute: () => false,
  running: false,
});

const PiBashProvider: FC<{
  children: ReactNode;
  client: PiDesktopClient;
  workspacePath: string;
}> = ({ children, client, workspacePath }) => {
  const { t } = useTranslation();
  const aui = useAui();
  const session = usePiSession();
  const loadState = usePiThreadState((state) => state.loadState);
  const isNewThread = useAuiState(
    (state) => state.threadListItem.status === "new",
  );
  const sessionId = getReadyPiSessionId(session?.id, loadState, isNewThread);
  const { refresh } = usePiRuntimeExtras();
  const activeThreadRef = useRef<string | null | undefined>(undefined);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const execute = useCallback((text: string) => {
    const input = parsePiBashInput(text);
    if (!input) return false;
    if (activeThreadRef.current !== undefined) {
      setError(t("shell.alreadyRunning"));
      return true;
    }

    activeThreadRef.current = null;
    setRunning(true);
    setError(null);
    void (async () => {
      try {
        let threadId = sessionId;
        if (!threadId) {
          const snapshot = await client.createThread({ workspacePath });
          threadId = snapshot.metadata.id;
        }
        activeThreadRef.current = threadId;
        aui.thread.composer().setText("");
        await window.piDesktop.executeBash({
          ...input,
          threadId,
          workspacePath,
        });
        if (sessionId) await refresh();
        else await aui.threads.switchToThread(threadId);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      } finally {
        activeThreadRef.current = undefined;
        setRunning(false);
      }
    })();
    return true;
  }, [aui, client, refresh, sessionId, t, workspacePath]);

  const abort = useCallback(() => {
    const threadId = activeThreadRef.current;
    if (!threadId) return;
    void window.piDesktop.abortBash({ threadId, workspacePath }).catch(
      (reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
    );
  }, [workspacePath]);

  const clearError = useCallback(() => setError(null), []);

  const value = useMemo(
    () => ({ abort, clearError, error, execute, running }),
    [abort, clearError, error, execute, running],
  );
  return <PiBashContext.Provider value={value}>{children}</PiBashContext.Provider>;
};

const PiRunTimingsProvider: FC<{
  children: ReactNode;
  workspacePath: string;
}> = ({ children, workspacePath }) => {
  const session = usePiSession();
  const loadState = usePiThreadState((state) => state.loadState);
  const threadStatus = useAuiState((state) => state.threadListItem.status);
  const threadId = getReadyPiSessionId(
    session?.id,
    loadState,
    threadStatus === "new",
  );
  const running = useAuiState((state) => state.thread.isRunning);
  const [value, setValue] = useState<PiRunTimingsState>({
    state: "loading",
    timings: new Map(),
  });

  useEffect(() => {
    if (!threadId) {
      setValue({ state: "ready", timings: new Map() });
      return undefined;
    }
    if (running) {
      setValue({ state: "loading", timings: new Map() });
      return undefined;
    }

    let active = true;
    setValue({ state: "loading", timings: new Map() });
    window.piDesktop.listRunTimings(workspacePath, threadId).then(
      (timings: readonly PiRunTiming[]) => {
        if (!active) return;
        setValue({
          state: "ready",
          timings: new Map(
            timings.map((timing) => [
              timing.userMessageTimestamp,
              timing.totalDurationMs,
            ]),
          ),
        });
      },
      () => {
        if (active) setValue({ state: "error", timings: new Map() });
      },
    );
    return () => {
      active = false;
    };
  }, [running, threadId, workspacePath]);

  return (
    <PiRunTimingsContext.Provider value={value}>
      {children}
    </PiRunTimingsContext.Provider>
  );
};

export const Thread: FC<ThreadProps> = (props) => {
  const browser = props.platform === "browser";
  const viewport = (
    <>
      <ThreadHeader
        SessionActions={props.SessionActions}
        workspacePath={props.bootstrap.effectiveWorkspacePath}
      />
      <ThreadPrimitive.Viewport className="aui-thread-viewport relative flex min-h-0 flex-1 flex-col overflow-x-auto overflow-y-auto scroll-smooth">
        <ThreadPrimitive.Empty>
          <EmptyThread {...props} />
        </ThreadPrimitive.Empty>
        <AuiIf condition={(state) => !state.thread.isEmpty}>
          <ActiveThread {...props} />
        </AuiIf>
      </ThreadPrimitive.Viewport>
    </>
  );
  return (
    <ThreadPrimitive.Root
      className="aui-root aui-thread-root bg-background @container relative flex h-full min-h-0 flex-col"
      style={{
        ["--composer-bg" as string]:
          "color-mix(in oklab, var(--color-muted) 30%, var(--color-background))",
        ["--composer-padding" as string]: "6px",
        ["--composer-radius" as string]: "1rem",
        ["--thread-max-width" as string]: "44rem",
      }}
    >
      {browser ? (
        <PiRunTimingsContext.Provider value={{ state: "ready", timings: new Map() }}>
          {viewport}
        </PiRunTimingsContext.Provider>
      ) : (
        <PiBashProvider
          client={props.client as PiDesktopClient}
          workspacePath={props.bootstrap.effectiveWorkspacePath}
        >
          <PiRunTimingsProvider workspacePath={props.bootstrap.effectiveWorkspacePath}>
            {viewport}
          </PiRunTimingsProvider>
        </PiBashProvider>
      )}
    </ThreadPrimitive.Root>
  );
};

const ThreadHeader: FC<{
  SessionActions?: ComponentType<{ title: string; workspacePath: string }>;
  workspacePath: string;
}> = ({ SessionActions = PiSessionActions, workspacePath }) => {
  const { t } = useTranslation();
  const isNewThread = useAuiState(
    (state) => state.threadListItem.status === "new",
  );
  const title = useAuiState((state) => state.threadListItem.title) ?? "";
  const firstUserTitle = useAuiState((state) => {
    const message = state.thread.messages.find(({ role }) => role === "user");
    return projectPiThreadTitleFromParts(message?.content);
  });
  const displayTitle = title || firstUserTitle || t("threadList.newTitle");

  if (isNewThread) {
    return (
      <header
        aria-hidden="true"
        className="pi-window-drag absolute inset-x-0 top-0 z-10 h-11"
      />
    );
  }

  return (
    <header className="pi-window-drag bg-background flex h-11 shrink-0 items-center border-b px-4">
      <div className="flex min-w-0 max-w-[min(70%,36rem)] items-center gap-2">
        <FolderIcon className="text-muted-foreground size-4 shrink-0" />
        <span className="min-w-0 truncate text-sm font-medium">
          <ThreadListItemPrimitive.Title fallback={displayTitle} />
        </span>
        <SessionActions title={displayTitle} workspacePath={workspacePath} />
      </div>
    </header>
  );
};

const EmptyThread: FC<ThreadProps> = (props) => {
  const { t } = useTranslation();
  return (
    <div className="mx-auto flex min-h-full w-full max-w-(--thread-max-width) flex-1 flex-col justify-center px-4 py-4">
      <div className="mb-6 flex flex-col items-center px-4 text-center">
        <h1 className="fade-in slide-in-from-bottom-1 animate-in text-2xl font-semibold duration-200">
          {props.bootstrap.workspacePath
            ? t("chat.welcomeProject", { project: getWorkspaceName(props.bootstrap.workspacePath) })
            : t("chat.welcome")}
        </h1>
      </div>
      <ThreadPrimitive.ViewportFooter className="flex flex-col gap-4 overflow-visible">
        <PiQueue client={props.client} />
        <Composer {...props} showWorkspacePicker={props.platform !== "browser"} />
      </ThreadPrimitive.ViewportFooter>
    </div>
  );
};

const ActiveThread: FC<ThreadProps> = (props) => {
  const { t } = useTranslation();
  return <div className="mx-auto flex min-h-full w-full max-w-(--thread-max-width) flex-1 flex-col px-4 pt-4">
    <div className="mb-3 flex flex-col gap-y-1 empty:hidden">
      <ThreadPrimitive.Messages>
        {({ message }) =>
          message.role === "user" ? <UserMessage /> : <AssistantMessage />
        }
      </ThreadPrimitive.Messages>
    </div>
    <WorkingIndicator />
    <div className="min-h-8 grow" />
    <ThreadPrimitive.ViewportFooter className="bg-background sticky bottom-0 mt-auto flex flex-col gap-4 overflow-visible pb-4 md:pb-6">
      <ThreadPrimitive.ScrollToBottom
        render={
          <TooltipIconButton
            className="absolute -top-12 z-10 self-center rounded-full p-4 disabled:invisible"
            tooltip={t("chat.scrollToBottom")}
            variant="outline"
          />
        }
      >
        <ArrowDownIcon />
      </ThreadPrimitive.ScrollToBottom>
      <PiQueue client={props.client} />
      <Composer {...props} showWorkspacePicker={false} />
    </ThreadPrimitive.ViewportFooter>
  </div>;
};

const WorkingIndicator: FC = () => {
  const { t } = useTranslation();
  const visible = useAuiState((state) => state.thread.isRunning);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!visible) return undefined;
    const timer = window.setInterval(() => {
      setTick((value) => value + 1);
    }, 120);
    return () => window.clearInterval(timer);
  }, [visible]);

  if (!visible) return null;
  return (
    <GenerationLoader
      className="px-2 py-1.5"
      label={t("chat.working")}
      role="status"
      tick={tick}
    />
  );
};

const AssistantText: TextMessagePartComponent = () => <MarkdownText />;

function useProcessElapsed(running: boolean) {
  const { timings } = useContext(PiRunTimingsContext);
  const assistantUiTiming = useMessageTiming();
  const messageId = useAuiState((state) => state.message.id);
  const messageStartedAt = useAuiState((state) =>
    state.message.createdAt.getTime(),
  );
  const runStartedAt = useAuiState((state) => {
    const messageIndex = state.thread.messages.findIndex(
      (message) => message.id === state.message.id,
    );
    for (let index = messageIndex - 1; index >= 0; index -= 1) {
      const message = state.thread.messages[index];
      if (message?.role === "user") return message.createdAt.getTime();
    }
    return 0;
  });
  const fallbackStartedAt = useRef(Date.now());
  const startedAt =
    runStartedAt > 0
      ? runStartedAt
      : messageStartedAt > 0
        ? messageStartedAt
        : fallbackStartedAt.current;
  const persistedElapsed =
    runStartedAt > 0 ? timings.get(runStartedAt) : undefined;
  const completedElapsed =
    persistedElapsed ?? assistantUiTiming?.totalStreamTime;
  const observedRunning = useRef(running);
  const [elapsedMs, setElapsedMs] = useState<number | undefined>(() =>
    running ? Math.max(0, Date.now() - startedAt) : completedElapsed,
  );

  useEffect(() => {
    if (!running && completedElapsed !== undefined) {
      observedRunning.current = false;
      setElapsedMs(completedElapsed);
      return undefined;
    }

    if (!running) {
      if (observedRunning.current) {
        setElapsedMs(Math.max(0, Date.now() - startedAt));
      }
      return undefined;
    }

    observedRunning.current = true;
    const update = () => {
      setElapsedMs(Math.max(0, Date.now() - startedAt));
    };
    update();
    const timer = window.setInterval(update, 1_000);
    return () => window.clearInterval(timer);
  }, [completedElapsed, messageId, running, startedAt]);

  return elapsedMs;
}

const useFormattedDuration = (elapsedMs: number | undefined) => {
  const { t } = useTranslation();
  return useMemo(() => {
    if (elapsedMs === undefined) return undefined;
    const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1_000));
    const hours = Math.floor(totalSeconds / 3_600);
    const minutes = Math.floor((totalSeconds % 3_600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
      return t("duration.hoursMinutesSeconds", { hours, minutes, seconds });
    }
    if (minutes > 0) {
      return t("duration.minutesSeconds", { minutes, seconds });
    }
    return t("duration.seconds", { seconds });
  }, [elapsedMs, t]);
};

type AssistantProcessPresentation = {
  restingLabel: string;
  running: boolean;
  streamingLabel: string;
};

const AssistantProcessContext = createContext<AssistantProcessPresentation | null>(null);

const AssistantProcessGroup: FC<{ children: ReactNode }> = ({ children }) => {
  const presentation = useContext(AssistantProcessContext)!;

  return (
    <ReasoningRoot className="mb-2" streaming={presentation.running} variant="ghost">
      <ReasoningTrigger
        active={presentation.running}
        restingLabel={presentation.restingLabel}
        streamingLabel={presentation.streamingLabel}
      />
      <ReasoningContent aria-busy={presentation.running}>
        <ReasoningText>{children}</ReasoningText>
      </ReasoningContent>
    </ReasoningRoot>
  );
};

type AssistantPartGroup = {
  groupKey: string | undefined;
  indices: number[];
};

const groupAssistantProcessParts = (
  parts: readonly { type?: string }[],
): AssistantPartGroup[] => {
  // Pi can interleave visible text between reasoning/tool turns. The official
  // non-adjacent grouping primitive keeps those turns in one process panel.
  const groups: AssistantPartGroup[] = [];
  let processGroup: AssistantPartGroup | undefined;

  parts.forEach((part, index) => {
    if (part.type === "reasoning" || part.type === "tool-call") {
      if (!processGroup) {
        processGroup = { groupKey: "assistant-process", indices: [] };
        groups.push(processGroup);
      }
      processGroup.indices.push(index);
      return;
    }
    groups.push({ groupKey: undefined, indices: [index] });
  });

  return groups;
};

const AssistantPartGroup: FC<{
  children?: ReactNode;
  groupKey: string | undefined;
  indices: number[];
}> = ({ children, groupKey }) =>
  groupKey === "assistant-process" ? (
    <AssistantProcessGroup>{children}</AssistantProcessGroup>
  ) : (
    children
  );

const assistantPartComponents = {
  Text: AssistantText,
  Reasoning,
  Image,
  data: { Fallback: PiData },
  tools: { Fallback: ToolFallback },
  Group: AssistantPartGroup,
};

const PiDirectiveText = createDirectiveText(piDirectiveFormatter, {
  iconMap: { file: FileIcon, skill: BoxIcon },
});

const PiComposerDirectiveChip: FC<DirectiveChipProps> = ({
  directiveId,
  directiveType,
  label,
}) => (
  <Badge
    data-directive-id={directiveId}
    data-directive-type={directiveType}
    className="mx-0.5 h-5 px-0.5 py-0 align-baseline text-sm font-medium text-blue-600 hover:bg-transparent dark:text-blue-300"
    size="sm"
    variant="ghost"
  >
    {directiveType === "skill" ? <BoxIcon aria-hidden="true" /> : null}
    {directiveType === "file" ? <FileIcon aria-hidden="true" /> : null}
    {label}
  </Badge>
);

const UserMessage: FC = () => (
  <MessagePrimitive.Root className="group/user-message fade-in slide-in-from-bottom-1 animate-in flex justify-end px-2 duration-150">
    <div className="flex max-w-[85%] min-w-0 flex-col items-end gap-1.5">
      <UserMessageAttachments />
      <div className="bg-muted text-foreground rounded-2xl px-3 py-2 text-sm leading-5 wrap-break-word empty:hidden">
        <MessagePrimitive.Parts>
          {({ part }) => {
            if (part.type === "text") return <PiDirectiveText {...part} />;
            if (part.type === "image") return <Image {...part} />;
            return null;
          }}
        </MessagePrimitive.Parts>
      </div>
    </div>
  </MessagePrimitive.Root>
);

const AssistantMessage: FC = () => {
  const { t } = useTranslation();
  const timingState = useContext(PiRunTimingsContext).state;
  const running = useAuiState(
    (state) =>
      state.message.status?.type === "running" ||
      state.message.status?.type === "requires-action",
  );
  const elapsedMs = useProcessElapsed(running);
  const duration = useFormattedDuration(elapsedMs);
  const processPresentation = useMemo<AssistantProcessPresentation>(
    () => ({
      running,
      streamingLabel: duration
        ? t("chat.elapsedFor", { duration })
        : t("chat.thinking"),
      restingLabel: duration
        ? t("chat.took", { duration })
        : timingState === "loading"
          ? t("chat.elapsedLoading")
          : t("chat.elapsedUnavailable"),
    }),
    [duration, running, t, timingState],
  );

  return (
    <MessagePrimitive.Root className="group fade-in slide-in-from-bottom-1 animate-in text-sm duration-150">
      <div className="flex flex-col gap-1 px-2 leading-6 wrap-break-word">
        <AssistantProcessContext.Provider value={processPresentation}>
          <MessagePrimitive.Unstable_PartsGrouped
            components={assistantPartComponents}
            groupingFunction={groupAssistantProcessParts}
          />
        </AssistantProcessContext.Provider>
        <MessagePrimitive.Error>
          <ErrorPrimitive.Root className="border-destructive bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
            <ErrorPrimitive.Message />
          </ErrorPrimitive.Root>
        </MessagePrimitive.Error>
        <ActionBarPrimitive.Root
          autohide="always"
          autohideFloat="always"
          className="text-muted-foreground flex h-7 items-center data-[floating]:opacity-0 data-[floating]:transition-opacity data-[floating]:group-hover:opacity-100 data-[floating]:focus-within:opacity-100"
          hideWhenRunning
        >
          <ActionBarPrimitive.Copy render={<TooltipIconButton tooltip={t("chat.copy")} />}>
            <AuiIf condition={(state) => state.message.isCopied}><CheckIcon /></AuiIf>
            <AuiIf condition={(state) => !state.message.isCopied}><CopyIcon /></AuiIf>
          </ActionBarPrimitive.Copy>
        </ActionBarPrimitive.Root>
      </div>
    </MessagePrimitive.Root>
  );
};

const restoreClearedQueue = (
  aui: ReturnType<typeof useAui>,
  queue: ClearedPiQueue,
) => {
  const queuedText = [...queue.steering, ...queue.followUp].join("\n\n");
  const currentText = aui.thread.composer().getState().text;
  aui.thread.composer().setText(
    [queuedText, currentText].filter((text) => text.trim()).join("\n\n"),
  );
};

const PiQueue: FC<{ client: PiThreadClient }> = ({ client }) => {
  const { t } = useTranslation();
  const aui = useAui();
  const session = usePiSession();
  const { clearQueue, queue } = usePiRuntimeExtras();
  if (queue.followUp.length + queue.steering.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 px-1">
      <div className="border-border/60 bg-background/85 rounded-2xl border px-3 py-2 shadow-xs">
        <ComposerPrimitive.Queue>
          {() => <QueueItemPrimitive.Text className="text-muted-foreground block truncate text-sm" />}
        </ComposerPrimitive.Queue>
        <Button
          className="mt-1"
          onClick={() => {
            void clearQueue().then(({ steering, followUp }) => {
              if (session) client.consumeClearedQueue(session.id);
              restoreClearedQueue(aui, { steering, followUp });
            });
          }}
          size="xs"
          type="button"
          variant="ghost"
        >
          <Trash2Icon />
          {t("chat.clearQueue")}
        </Button>
      </div>
    </div>
  );
};

const CancelledQueueRestore: FC<{ client: PiThreadClient }> = ({ client }) => {
  const aui = useAui();
  const session = usePiSession();
  const isRunning = useAuiState((state) => state.thread.isRunning);
  const wasRunning = useRef(isRunning);

  useEffect(() => {
    if (wasRunning.current && !isRunning && session) {
      const queue = client.consumeClearedQueue(session.id);
      if (queue) restoreClearedQueue(aui, queue);
    }
    wasRunning.current = isRunning;
  }, [aui, client, isRunning, session]);

  return null;
};

const PiComposerKeyboardPlugin: FC = () => {
  const [editor] = useLexicalComposerContext();
  const aui = useAui();
  const bash = useContext(PiBashContext);

  useEffect(() => editor.registerCommand(
    KEY_ENTER_COMMAND,
    (event) => {
      if (
        !event ||
        event.isComposing ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return false;
      }
      event.preventDefault();
      const composer = aui.thread.composer();
      if (bash.execute(composer.getState().text)) return true;
      if (aui.thread.getState().isRunning) {
        composer.send({ steer: !event.altKey });
      } else {
        composer.send();
      }
      return true;
    },
    COMMAND_PRIORITY_NORMAL,
  ), [aui, bash, editor]);

  return null;
};

const Composer: FC<ThreadProps & {
  showWorkspacePicker: boolean;
}> = ({
  bootstrap,
  client,
  listCommands: listCommandsOverride,
  listFileReferences,
  onChooseWorkspace,
  onPendingModelChange,
  onSelectWorkspace,
  pendingModel,
  platform,
  showWorkspacePicker,
  switchingWorkspacePath,
  workspaceDisplayName,
  workspacePresentation,
  WorkspacePicker,
}) => {
  const { t } = useTranslation();
  const aui = useAui();
  const bash = useContext(PiBashContext);
  const workspacePath = bootstrap.effectiveWorkspacePath;
  const session = usePiSession();
  const loadState = usePiThreadState((state) => state.loadState);
  const isNewThread = useAuiState(
    (state) => state.threadListItem.status === "new",
  );
  const sessionId = getReadyPiSessionId(
    session?.id,
    loadState,
    isNewThread,
  );
  const { readiness } = usePiRuntimeExtras();
  const [commands, setCommands] = useState<readonly PiSlashCommand[]>([]);
  const [commandsLoading, setCommandsLoading] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [modelOpen, setModelOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setCommandsLoading(true);
    setCommandError(null);
    const listCommands = listCommandsOverride ?? window.piDesktop.listCommands;
    listCommands(workspacePath, sessionId).then(
      (value) => {
        if (active) {
          setCommands(value);
          setCommandsLoading(false);
        }
      },
      (reason: unknown) => {
        if (active) {
          setCommandError(reason instanceof Error ? reason.message : String(reason));
          setCommandsLoading(false);
        }
      },
    );
    return () => { active = false; };
  }, [listCommandsOverride, sessionId, workspacePath]);

  const slash = unstable_useSlashCommandAdapter({
    commands: commands.map((command) => ({
      description: command.description,
      execute: () => undefined,
      icon: command.source,
      id: command.name,
      label:
        command.source === "skill"
          ? formatPiSkillName(command.name.slice("skill:".length))
          : `/${command.name}${command.argumentHint ? ` ${command.argumentHint}` : ""}`,
    })),
  });

  const files = unstable_useLiveCompletionAdapter({
    fetcher: useCallback(
      (query: string) =>
        (listFileReferences ?? window.piDesktop.listFileReferences)(workspacePath, query).then(
          (references: readonly PiFileReference[]) =>
            references.map((reference) => ({
              description: reference.description,
              id: reference.id,
              label: reference.label,
              metadata: {
                icon: reference.isDirectory ? "folder" : "file",
              },
              type: "file",
            })),
        ),
      [listFileReferences, workspacePath],
    ),
  });

  const disabled = readiness !== undefined && readiness.state !== "ready";
  return (
    <ComposerPrimitive.Unstable_TriggerPopoverRoot>
      <ComposerPrimitive.Root
        className="relative flex w-full shrink-0 flex-col"
        onSubmit={(event) => {
          if (bash.execute(aui.thread.composer().getState().text)) {
            event.preventDefault();
          }
        }}
      >
        {platform !== "browser" ? <PiExtensionWidgets placement="aboveEditor" /> : null}
        {platform !== "browser" ? <PiExtensionStatuses /> : null}
        <ComposerPrimitive.AttachmentDropzone
          render={<div className="border-border/60 data-[dragging=true]:border-ring focus-within:border-border dark:border-muted-foreground/15 dark:focus-within:border-muted-foreground/30 flex w-full flex-col gap-1 rounded-(--composer-radius) border bg-(--composer-bg) p-(--composer-padding) shadow-[0_4px_16px_-8px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow] data-[dragging=true]:border-dashed dark:shadow-none" />}
        >
          <ComposerAttachments />
          <LexicalComposerInput
            aria-label={t("chat.inputLabel")}
            autoFocus
            aria-disabled={disabled || bash.running}
            className="caret-primary relative max-h-32 min-h-10 w-full bg-transparent px-3 py-1.5 text-base leading-7 outline-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50 [&_.aui-lexical-input]:min-h-7 [&_.aui-lexical-input]:whitespace-pre-wrap [&_.aui-lexical-input]:wrap-break-word [&_.aui-lexical-input]:outline-none [&_.aui-lexical-placeholder]:pointer-events-none [&_.aui-lexical-placeholder]:absolute [&_.aui-lexical-placeholder]:start-3 [&_.aui-lexical-placeholder]:top-1.5 [&_.aui-lexical-placeholder]:text-muted-foreground/80"
            directiveChip={PiComposerDirectiveChip}
            formatter={piDirectiveFormatter}
            inert={disabled || bash.running}
            placeholder={t("chat.inputPlaceholder")}
            submitMode="none"
          >
            <PiComposerKeyboardPlugin />
          </LexicalComposerInput>
          <CancelledQueueRestore client={client} />
          <ComposerActions
            bootstrap={bootstrap}
            client={client}
            modelOpen={modelOpen}
            onChooseWorkspace={onChooseWorkspace}
            onCommandError={setCommandError}
            onModelOpenChange={setModelOpen}
            onPendingModelChange={onPendingModelChange}
            onSend={() => bash.execute(aui.thread.composer().getState().text)}
            onSelectWorkspace={onSelectWorkspace}
            pendingModel={pendingModel}
            showAttachmentButton={platform !== "browser"}
            showWorkspacePicker={showWorkspacePicker}
            switchingWorkspacePath={switchingWorkspacePath}
            workspaceDisplayName={workspaceDisplayName}
            workspacePresentation={workspacePresentation}
            WorkspacePicker={WorkspacePicker}
            workspacePath={workspacePath}
          />
        </ComposerPrimitive.AttachmentDropzone>
        {platform !== "browser" ? <PiExtensionWidgets placement="belowEditor" /> : null}

        <ComposerTriggerPopover
          action={{
            ...slash.action,
            formatter: piDirectiveFormatter,
          }}
          adapter={slash.adapter}
          aria-label={t("commands.picker")}
          backLabel={t("common.back")}
          char="/"
          className="inset-x-0 max-h-[min(22rem,50vh)] w-auto overflow-y-auto"
          emptyCategoriesLabel={t("commands.empty")}
          emptyItemsLabel={t("commands.empty")}
          fallbackIcon={SlashIcon}
          iconMap={{
            extension: PuzzleIcon,
            prompt: FileTextIcon,
            skill: BoxIcon,
          }}
          isLoading={commandsLoading}
          loadingLabel={t("commands.loading")}
        />
        <ComposerTriggerPopover
          adapter={files.adapter}
          aria-label={t(
            workspacePresentation === "folder" ? "web.folderFiles" : "files.picker",
          )}
          backLabel={t("common.back")}
          char="@"
          className="inset-x-0 max-h-[min(22rem,50vh)] w-auto overflow-y-auto"
          directive={{ formatter: piDirectiveFormatter }}
          emptyCategoriesLabel={t("files.empty")}
          emptyItemsLabel={t("files.empty")}
          fallbackIcon={FileIcon}
          iconMap={{ file: FileIcon, folder: FolderOpenIcon }}
          isLoading={files.isLoading}
          loadingLabel={t(
            workspacePresentation === "folder" ? "web.searchingFolderFiles" : "files.loading",
          )}
        />
        {commandError || bash.error ? (
          <Button
            className="text-destructive mt-2 h-auto self-start px-0 text-sm hover:bg-transparent"
            onClick={() => {
              setCommandError(null);
              bash.clearError();
            }}
            size="xs"
            type="button"
            variant="ghost"
          >
            {commandError ?? bash.error}
          </Button>
        ) : null}
        {bash.running ? (
          <div
            className="text-muted-foreground mt-2 flex items-center gap-1.5 text-xs"
            role="status"
          >
            <TerminalIcon className="size-3.5" />
            {t("shell.running")}
          </div>
        ) : null}
      </ComposerPrimitive.Root>
    </ComposerPrimitive.Unstable_TriggerPopoverRoot>
  );
};

const ComposerActions: FC<{
  bootstrap: PiDesktopBootstrap;
  client: PiThreadClient;
  modelOpen: boolean;
  onChooseWorkspace: () => void;
  onCommandError: (error: string | null) => void;
  onModelOpenChange: (open: boolean) => void;
  onPendingModelChange: (model: PendingPiModel) => void;
  onSend: () => boolean;
  onSelectWorkspace: (workspacePath: string | null) => void;
  pendingModel: PendingPiModel | null;
  showAttachmentButton: boolean;
  showWorkspacePicker: boolean;
  switchingWorkspacePath: string | null | undefined;
  workspaceDisplayName?: string | null;
  workspacePath: string;
  workspacePresentation?: "folder" | "project";
  WorkspacePicker?: ComponentType;
}> = ({
  bootstrap,
  client,
  modelOpen,
  onChooseWorkspace,
  onCommandError,
  onModelOpenChange,
  onPendingModelChange,
  onSend,
  onSelectWorkspace,
  pendingModel,
  showAttachmentButton,
  showWorkspacePicker,
  switchingWorkspacePath,
  workspaceDisplayName,
  workspacePath,
  workspacePresentation = "project",
  WorkspacePicker: WorkspacePickerOverride,
}) => {
  const { t } = useTranslation();
  const bash = useContext(PiBashContext);
  const isNewThread = useAuiState((state) => state.threadListItem.status === "new");
  const session = usePiSession();
  const { contextUsage, setModel, setThinkingLevel, status } = usePiRuntimeExtras();
  const [models, setModels] = useState<PiModelInfo[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    client.getAvailableModels({ workspacePath }).then(
      (value) => { if (active) { setModels(value as PiModelInfo[]); setLoading(false); } },
      (reason: unknown) => { if (active) { onCommandError(reason instanceof Error ? reason.message : String(reason)); setLoading(false); } },
    );
    return () => { active = false; };
  }, [client, onCommandError, workspacePath]);

  const selection = !isNewThread && session?.config?.provider && session.config.modelId
    ? { modelId: session.config.modelId, provider: session.config.provider }
    : pendingModel ?? undefined;
  const selectedModel = selection
    ? models.find((model) => modelsAreEqual(model, selection))
    : undefined;
  const availableThinkingLevels = selectedModel?.availableThinkingLevels;
  const sessionThinking = session?.config?.thinkingLevel as
    | PiThinkingLevel
    | undefined;
  const thinking =
    sessionThinking && availableThinkingLevels?.includes(sessionThinking)
      ? sessionThinking
      : undefined;
  const modelOptions: ModelOption[] = models.map((model) => ({
    description: model.provider,
    id: modelSelectionId(model),
    keywords: [model.modelId, model.provider],
    name: model.name ?? model.modelId,
    ...(!isNewThread && model.availableThinkingLevels &&
    model.availableThinkingLevels.length > 1
      ? {
          efforts: model.availableThinkingLevels.map((level) => ({
            id: level,
            name: t(`model.thinkingLevel.${level}`),
          })),
        }
      : undefined),
  }));
  const providerGroups = models.reduce<
    { models: PiModelInfo[]; provider: string }[]
  >((groups, model) => {
    const current = groups.find((group) => group.provider === model.provider);
    if (current) current.models.push(model);
    else groups.push({ models: [model], provider: model.provider });
    return groups;
  }, []);
  const searchable = models.length > 8;

  const chooseModel = (model: PiModelInfo) => {
    onModelOpenChange(false);
    if (!isNewThread) {
      void setModel({ provider: model.provider, modelId: model.modelId }).catch(
        (reason: unknown) => onCommandError(reason instanceof Error ? reason.message : String(reason)),
      );
    } else {
      onPendingModelChange({ provider: model.provider, modelId: model.modelId });
    }
  };

  return (
    <div className="relative flex h-7 items-center justify-between gap-2">
      <div className="flex h-7 min-w-0 items-center gap-1">
        {showWorkspacePicker ? (
          WorkspacePickerOverride ? <WorkspacePickerOverride /> : (
            <WorkspacePicker
              bootstrap={bootstrap}
              onChooseWorkspace={onChooseWorkspace}
              onSelectWorkspace={onSelectWorkspace}
              switchingWorkspacePath={switchingWorkspacePath}
              workspaceDisplayName={workspaceDisplayName}
              workspacePresentation={workspacePresentation}
            />
          )
        ) : null}
        {showAttachmentButton ? <ComposerAddAttachment /> : null}
      </div>
      <div className="flex h-7 min-w-0 items-center gap-1.5">
        {contextUsage?.tokens !== null && contextUsage?.tokens !== undefined ? (
          <ContextDisplay.Ring
            modelContextWindow={contextUsage.contextWindow}
            side="top"
            usage={{ totalTokens: contextUsage.tokens }}
          />
        ) : null}
        <ModelSelector.Root
          effort={thinking}
          models={modelOptions}
          onEffortChange={(value) => {
            if (
              isNewThread ||
              status === "running" ||
              !availableThinkingLevels?.includes(value as PiThinkingLevel)
            ) {
              return;
            }
            void setThinkingLevel(value as AssistantUiPiThinkingLevel).catch(
              (reason: unknown) =>
                onCommandError(
                  reason instanceof Error ? reason.message : String(reason),
                ),
            );
          }}
          onOpenChange={onModelOpenChange}
          onValueChange={(value) => {
            const model = models.find(
              (candidate) => modelSelectionId(candidate) === value,
            );
            if (model) chooseModel(model);
          }}
          open={modelOpen}
          value={selectedModel ? modelSelectionId(selectedModel) : undefined}
        >
          <ModelSelector.Trigger
            aria-label={selection
              ? t("model.selected", { model: selection.modelId })
              : t("model.select")}
            className="h-7 max-w-40 px-2 text-sm"
            disabled={loading || status === "running"}
            size="sm"
            variant="ghost"
          >
            <ModelSelector.Value
              placeholder={loading ? t("model.loading") : t("model.select")}
              showEffort={false}
            />
          </ModelSelector.Trigger>
          <ModelSelector.Content
            align="end"
            className="w-80 max-w-[calc(100vw-2rem)]"
            searchable={searchable}
            side="top"
          >
            {searchable ? <ModelSelector.Search /> : null}
            <ModelSelector.List className="max-h-64 overflow-y-auto">
              <ModelSelector.Empty>
                {t("model.noneConfigured")}
              </ModelSelector.Empty>
              {providerGroups.map((group) => (
                <ModelSelector.Group
                  heading={group.provider}
                  key={group.provider}
                >
                  {group.models.map((model) => (
                    <ModelSelector.Item
                      className="h-8 items-center gap-2 rounded-md py-0 ps-2.5"
                      key={modelSelectionId(model)}
                      model={{
                        description: model.provider,
                        id: modelSelectionId(model),
                        keywords: [model.modelId, model.provider],
                        name: model.name ?? model.modelId,
                      }}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {model.name ?? model.modelId}
                      </span>
                    </ModelSelector.Item>
                  ))}
                </ModelSelector.Group>
              ))}
            </ModelSelector.List>
            <ModelSelector.Effort label={t("model.reasoningEffort")} />
          </ModelSelector.Content>
        </ModelSelector.Root>
        <AuiIf condition={(state) => state.thread.isRunning}>
          <ComposerPrimitive.Cancel render={<Button aria-label={t("chat.cancel")} className="size-7 rounded-full" size="icon" type="button" />}>
            <SquareIcon className="size-3.5 fill-current" />
          </ComposerPrimitive.Cancel>
        </AuiIf>
        {bash.running ? (
          <Button
            aria-label={t("shell.cancel")}
            className="size-7 rounded-full"
            onClick={bash.abort}
            size="icon"
            title={t("shell.cancel")}
            type="button"
            variant="outline"
          >
            <SquareIcon className="size-3.5 fill-current" />
          </Button>
        ) : null}
        <AuiIf condition={(state) => !state.thread.isRunning || state.thread.capabilities.queue}>
          <ComposerPrimitive.Send
            disabled={bash.running}
            onClick={(event) => {
              if (onSend()) event.preventDefault();
            }}
            render={<Button aria-label={t("chat.send")} className="size-7 rounded-full" size="icon" type="button" />}
          >
            <ArrowUpIcon className="size-4.5" />
          </ComposerPrimitive.Send>
        </AuiIf>
      </div>
    </div>
  );
};

const WorkspacePicker: FC<{
  bootstrap: PiDesktopBootstrap;
  onChooseWorkspace: () => void;
  onSelectWorkspace: (workspacePath: string | null) => void;
  switchingWorkspacePath: string | null | undefined;
  workspaceDisplayName?: string | null;
  workspacePresentation: "folder" | "project";
}> = ({
  bootstrap,
  onChooseWorkspace,
  onSelectWorkspace,
  switchingWorkspacePath,
  workspaceDisplayName,
  workspacePresentation,
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const selectedName = workspacePresentation === "folder"
    ? workspaceDisplayName
    : bootstrap.workspacePath
      ? getWorkspaceName(bootstrap.workspacePath)
      : null;
  const label = selectedName ?? t(
    workspacePresentation === "folder" ? "web.noFolder" : "workspace.none",
  );
  const changeLabel = workspacePresentation === "folder"
    ? t("web.changeFolder", { folder: label })
    : t("workspace.changeProject", { project: label });

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        disabled={switchingWorkspacePath !== undefined}
        render={
          <Button
            aria-label={changeLabel}
            className="max-w-48 px-2"
            size="sm"
            title={changeLabel}
            type="button"
            variant="ghost"
          />
        }
      >
        <FolderIcon />
        <span className="truncate">{label}</span>
        <ChevronDownIcon className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-1 p-1" side="top">
        <PopoverTitle className="sr-only">
          {t(workspacePresentation === "folder" ? "web.selectFolder" : "workspace.select")}
        </PopoverTitle>
        <div className="flex flex-col p-1">
          <Button
            className="h-8 w-full justify-start gap-2 px-2.5"
            disabled={switchingWorkspacePath !== undefined}
            onClick={() => {
              setOpen(false);
              onSelectWorkspace(null);
            }}
            type="button"
            variant="ghost"
          >
            <FolderXIcon />
            <span className="min-w-0 flex-1 truncate text-left">
              {t(workspacePresentation === "folder" ? "web.noFolder" : "workspace.none")}
            </span>
            {selectedName === null || selectedName === undefined ? <CheckIcon /> : null}
          </Button>
          {bootstrap.recentWorkspacePaths.map((workspacePath) => {
            const active = workspacePath === bootstrap.workspacePath;
            const name = getWorkspaceName(workspacePath);
            return (
              <Button
                className="h-8 w-full justify-start gap-2 px-2.5"
                disabled={switchingWorkspacePath !== undefined}
                key={workspacePath}
                onClick={() => {
                  setOpen(false);
                  onSelectWorkspace(workspacePath);
                }}
                title={workspacePath}
                type="button"
                variant="ghost"
              >
                <FolderIcon />
                <span className="min-w-0 flex-1 truncate text-left">{name}</span>
                {active ? <CheckIcon /> : null}
              </Button>
            );
          })}
        </div>
        <div className="border-border border-t p-1 pt-2">
          <Button
            className="h-8 w-full justify-start gap-2 px-2.5"
            onClick={() => {
              setOpen(false);
              onChooseWorkspace();
            }}
            type="button"
            variant="ghost"
          >
            <PlusIcon />
            {t(workspacePresentation === "folder" ? "web.openFolder" : "workspace.add")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
};
