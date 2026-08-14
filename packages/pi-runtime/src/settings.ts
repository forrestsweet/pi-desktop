import type { PiAgentSettings } from "@pi-desktop/contracts";
import {
  SettingsManager,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";

const createSettingsManager = (workspacePath: string) =>
  SettingsManager.create(workspacePath, getAgentDir(), {
    projectTrusted: false,
  });

const readSettings = (manager: SettingsManager): PiAgentSettings => ({
  autoCompaction: manager.getCompactionEnabled(),
  autoResizeImages: manager.getImageAutoResize(),
  blockImages: manager.getBlockImages(),
  defaultProjectTrust: manager.getDefaultProjectTrust(),
  enableInstallTelemetry: manager.getEnableInstallTelemetry(),
  enableSkillCommands: manager.getEnableSkillCommands(),
  followUpMode: manager.getFollowUpMode(),
  hideThinkingBlock: manager.getHideThinkingBlock(),
  mermaidRenderingMode: manager.getMermaidRenderingMode(),
  retryEnabled: manager.getRetryEnabled(),
  steeringMode: manager.getSteeringMode(),
  transport: manager.getTransport(),
});

export const getPiAgentSettings = (workspacePath: string) =>
  readSettings(createSettingsManager(workspacePath));

export const updatePiAgentSettings = async (
  workspacePath: string,
  settings: PiAgentSettings,
) => {
  const manager = createSettingsManager(workspacePath);
  manager.setCompactionEnabled(settings.autoCompaction);
  manager.setImageAutoResize(settings.autoResizeImages);
  manager.setBlockImages(settings.blockImages);
  manager.setDefaultProjectTrust(settings.defaultProjectTrust);
  manager.setEnableInstallTelemetry(settings.enableInstallTelemetry);
  manager.setEnableSkillCommands(settings.enableSkillCommands);
  manager.setFollowUpMode(settings.followUpMode);
  manager.setHideThinkingBlock(settings.hideThinkingBlock);
  manager.setMermaidRenderingMode(settings.mermaidRenderingMode);
  manager.setRetryEnabled(settings.retryEnabled);
  manager.setSteeringMode(settings.steeringMode);
  manager.setTransport(settings.transport);
  await manager.flush();
  const error = manager.drainErrors()[0];
  if (error) throw error.error;
  return readSettings(manager);
};
