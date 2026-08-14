import type {
  PiSessionCompactionResult,
  PiSessionImportWorkerResult,
  PiSessionNavigationResult,
  PiSessionReplacementResult,
  PiSessionTree,
  PiSessionTreeNode as DesktopTreeNode,
  PiSessionTreeNodeKind,
} from "@pi-desktop/contracts";
import type {
  SessionEntry,
  SessionTreeNode,
} from "@earendil-works/pi-coding-agent";
import {
  emitPiSessionSnapshot,
  getPiSessionRuntime,
  openPiLiveSession,
} from "./session-lifecycle.js";

const contentText = (content: unknown): string | undefined => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  const text = content
    .flatMap((part) => {
      if (typeof part !== "object" || part === null) return [];
      const value = part as Record<string, unknown>;
      if (value.type === "text" && typeof value.text === "string") {
        return [value.text];
      }
      if (value.type === "thinking" && typeof value.thinking === "string") {
        return [value.thinking];
      }
      if (value.type === "toolCall" && typeof value.name === "string") {
        return [value.name];
      }
      return [];
    })
    .join("\n")
    .trim();
  return text || undefined;
};

const entryPresentation = (
  entry: SessionEntry,
): { kind: PiSessionTreeNodeKind; text?: string } => {
  switch (entry.type) {
    case "message": {
      const message = entry.message as unknown as Record<string, unknown>;
      switch (message.role) {
        case "user":
          return { kind: "user", text: contentText(message.content) };
        case "assistant":
          return { kind: "assistant", text: contentText(message.content) };
        case "toolResult":
          return { kind: "tool", text: contentText(message.content) };
        case "bashExecution":
          return {
            kind: "bash",
            text: typeof message.command === "string" ? message.command : undefined,
          };
        case "custom":
          return { kind: "custom", text: contentText(message.content) };
        default:
          return { kind: "other" };
      }
    }
    case "compaction":
      return { kind: "compaction", text: entry.summary };
    case "branch_summary":
      return { kind: "branch-summary", text: entry.summary };
    case "model_change":
      return { kind: "model", text: `${entry.provider}/${entry.modelId}` };
    case "thinking_level_change":
      return { kind: "thinking", text: entry.thinkingLevel };
    case "custom_message":
      return { kind: "custom", text: contentText(entry.content) };
    case "label":
      return { kind: "label", text: entry.label };
    case "custom":
      return { kind: "custom", text: entry.customType };
    case "session_info":
      return { kind: "other", text: entry.name };
  }
};

const projectTreeNode = (node: SessionTreeNode): DesktopTreeNode => {
  const presentation = entryPresentation(node.entry);
  return {
    children: node.children.map(projectTreeNode),
    id: node.entry.id,
    kind: presentation.kind,
    ...(node.label ? { label: node.label } : {}),
    parentId: node.entry.parentId,
    ...(presentation.text ? { text: presentation.text } : {}),
    timestamp: node.entry.timestamp,
  };
};

export const getPiSessionTree = async (
  workspacePath: string,
  threadId: string,
): Promise<PiSessionTree> => {
  const { session } = await openPiLiveSession(workspacePath, threadId);
  return {
    leafId: session.sessionManager.getLeafId(),
    roots: session.sessionManager.getTree().map(projectTreeNode),
  };
};

export const navigatePiSessionTree = async (
  workspacePath: string,
  threadId: string,
  targetId: string,
  options: { customInstructions?: string; summarize: boolean },
): Promise<PiSessionNavigationResult> => {
  const { session } = await openPiLiveSession(workspacePath, threadId);
  const result = await session.navigateTree(targetId, {
    summarize: options.summarize,
    ...(options.customInstructions
      ? { customInstructions: options.customInstructions }
      : {}),
  });
  if (!result.cancelled) emitPiSessionSnapshot(session);
  return {
    cancelled: result.cancelled,
    ...(result.editorText !== undefined ? { editorText: result.editorText } : {}),
  };
};

const replacementResult = (
  cancelled: boolean,
  runtime: ReturnType<typeof getPiSessionRuntime>,
  editorText?: string,
): PiSessionReplacementResult => ({
  cancelled,
  ...(!cancelled
    ? {
        threadId: runtime.session.sessionId,
        workspacePath: runtime.cwd,
        ...(editorText !== undefined ? { editorText } : {}),
      }
    : {}),
});

export const forkPiSession = async (
  workspacePath: string,
  threadId: string,
  entryId: string,
): Promise<PiSessionReplacementResult> => {
  const { session } = await openPiLiveSession(workspacePath, threadId);
  const runtime = getPiSessionRuntime(session);
  const result = await runtime.fork(entryId, { position: "before" });
  return replacementResult(result.cancelled, runtime, result.selectedText);
};

export const clonePiSession = async (
  workspacePath: string,
  threadId: string,
): Promise<PiSessionReplacementResult> => {
  const { session } = await openPiLiveSession(workspacePath, threadId);
  const leafId = session.sessionManager.getLeafId();
  if (!leafId) throw new Error("Nothing to clone yet");
  const runtime = getPiSessionRuntime(session);
  const result = await runtime.fork(leafId, { position: "at" });
  return replacementResult(result.cancelled, runtime);
};

export const compactPiSession = async (
  workspacePath: string,
  threadId: string,
  customInstructions?: string,
): Promise<PiSessionCompactionResult> => {
  const { session } = await openPiLiveSession(workspacePath, threadId);
  const result = await session.compact(customInstructions);
  emitPiSessionSnapshot(session);
  return {
    tokensBefore: result.tokensBefore,
    ...(result.estimatedTokensAfter !== undefined
      ? { estimatedTokensAfter: result.estimatedTokensAfter }
      : {}),
  };
};

export const exportPiSession = async (
  workspacePath: string,
  threadId: string,
  format: "html" | "jsonl",
  outputPath: string,
) => {
  const { session } = await openPiLiveSession(workspacePath, threadId);
  return format === "jsonl"
    ? session.exportToJsonl(outputPath)
    : session.exportToHtml(outputPath);
};

export const importPiSession = async (
  workspacePath: string,
  threadId: string,
  inputPath: string,
  cwdOverride?: string,
): Promise<PiSessionImportWorkerResult> => {
  const { session } = await openPiLiveSession(workspacePath, threadId);
  const runtime = getPiSessionRuntime(session);
  try {
    const result = await runtime.importFromJsonl(inputPath, cwdOverride);
    return replacementResult(result.cancelled, runtime);
  } catch (error) {
    if (
      error instanceof Error &&
      error.name === "MissingSessionCwdError" &&
      typeof (error as Error & { issue?: { sessionCwd?: unknown } }).issue
        ?.sessionCwd === "string"
    ) {
      return {
        cancelled: false,
        missingCwd: (error as Error & { issue: { sessionCwd: string } }).issue
          .sessionCwd,
      };
    }
    throw error;
  }
};
