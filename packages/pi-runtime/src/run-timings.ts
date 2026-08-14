import type { PiRunTiming } from "@pi-desktop/contracts";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import { openPiLiveSession } from "./session-lifecycle.js";

export const derivePiRunTimings = (
  entries: readonly SessionEntry[],
): readonly PiRunTiming[] => {
  const timings: PiRunTiming[] = [];
  let current:
    | {
        completedAt?: number;
        startedAt: number;
        userMessageTimestamp: number;
      }
    | undefined;

  const flush = () => {
    if (!current?.completedAt) return;
    const totalDurationMs = current.completedAt - current.startedAt;
    if (totalDurationMs < 0) return;
    timings.push({
      totalDurationMs,
      userMessageTimestamp: current.userMessageTimestamp,
    });
  };

  for (const entry of entries) {
    if (entry.type !== "message") continue;
    const role = entry.message.role;
    if (role === "user") {
      flush();
      const startedAt = Date.parse(entry.timestamp);
      const userMessageTimestamp = entry.message.timestamp;
      current =
        Number.isFinite(startedAt) && Number.isFinite(userMessageTimestamp)
          ? { startedAt, userMessageTimestamp }
          : undefined;
      continue;
    }
    if (role === "assistant" && current) {
      const completedAt = Date.parse(entry.timestamp);
      if (Number.isFinite(completedAt)) current.completedAt = completedAt;
    }
  }
  flush();
  return timings;
};

export const listPiRunTimings = async (
  workspacePath: string,
  threadId: string,
): Promise<readonly PiRunTiming[]> => {
  const { session } = await openPiLiveSession(workspacePath, threadId);
  return derivePiRunTimings(session.sessionManager.buildContextEntries());
};
