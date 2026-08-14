import type {
  PiResourceConfigScope,
  PiResourceConfigState,
  PiResourceInfo,
  PiResourceMutationRequest,
  PiResources,
  PiResourceType,
} from "@pi-desktop/contracts";
import {
  CONFIG_DIR_NAME,
  DefaultPackageManager,
  SettingsManager,
  getAgentDir,
  type PackageSource,
  type ResolvedPaths,
  type ResolvedResource,
} from "@earendil-works/pi-coding-agent";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { fileURLToPath } from "node:url";
import { getPiProjectTrusted } from "./project-trust.js";

const RESOURCE_TYPES = ["extension", "skill", "prompt", "theme"] as const;
const RESOURCE_KEYS = ["extensions", "skills", "prompts", "themes"] as const;
type ResourceKey = (typeof RESOURCE_KEYS)[number];
type PackageFilter = Exclude<PackageSource, string>;

const getResourceKey = (resourceType: PiResourceType): ResourceKey => {
  switch (resourceType) {
    case "extension": return "extensions";
    case "skill": return "skills";
    case "prompt": return "prompts";
    case "theme": return "themes";
  }
};

const getResolvedResources = (
  resolved: ResolvedPaths,
  resourceType: PiResourceType,
) => resolved[getResourceKey(resourceType)];

const canonicalizePath = (value: string) => {
  try {
    return realpathSync(value);
  } catch {
    return value;
  }
};

