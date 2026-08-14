import type { PiModelInfo, PiThinkingLevel } from "@assistant-ui/react-pi";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import {
  SessionManager,
  createAgentSession,
} from "@earendil-works/pi-coding-agent";

type CurrentPiThinkingLevel = PiThinkingLevel | "max";
type CurrentPiModelInfo = Omit<PiModelInfo, "availableThinkingLevels"> & {
  availableThinkingLevels: readonly CurrentPiThinkingLevel[];
};

export const listAvailablePiModels = async (
  workspacePath: string,
): Promise<CurrentPiModelInfo[]> => {
  const { session } = await createAgentSession({
    cwd: workspacePath,
    noTools: "all",
    sessionManager: SessionManager.inMemory(workspacePath),
  });
  try {
    await session.modelRuntime.refresh();
    return session.modelRuntime.getAvailableSnapshot().map((model) => ({
      availableThinkingLevels: getSupportedThinkingLevels(model),
      modelId: model.id,
      ...(model.name ? { name: model.name } : {}),
      provider: model.provider,
      supportsThinking: Boolean(model.reasoning),
    }));
  } finally {
    session.dispose();
  }
};
