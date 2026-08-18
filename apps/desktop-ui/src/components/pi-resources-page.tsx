import { Badge } from "@/components/assistant-ui/badge";
import { ProjectPicker } from "@/components/project-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type {
  PiResourceConfigScope,
  PiResourceConfigState,
  PiResourceInfo,
  PiResources,
  PiResourceType,
} from "@pi-desktop/contracts";
import { LoaderCircleIcon, PlusIcon, RefreshCwIcon, SearchIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FC } from "react";
import { useTranslation } from "react-i18next";

const RESOURCE_TYPES = ["skill", "extension", "prompt", "theme"] as const;
const RESOURCE_SCOPES = ["global", "project"] as const;

export type PiResourcesSource = {
  import?: (resourceType: PiResourceType) => Promise<void>;
  list: (workspacePath: string) => Promise<PiResources>;
  reload?: () => Promise<void>;
  resourceTypes?: readonly PiResourceType[];
  scopes?: readonly PiResourceConfigScope[];
  subscribe?: (listener: () => void) => () => void;
  update?: (
    resource: PiResourceInfo,
    state: PiResourceConfigState,
    configScope: PiResourceConfigScope,
    workspacePath: string,
  ) => Promise<PiResources>;
};

const errorText = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

const resourceKey = (resource: PiResourceInfo) =>
  `${resource.resourceType}:${resource.origin}:${resource.scope}:${resource.source}:${resource.path}`;

const groupKey = (resource: PiResourceInfo) =>
  `${resource.resourceType}:${resource.origin}:${resource.scope}:${resource.source}:${resource.baseDir ?? ""}`;

const groupResources = (resources: readonly PiResourceInfo[]) => {
  const groups = new Map<string, PiResourceInfo[]>();
  for (const resource of resources) {
    const key = groupKey(resource);
    const group = groups.get(key);
    if (group) group.push(resource);
    else groups.set(key, [resource]);
  }
  return [...groups.values()];
};

