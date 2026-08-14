export const getReadyPiSessionId = (
  sessionId: string | undefined,
  loadState: "loaded" | "loading" | "pending",
  isNewThread: boolean,
) => (!isNewThread && loadState === "loaded" ? sessionId : undefined);