const normalizePath = (value: string) => {
  const trimmed = value.trim();
  if (trimmed === "~") return homedir();
  if (trimmed.startsWith("~/")) return join(homedir(), trimmed.slice(2));
  if (/^file:\/\//.test(trimmed)) return fileURLToPath(trimmed);
  return trimmed;
};

const resolvePath = (value: string, baseDir: string) => {
  const normalized = normalizePath(value);
  return isAbsolute(normalized) ? resolve(normalized) : resolve(baseDir, normalized);
};

const isLocalPath = (value: string) => {
  const trimmed = value.trim();
  return !["npm:", "git:", "github:", "http:", "https:", "ssh:"].some(
    (prefix) => trimmed.startsWith(prefix),
  );
};

const getItemScope = (item: ResolvedResource) =>
  item.metadata.scope === "project" ? "project" : "user";

const getTopLevelBaseDir = (
  workspacePath: string,
  agentDir: string,
  scope: "project" | "user",
) => scope === "project" ? join(workspacePath, CONFIG_DIR_NAME) : agentDir;

const getPatternEntryTarget = (entry: string) =>
  entry.startsWith("!") || entry.startsWith("+") || entry.startsWith("-")
    ? entry.slice(1)
    : entry;

const getPackageResourcePattern = (item: ResolvedResource) =>
  relative(item.metadata.baseDir ?? dirname(item.path), item.path);

const packageSourceStringMatches = (
  workspacePath: string,
  agentDir: string,
  leftSource: string,
  leftScope: "project" | "user",
  rightSource: string,
  rightScope: "project" | "user",
) => {
  if (leftSource === rightSource) return true;
  if (!isLocalPath(leftSource) || !isLocalPath(rightSource)) return false;
  const left = resolvePath(
    leftSource,
    getTopLevelBaseDir(workspacePath, agentDir, leftScope),
  );
  const right = resolvePath(
    rightSource,
    getTopLevelBaseDir(workspacePath, agentDir, rightScope),
  );
  return left === right;
};

const getResourcePatternForScope = (
  item: ResolvedResource,
  workspacePath: string,
  agentDir: string,
  scope: "project" | "user",
) => {
  const sourceScope = getItemScope(item);
  if (scope !== sourceScope) return item.path;
  const baseDir = item.metadata.baseDir ??
    getTopLevelBaseDir(workspacePath, agentDir, sourceScope);
  return relative(baseDir, item.path);
};

const getTopLevelOverridePatterns = (
  item: ResolvedResource,
  workspacePath: string,
  agentDir: string,
) => {
  const projectBaseDir = getTopLevelBaseDir(workspacePath, agentDir, "project");
  const patterns = new Set([
    getResourcePatternForScope(item, workspacePath, agentDir, "project"),
    item.path,
    relative(projectBaseDir, item.path),
  ]);
  if (item.metadata.baseDir) {
    patterns.add(relative(item.metadata.baseDir, item.path));
  }
  return patterns;
};

const getOverrideStateFromEntries = (
  entries: readonly string[],
  patterns: ReadonlySet<string>,
  emptyArrayIsUnload: boolean,
): PiResourceConfigState => {
  if (entries.length === 0 && emptyArrayIsUnload) return "unload";
  let state: PiResourceConfigState = "inherit";
  for (const entry of entries) {
    if (!patterns.has(getPatternEntryTarget(entry))) continue;
    state = entry.startsWith("!") || entry.startsWith("-")
      ? "unload"
      : "load";
  }
  return state;
};

const getSettingsEntries = (
  settingsManager: SettingsManager,
  scope: "project" | "user",
  resourceType: PiResourceType,
) => {
  const settings = scope === "project"
    ? settingsManager.getProjectSettings()
    : settingsManager.getGlobalSettings();
  return settings[getResourceKey(resourceType)];
};

const setSettingsEntries = (
  settingsManager: SettingsManager,
  scope: "project" | "user",
  resourceType: PiResourceType,
  entries: string[],
) => {
  if (scope === "project") {
    switch (resourceType) {
      case "extension": settingsManager.setProjectExtensionPaths(entries); return;
      case "skill": settingsManager.setProjectSkillPaths(entries); return;
      case "prompt": settingsManager.setProjectPromptTemplatePaths(entries); return;
      case "theme": settingsManager.setProjectThemePaths(entries); return;
    }
  }
  switch (resourceType) {
    case "extension": settingsManager.setExtensionPaths(entries); return;
    case "skill": settingsManager.setSkillPaths(entries); return;
    case "prompt": settingsManager.setPromptTemplatePaths(entries); return;
    case "theme": settingsManager.setThemePaths(entries); return;
  }
};

const findMatchingPackageSource = (
  item: ResolvedResource,
  settingsManager: SettingsManager,
  workspacePath: string,
  agentDir: string,
  targetScope: "project" | "user",
) => {
  const settings = targetScope === "project"
    ? settingsManager.getProjectSettings()
    : settingsManager.getGlobalSettings();
  return (settings.packages ?? []).find((source) =>
    packageSourceStringMatches(
      workspacePath,
      agentDir,
      item.metadata.source,
      getItemScope(item),
      typeof source === "string" ? source : source.source,
      targetScope,
    ));
};

const getProjectOverrideState = (
  item: ResolvedResource,
  resourceType: PiResourceType,
  settingsManager: SettingsManager,
  workspacePath: string,
  agentDir: string,
): PiResourceConfigState => {
  if (item.metadata.origin === "top-level") {
    return getOverrideStateFromEntries(
      getSettingsEntries(settingsManager, "project", resourceType) ?? [],
      getTopLevelOverridePatterns(item, workspacePath, agentDir),
      false,
    );
  }
  const source = findMatchingPackageSource(
    item,
    settingsManager,
    workspacePath,
    agentDir,
    "project",
  );
  if (typeof source !== "object") return "inherit";
  const entries = source[getResourceKey(resourceType)];
  if (entries === undefined) return "inherit";
  return getOverrideStateFromEntries(
    entries,
    new Set([getPackageResourcePattern(item)]),
    source.autoload !== false,
  );
};

const displayName = (resourceType: PiResourceType, resourcePath: string) => {
  if (resourceType === "skill" && basename(resourcePath) === "SKILL.md") {
    return basename(dirname(resourcePath));
  }
  return basename(resourcePath, extname(resourcePath));
};

const toResourceInfo = (
  item: ResolvedResource,
  resourceType: PiResourceType,
  configScope: PiResourceConfigScope,
  settingsManager: SettingsManager,
  workspacePath: string,
  agentDir: string,
  inheritedPaths: ReadonlySet<string>,
): PiResourceInfo => ({
  ...(item.metadata.baseDir ? { baseDir: item.metadata.baseDir } : {}),
  displayName: displayName(resourceType, item.path),
  effectiveEnabled: item.enabled,
  inherited: configScope === "project" &&
    (getItemScope(item) === "user" ||
      inheritedPaths.has(canonicalizePath(item.path))),
  origin: item.metadata.origin,
  path: item.path,
  resourceType,
  scope: getItemScope(item),
  source: item.metadata.source,
  state: configScope === "global"
    ? item.enabled ? "load" : "unload"
    : getProjectOverrideState(
        item,
        resourceType,
        settingsManager,
        workspacePath,
        agentDir,
      ),
});

const createManagers = (workspacePath: string) => {
  const agentDir = getAgentDir();
  const settingsManager = SettingsManager.create(workspacePath, agentDir, {
    projectTrusted: getPiProjectTrusted(workspacePath),
  });
  const globalSettingsManager = SettingsManager.create(workspacePath, agentDir, {
    projectTrusted: false,
  });
  return { agentDir, globalSettingsManager, settingsManager };
};

export const listPiResources = async (
  workspacePath: string,
): Promise<PiResources> => {
  const { agentDir, globalSettingsManager, settingsManager } =
    createManagers(workspacePath);
  const [globalResolved, projectResolved] = await Promise.all([
    new DefaultPackageManager({
      agentDir,
      cwd: workspacePath,
      settingsManager: globalSettingsManager,
    }).resolve(),
    new DefaultPackageManager({
      agentDir,
      cwd: workspacePath,
      settingsManager,
    }).resolve(),
  ]);
  const globalPathSet = (resourceType: PiResourceType) => new Set(
    getResolvedResources(globalResolved, resourceType).map((item) =>
      canonicalizePath(item.path)),
  );
  const inheritedPaths: Record<PiResourceType, ReadonlySet<string>> = {
    extension: globalPathSet("extension"),
    prompt: globalPathSet("prompt"),
    skill: globalPathSet("skill"),
    theme: globalPathSet("theme"),
  };
  const mapResources = (
    resolved: ResolvedPaths,
    configScope: PiResourceConfigScope,
  ) => RESOURCE_TYPES.flatMap((resourceType) =>
    getResolvedResources(resolved, resourceType).map((item) =>
      toResourceInfo(
        item,
        resourceType,
        configScope,
        settingsManager,
        workspacePath,
        agentDir,
        inheritedPaths[resourceType],
      )))
    .sort((left, right) =>
      RESOURCE_TYPES.indexOf(left.resourceType) -
        RESOURCE_TYPES.indexOf(right.resourceType) ||
      left.source.localeCompare(right.source) ||
      left.displayName.localeCompare(right.displayName));
  return {
    global: mapResources(globalResolved, "global"),
    project: mapResources(projectResolved, "project"),
  };
};

const setGlobalTopLevelResource = (
  item: ResolvedResource,
  resourceType: PiResourceType,
  state: Exclude<PiResourceConfigState, "inherit">,
  settingsManager: SettingsManager,
  workspacePath: string,
  agentDir: string,
) => {
  const scope = getItemScope(item);
  const baseDir = item.metadata.baseDir ??
    getTopLevelBaseDir(workspacePath, agentDir, scope);
  const pattern = relative(baseDir, item.path);
  const updated = (getSettingsEntries(settingsManager, scope, resourceType) ?? [])
    .filter((entry) => getPatternEntryTarget(entry) !== pattern);
  updated.push(`${state === "load" ? "+" : "-"}${pattern}`);
  setSettingsEntries(settingsManager, scope, resourceType, updated);
};

const setGlobalPackageResource = (
  item: ResolvedResource,
  resourceType: PiResourceType,
  state: Exclude<PiResourceConfigState, "inherit">,
  settingsManager: SettingsManager,
  workspacePath: string,
  agentDir: string,
) => {
  const scope = getItemScope(item);
  const settings = scope === "project"
    ? settingsManager.getProjectSettings()
    : settingsManager.getGlobalSettings();
  const packages = [...(settings.packages ?? [])];
  const index = packages.findIndex((source) =>
    packageSourceStringMatches(
      workspacePath,
      agentDir,
      item.metadata.source,
      scope,
      typeof source === "string" ? source : source.source,
      scope,
    ));
  if (index === -1) throw new Error("Pi resource package is not configured.");
  let source = packages[index]!;
  if (typeof source === "string") {
    source = { source };
    packages[index] = source;
  }
  const key = getResourceKey(resourceType);
  const pattern = getPackageResourcePattern(item);
  const updated = (source[key] ?? []).filter(
    (entry) => getPatternEntryTarget(entry) !== pattern,
  );
  updated.push(`${state === "load" ? "+" : "-"}${pattern}`);
  source[key] = updated;
  if (!RESOURCE_KEYS.some((resourceKey) => source[resourceKey] !== undefined)) {
    packages[index] = source.source;
  }
  if (scope === "project") settingsManager.setProjectPackages(packages);
  else settingsManager.setPackages(packages);
};

const setProjectTopLevelResource = (
  item: ResolvedResource,
  resourceType: PiResourceType,
  state: PiResourceConfigState,
  settingsManager: SettingsManager,
  workspacePath: string,
  agentDir: string,
  inherited: boolean,
) => {
  const current = getSettingsEntries(
    settingsManager,
    "project",
    resourceType,
  ) ?? [];
  const pattern = inherited
    ? item.path
    : getResourcePatternForScope(item, workspacePath, agentDir, "project");
  const patterns = getTopLevelOverridePatterns(item, workspacePath, agentDir);
  const updated = current.filter((entry) => {
    const target = getPatternEntryTarget(entry);
    if (
      (entry.startsWith("!") || entry.startsWith("+") ||
        entry.startsWith("-")) && patterns.has(target)
    ) {
      return false;
    }
    return !(state === "inherit" && inherited && target === pattern);
  });
  if (state !== "inherit") {
    if (inherited && !updated.includes(pattern)) updated.push(pattern);
    updated.push(`${state === "load" ? "+" : "-"}${pattern}`);
  }
  setSettingsEntries(settingsManager, "project", resourceType, updated);
};

const createPackageOverrideSource = (
  item: ResolvedResource,
  workspacePath: string,
  agentDir: string,
): PackageFilter => {
  const source = item.metadata.source;
  if (!isLocalPath(source)) return { source, autoload: false };
  const sourcePath = resolvePath(
    source,
    getTopLevelBaseDir(workspacePath, agentDir, getItemScope(item)),
  );
  return {
    source: relative(
      getTopLevelBaseDir(workspacePath, agentDir, "project"),
      sourcePath,
    ) || ".",
    autoload: false,
  };
};

const setProjectPackageResource = (
  item: ResolvedResource,
  resourceType: PiResourceType,
  state: PiResourceConfigState,
  settingsManager: SettingsManager,
  workspacePath: string,
  agentDir: string,
) => {
  const packages = [...(settingsManager.getProjectSettings().packages ?? [])];
  let index = packages.findIndex((source) =>
    packageSourceStringMatches(
      workspacePath,
      agentDir,
      item.metadata.source,
      getItemScope(item),
      typeof source === "string" ? source : source.source,
      "project",
    ));
  if (index === -1) {
    if (state === "inherit") return;
    packages.push(createPackageOverrideSource(item, workspacePath, agentDir));
    index = packages.length - 1;
  }
  let source = packages[index]!;
  if (typeof source === "string") {
    source = { source };
    packages[index] = source;
  }
  const key = getResourceKey(resourceType);
  const pattern = getPackageResourcePattern(item);
  const updated = (source[key] ?? []).filter(
    (entry) => getPatternEntryTarget(entry) !== pattern,
  );
  if (state !== "inherit") {
    updated.push(`${state === "load" ? "+" : "-"}${pattern}`);
  }
  source[key] = updated.length > 0 ? updated : undefined;
  if (!RESOURCE_KEYS.some((resourceKey) => source[resourceKey] !== undefined)) {
    if (source.autoload === false) packages.splice(index, 1);
    else packages[index] = source.source;
  }
  settingsManager.setProjectPackages(packages);
};

const throwSettingsError = (settingsManager: SettingsManager) => {
  const error = settingsManager.drainErrors()[0];
  if (error) throw error.error;
};

export const updatePiResource = async (
  request: PiResourceMutationRequest,
): Promise<PiResources> => {
  const { agentDir, globalSettingsManager, settingsManager } =
    createManagers(request.workspacePath);
  const manager = request.configScope === "global"
    ? globalSettingsManager
    : settingsManager;
  const resolved = await new DefaultPackageManager({
    agentDir,
    cwd: request.workspacePath,
    settingsManager: manager,
  }).resolve();
  const item = getResolvedResources(resolved, request.resourceType)
    .find((resource) => resource.path === request.path);
  if (!item) throw new Error("Pi resource is no longer available.");

  if (request.configScope === "global") {
    if (request.state === "inherit") {
      throw new Error("Global Pi resources cannot inherit configuration.");
    }
    if (item.metadata.origin === "top-level") {
      setGlobalTopLevelResource(
        item,
        request.resourceType,
        request.state,
        settingsManager,
        request.workspacePath,
        agentDir,
      );
    } else {
      setGlobalPackageResource(
        item,
        request.resourceType,
        request.state,
        settingsManager,
        request.workspacePath,
        agentDir,
      );
    }
  } else {
    const globalResolved = await new DefaultPackageManager({
      agentDir,
      cwd: request.workspacePath,
      settingsManager: globalSettingsManager,
    }).resolve();
    const inheritedPaths = new Set(
      getResolvedResources(globalResolved, request.resourceType).map((resource) =>
        canonicalizePath(resource.path)),
    );
    const inherited = getItemScope(item) === "user" ||
      inheritedPaths.has(canonicalizePath(item.path));
    if (item.metadata.origin === "top-level") {
      setProjectTopLevelResource(
        item,
        request.resourceType,
        request.state,
        settingsManager,
        request.workspacePath,
        agentDir,
        inherited,
      );
    } else {
      setProjectPackageResource(
        item,
        request.resourceType,
        request.state,
        settingsManager,
        request.workspacePath,
        agentDir,
      );
    }
  }

  await settingsManager.flush();
  throwSettingsError(settingsManager);
  return listPiResources(request.workspacePath);
};