export const PiResourcesPage: FC<{
  onAddProject?: () => void;
  onProjectChange?: (projectPath: string | null) => void;
  projectPath?: string | null;
  projectPaths?: readonly string[];
  switchingProjectPath?: string | null;
  source?: PiResourcesSource;
  workspacePath: string;
}> = ({
  onAddProject = () => undefined,
  onProjectChange = () => undefined,
  projectPath = null,
  projectPaths = [],
  switchingProjectPath,
  source,
  workspacePath,
}) => {
  const { t } = useTranslation();
  const [resourceType, setResourceType] = useState<PiResourceType>("skill");
  const [scope, setScope] = useState<PiResourceConfigScope>("global");
  const [resources, setResources] = useState<PiResources | null>(null);
  const [query, setQuery] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resourceTypes = source?.resourceTypes ?? RESOURCE_TYPES;
  const scopes = source?.scopes ?? RESOURCE_SCOPES;

  useEffect(() => {
    if (!resourceTypes.includes(resourceType)) {
      setResourceType(resourceTypes[0] ?? "skill");
    }
  }, [resourceType, resourceTypes]);

  useEffect(() => {
    if (!scopes.includes(scope)) setScope(scopes[0] ?? "global");
  }, [scope, scopes]);

  const loadResources = useCallback(async () => {
    const value = await (source?.list(workspacePath) ?? window.piDesktop.listResources(workspacePath));
    setResources(value);
  }, [source, workspacePath]);

  useEffect(() => {
    let active = true;
    setResources(null);
    setError(null);
    void (source?.list(workspacePath) ?? window.piDesktop.listResources(workspacePath)).then(
      (value) => { if (active) setResources(value); },
      (reason: unknown) => { if (active) setError(errorText(reason)); },
    );
    return () => { active = false; };
  }, [source, workspacePath]);

  useEffect(() => source?.subscribe?.(() => {
    void loadResources().catch((reason: unknown) => setError(errorText(reason)));
  }), [loadResources, source]);

  const resourcesForType = useMemo(() => {
    if (scope === "project" && !projectPath) return [];
    return (resources?.[scope] ?? []).filter(
      (resource) => resource.resourceType === resourceType,
    );
  }, [projectPath, resourceType, resources, scope]);

  const visibleResources = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return resourcesForType;
    return resourcesForType.filter((resource) =>
      resource.displayName.toLowerCase().includes(normalizedQuery) ||
      resource.path.toLowerCase().includes(normalizedQuery) ||
      resource.source.toLowerCase().includes(normalizedQuery));
  }, [query, resourcesForType]);
  const groups = useMemo(
    () => groupResources(visibleResources),
    [visibleResources],
  );

  const update = async (
    resource: PiResourceInfo,
    state: PiResourceConfigState,
  ) => {
    setBusyKey(resourceKey(resource));
    setError(null);
    try {
      setResources(source?.update
        ? await source.update(resource, state, scope, workspacePath)
        : await window.piDesktop.updateResource({
            configScope: scope,
            path: resource.path,
            resourceType: resource.resourceType,
            state,
            workspacePath,
          }));
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusyKey(null);
    }
  };

  const reload = async () => {
    setReloading(true);
    setError(null);
    try {
      if (source?.import) await source.import(resourceType);
      else if (source?.reload) await source.reload();
      else await window.piDesktop.reloadResources();
      await loadResources();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setReloading(false);
    }
  };

  return (
    <main className="no-scrollbar h-full min-h-0 w-full min-w-0 overflow-x-hidden overflow-y-auto">
      <div className="mx-auto grid w-full min-w-0 max-w-5xl gap-6 px-8 py-10">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-normal">
            {t("resources.title")}
          </h1>
          <Button
            disabled={reloading}
            onClick={() => void reload()}
            type="button"
            variant="outline"
          >
            {reloading ? (
              <LoaderCircleIcon className="animate-spin" />
            ) : source?.import ? (
              <PlusIcon />
            ) : (
              <RefreshCwIcon />
            )}
            {source?.import
              ? t(resourceType === "skill" ? "web.importSkills" : "web.importTemplates")
              : t("resources.reload")}
          </Button>
        </header>

        <div
          aria-label={t("resources.typeLabel")}
          className="grid overflow-hidden rounded-lg border"
          role="tablist"
          style={{ gridTemplateColumns: `repeat(${resourceTypes.length}, minmax(0, 1fr))` }}
        >
          {resourceTypes.map((value) => (
            <button
              aria-selected={resourceType === value}
              className={cn(
                "border-r px-3 py-2 text-sm text-muted-foreground last:border-r-0",
                resourceType === value && "bg-muted text-foreground",
              )}
              key={value}
              onClick={() => setResourceType(value)}
              role="tab"
              type="button"
            >
              {t(`resources.types.${value}`)}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-4 border-b">
          <div
            aria-label={t("resources.scopeLabel")}
            className="flex gap-5"
            role="tablist"
          >
            {scopes.map((value) => (
              <button
                aria-selected={scope === value}
                className={cn(
                  "relative pb-2 text-sm text-muted-foreground",
                  scope === value &&
                    "text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-foreground",
                )}
                key={value}
                onClick={() => setScope(value)}
                role="tab"
                type="button"
              >
                {t(`resources.scopes.${value}`)}
              </button>
            ))}
          </div>
          <span className="text-muted-foreground pb-2 text-xs tabular-nums">
            {t("resources.count", { count: resourcesForType.length })}
          </span>
        </div>

        {scope === "project" ? (
          <ProjectPicker
            onAddProject={onAddProject}
            onProjectChange={onProjectChange}
            projectPath={projectPath}
            projectPaths={projectPaths}
            switchingProjectPath={switchingProjectPath}
          />
        ) : null}

        {scope === "project" && !projectPath ? (
          <div className="text-muted-foreground rounded-xl border border-dashed px-4 py-10 text-center text-sm">
            {t("projectContext.selectHint")}
          </div>
        ) : (
          <>
            <div className="relative">
              <SearchIcon className="text-muted-foreground pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" />
              <Input
                aria-label={t("resources.search", {
                  type: t(`resources.types.${resourceType}`),
                })}
                className="pl-9"
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("resources.search", {
                  type: t(`resources.types.${resourceType}`),
                })}
                value={query}
              />
            </div>

            {error ? (
              <button
                className="border-destructive/30 bg-destructive/5 text-destructive rounded-lg border px-3 py-2 text-left text-sm"
                onClick={() => setError(null)}
                type="button"
              >
                {error}
              </button>
            ) : null}

            {!resources ? (
              <div className="text-muted-foreground flex items-center gap-2 py-8 text-sm">
                <LoaderCircleIcon className="size-4 animate-spin" />
                {t("resources.loading")}
              </div>
            ) : groups.length === 0 ? (
              <div className="text-muted-foreground rounded-xl border border-dashed px-4 py-10 text-center text-sm">
                {query.trim()
                  ? t("resources.noResults")
                  : t("resources.empty", {
                      type: t(`resources.types.${resourceType}`).toLowerCase(),
                    })}
              </div>
            ) : (
              <div className="grid gap-5">
                {groups.map((group) => {
                  const first = group[0]!;
                  return (
                    <section className="grid gap-2" key={groupKey(first)}>
                      <div className="flex min-w-0 items-center gap-2 px-1">
                        <h2 className="min-w-0 truncate text-sm font-medium">
                          {first.origin === "package"
                            ? first.source
                            : t(first.source === "auto"
                              ? `resources.sources.${first.scope}`
                              : "resources.sources.settings")}
                        </h2>
                        <Badge size="sm" variant="muted">
                          {t(`resources.locations.${first.scope}`)}
                        </Badge>
                      </div>
                      <div className="divide-y overflow-hidden rounded-xl border">
                        {group.map((resource) => (
                          <ResourceRow
                            busy={busyKey === resourceKey(resource)}
                            configScope={scope}
                            key={resourceKey(resource)}
                            onChange={(state) => void update(resource, state)}
                            readOnly={!source?.update && Boolean(source)}
                            resource={resource}
                          />
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
};

const ResourceRow: FC<{
  busy: boolean;
  configScope: PiResourceConfigScope;
  onChange: (state: PiResourceConfigState) => void;
  readOnly?: boolean;
  resource: PiResourceInfo;
}> = ({ busy, configScope, onChange, readOnly = false, resource }) => {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-16 items-center gap-4 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="truncate text-sm font-medium">
            {resource.displayName}
          </h3>
          {configScope === "project" && resource.inherited ? (
            <Badge size="sm" variant="outline">
              {t("resources.inherited")}
            </Badge>
          ) : null}
        </div>
        <p
          className="text-muted-foreground mt-1 truncate text-xs"
          title={resource.path}
        >
          {resource.path}
        </p>
      </div>
      {busy ? (
        <LoaderCircleIcon className="text-muted-foreground size-4 animate-spin" />
      ) : null}
      {readOnly ? null : configScope === "global" ? (
        <Switch
          aria-label={t("resources.toggle", { name: resource.displayName })}
          checked={resource.state === "load"}
          disabled={busy}
          onCheckedChange={(checked) => onChange(checked ? "load" : "unload")}
        />
      ) : (
        <Select
          disabled={busy}
          onValueChange={(value) => {
            if (value) onChange(value as PiResourceConfigState);
          }}
          value={resource.state}
        >
          <SelectTrigger
            aria-label={t("resources.override", { name: resource.displayName })}
            size="sm"
          >
            <SelectValue>{t(`resources.states.${resource.state}`)}</SelectValue>
          </SelectTrigger>
          <SelectContent align="end">
            {(["inherit", "load", "unload"] as const).map((state) => (
              <SelectItem key={state} value={state}>
                {t(`resources.states.${state}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
};
