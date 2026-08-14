import type { PiBashResult } from "@pi-desktop/contracts";

import {
  emitPiSessionSnapshot,
  openPiLiveSession,
} from "./session-lifecycle.js";

export const executePiBash = async (
  workspacePath: string,
  threadId: string,
  command: string,
  excludeFromContext: boolean,
): Promise<PiBashResult> => {
  const { session } = await openPiLiveSession(workspacePath, threadId);
  if (session.isBashRunning) {
    throw new Error("A Pi shell command is already running in this session.");
  }

  const extensionResult = await session.extensionRunner.emitUserBash({
    type: "user_bash",
    command,
    excludeFromContext,
    cwd: session.sessionManager.getCwd(),
  });

  if (extensionResult?.result) {
    session.recordBashResult(command, extensionResult.result, {
      excludeFromContext,
    });
    emitPiSessionSnapshot(session);
    return extensionResult.result;
  }

  const result = await session.executeBash(command, undefined, {
    excludeFromContext,
    operations: extensionResult?.operations,
  });
  emitPiSessionSnapshot(session);
  return result;
};

export const abortPiBash = async (
  workspacePath: string,
  threadId: string,
): Promise<void> => {
  const { session } = await openPiLiveSession(workspacePath, threadId);
  session.abortBash();
};
