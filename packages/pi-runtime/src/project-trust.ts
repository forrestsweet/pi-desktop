import type {
  PiProjectTrustChoice,
  PiProjectTrustState,
} from "@pi-desktop/contracts";
import {
  DefaultResourceLoader,
  ProjectTrustStore,
  SettingsManager,
  getAgentDir,
  hasTrustRequiringProjectResources,
  type LoadExtensionsResult,
  type ProjectTrustContext,
  type ProjectTrustEventResult,
} from "@earendil-works/pi-coding-agent";
import { dirname, resolve } from "node:path";

const projectTrustByCwd = new Map<string, boolean>();
const originalSettingsManagerCreate = SettingsManager.create.bind(SettingsManager);
let policyInstalled = false;

const normalizeCwd = (cwd: string) => resolve(cwd);

const readSavedOrDefaultTrust = (cwd: string) => {
  if (!hasTrustRequiringProjectResources(cwd)) return true;
  const cached = projectTrustByCwd.get(normalizeCwd(cwd));
  if (cached !== undefined) return cached;
  const agentDir = getAgentDir();
  const saved = new ProjectTrustStore(agentDir).get(cwd);
  if (saved !== null) return saved;
  const settings = originalSettingsManagerCreate(cwd, agentDir, {
    projectTrusted: false,
  });
  const fallback = settings.getDefaultProjectTrust();
  return fallback === "always" ? true : fallback === "never" ? false : undefined;
};

export const getPiProjectTrusted = (cwd: string) =>
  readSavedOrDefaultTrust(cwd) ?? false;

/**
 * The react-pi 0.0.16 supervisor does not yet accept a Pi SettingsManager.
 * Install Pi's resolved trust decision at the SDK factory boundary before the
 * supervisor opens any session. Explicit callers remain authoritative.
 */
export const installPiProjectTrustPolicy = () => {
  if (policyInstalled) return;
  policyInstalled = true;
  SettingsManager.create = (cwd, agentDir, options = {}) =>
    originalSettingsManagerCreate(cwd, agentDir, {
      ...options,
      projectTrusted:
        options.projectTrusted ?? getPiProjectTrusted(cwd),
    });
};

const emitProjectTrustEvent = async (
  extensionsResult: LoadExtensionsResult,
  cwd: string,
): Promise<ProjectTrustEventResult | undefined> => {
  const context: ProjectTrustContext = {
    cwd,
    mode: "rpc",
    hasUI: false,
    ui: {
      select: async () => undefined,
      confirm: async () => false,
      input: async () => undefined,
      notify: () => {},
    },
  };
  for (const extension of extensionsResult.extensions) {
    const handlers = extension.handlers.get("project_trust");
    if (!handlers) continue;
    for (const handler of handlers) {
      try {
        const result = await handler(
          { type: "project_trust", cwd },
          context,
        ) as ProjectTrustEventResult;
        if (result.trusted !== "undecided") return result;
      } catch {
        // Pi ignores a failing project_trust handler and asks the next handler.
      }
    }
  }
  return undefined;
};

const applyChoice = (
  cwd: string,
  choice: PiProjectTrustChoice,
) => {
  const normalized = normalizeCwd(cwd);
  const trustStore = new ProjectTrustStore(getAgentDir());
  switch (choice) {
    case "trust":
      trustStore.set(normalized, true);
      projectTrustByCwd.set(normalized, true);
      return true;
    case "trust-parent": {
      const parent = dirname(normalized);
      if (parent === normalized) {
        throw new Error("The filesystem root has no parent folder to trust.");
      }
      trustStore.setMany([
        { path: parent, decision: true },
        { path: normalized, decision: null },
      ]);
      projectTrustByCwd.set(normalized, true);
      return true;
    }
    case "trust-session":
      projectTrustByCwd.set(normalized, true);
      return true;
    case "do-not-trust":
      trustStore.set(normalized, false);
      projectTrustByCwd.set(normalized, false);
      return false;
    case "do-not-trust-session":
      projectTrustByCwd.set(normalized, false);
      return false;
  }
};

export const resolvePiProjectTrust = async (
  cwd: string,
  choice?: PiProjectTrustChoice,
): Promise<PiProjectTrustState> => {
  const normalized = normalizeCwd(cwd);
  if (choice) {
    return { status: "resolved", trusted: applyChoice(normalized, choice) };
  }
  if (!hasTrustRequiringProjectResources(normalized)) {
    projectTrustByCwd.set(normalized, true);
    return { status: "resolved", trusted: true };
  }

  const agentDir = getAgentDir();
  const settingsManager = originalSettingsManagerCreate(normalized, agentDir, {
    projectTrusted: false,
  });
  const resourceLoader = new DefaultResourceLoader({
    agentDir,
    cwd: normalized,
    settingsManager,
  });
  const extensionDecision = await emitProjectTrustEvent(
    await resourceLoader.loadProjectTrustExtensions(),
    normalized,
  );
  if (extensionDecision) {
    const trusted = extensionDecision.trusted === "yes";
    if (extensionDecision.remember === true) {
      new ProjectTrustStore(agentDir).set(normalized, trusted);
    }
    projectTrustByCwd.set(normalized, trusted);
    return { status: "resolved", trusted };
  }

  const resolved = readSavedOrDefaultTrust(normalized);
  if (resolved !== undefined) {
    projectTrustByCwd.set(normalized, resolved);
    return { status: "resolved", trusted: resolved };
  }
  const parentPath = dirname(normalized);
  return {
    ...(parentPath !== normalized ? { parentPath } : {}),
    status: "prompt",
    workspacePath: normalized,
  };
};
