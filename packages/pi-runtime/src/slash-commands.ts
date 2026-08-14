import type { PiSlashCommand } from "@pi-desktop/contracts";
import {
  SessionManager,
  SettingsManager,
  createAgentSessionFromServices,
  createAgentSessionServices,
  getAgentDir,
  type AgentSession,
} from "@earendil-works/pi-coding-agent";
import { getPiProjectTrusted } from "./project-trust.js";
import { openPiLiveSession } from "./session-lifecycle.js";

const commandsFromSession = (
  session: AgentSession,
): readonly PiSlashCommand[] => {
  const extensions = session.extensionRunner
    .getRegisteredCommands()
    .map((command) => ({
      description: command.description,
      location: command.sourceInfo.scope,
      name: command.invocationName,
      path: command.sourceInfo.path,
      source: "extension" as const,
    }));
  const prompts = session.promptTemplates.map((prompt) => ({
    argumentHint: prompt.argumentHint,
    description: prompt.description,
    location: prompt.sourceInfo.scope,
    name: prompt.name,
    path: prompt.sourceInfo.path,
    source: "prompt" as const,
  }));
  const skills = session.settingsManager.getEnableSkillCommands()
    ? session.resourceLoader.getSkills().skills.map((skill) => ({
        description: skill.description,
        location: skill.sourceInfo.scope,
        name: `skill:${skill.name}`,
        path: skill.sourceInfo.path,
        source: "skill" as const,
      }))
    : [];
  const names = new Set<string>();
  return [...extensions, ...prompts, ...skills].filter((command) => {
    if (names.has(command.name)) return false;
    names.add(command.name);
    return true;
  });
};

const listNewSessionCommands = async (
  workspacePath: string,
): Promise<readonly PiSlashCommand[]> => {
  const agentDir = getAgentDir();
  const services = await createAgentSessionServices({
    agentDir,
    cwd: workspacePath,
    settingsManager: SettingsManager.create(workspacePath, agentDir, {
      projectTrusted: getPiProjectTrusted(workspacePath),
    }),
  });
  const { session } = await createAgentSessionFromServices({
    services,
    sessionManager: SessionManager.inMemory(workspacePath),
  });
  try {
    return commandsFromSession(session);
  } finally {
    session.dispose();
  }
};

export const listPiSlashCommands = async (
  workspacePath: string,
  threadId?: string,
): Promise<readonly PiSlashCommand[]> => {
  if (!threadId) return listNewSessionCommands(workspacePath);
  const { session } = await openPiLiveSession(
    workspacePath,
    threadId,
  );
  return commandsFromSession(session);
};
