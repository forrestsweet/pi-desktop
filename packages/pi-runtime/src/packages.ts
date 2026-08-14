import type {
  PiPackageInfo,
  PiPackageMutationRequest,
  PiPackageUpdateRequest,
} from "@pi-desktop/contracts";
import {
  DefaultPackageManager,
  SettingsManager,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { getPiProjectTrusted } from "./project-trust.js";

const createPackageManager = (
  workspacePath: string,
  projectTrusted = false,
) => {
  const settingsManager = SettingsManager.create(workspacePath, getAgentDir(), {
    projectTrusted,
  });
  const packageManager = new DefaultPackageManager({
    agentDir: getAgentDir(),
    cwd: workspacePath,
    settingsManager,
  });
  return { packageManager, settingsManager };
};

const throwSettingsError = (settingsManager: SettingsManager) => {
  const error = settingsManager.drainErrors()[0];
  if (error) throw error.error;
};

export const listPiPackages = async (
  workspacePath: string,
): Promise<PiPackageInfo[]> => {
  const { packageManager } = createPackageManager(
    workspacePath,
    getPiProjectTrusted(workspacePath),
  );
  const [configured, updates] = await Promise.all([
    Promise.resolve(packageManager.listConfiguredPackages()),
    packageManager.checkForAvailableUpdates(),
  ]);
  const updateKeys = new Set(updates.map((item) => `${item.scope}:${item.source}`));
  return configured.map((item) => ({
    ...item,
    updateAvailable: updateKeys.has(`${item.scope}:${item.source}`),
  }));
};

const finishMutation = async (
  settingsManager: SettingsManager,
  workspacePath: string,
) => {
  await settingsManager.flush();
  throwSettingsError(settingsManager);
  return listPiPackages(workspacePath);
};

export const installPiPackage = async (
  request: PiPackageMutationRequest,
) => {
  if (
    request.scope === "project" &&
    !getPiProjectTrusted(request.workspacePath)
  ) {
    throw new Error("Pi project resources are not trusted.");
  }
  const { packageManager, settingsManager } = createPackageManager(
    request.workspacePath,
    request.scope === "project",
  );
  await packageManager.installAndPersist(request.source, {
    local: request.scope === "project",
  });
  return finishMutation(settingsManager, request.workspacePath);
};

export const updatePiPackage = async (
  request: PiPackageUpdateRequest,
) => {
  const { packageManager, settingsManager } = createPackageManager(
    request.workspacePath,
    getPiProjectTrusted(request.workspacePath),
  );
  await packageManager.update(request.source);
  return finishMutation(settingsManager, request.workspacePath);
};

export const removePiPackage = async (
  request: PiPackageMutationRequest,
) => {
  if (
    request.scope === "project" &&
    !getPiProjectTrusted(request.workspacePath)
  ) {
    throw new Error("Pi project resources are not trusted.");
  }
  const { packageManager, settingsManager } = createPackageManager(
    request.workspacePath,
    request.scope === "project",
  );
  const removed = await packageManager.removeAndPersist(request.source, {
    local: request.scope === "project",
  });
  if (!removed) throw new Error("The Pi package is not configured in this scope.");
  return finishMutation(settingsManager, request.workspacePath);
};
