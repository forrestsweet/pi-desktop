import { Badge } from "@/components/assistant-ui/badge";
import { ProjectPicker } from "@/components/project-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type {
  PiPackageCatalogItem,
  PiPackageCatalogSort,
  PiPackageDetail,
  PiPackageInfo,
  PiPackageResourceType,
  PiPackageScope,
} from "@pi-desktop/contracts";
import {
  ArrowLeftIcon,
  DownloadIcon,
  ExternalLinkIcon,
  LoaderCircleIcon,
  PackageIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FC, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type CatalogTab = "browse" | "installed";
const npmName = (source: string) =>
  /^npm:((?:@[^/]+\/)?[^@]+)(?:@.+)?$/.exec(source)?.[1] ?? source;

const errorText = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

export const PiExtensionsPage: FC<{
  onAddProject: () => void;
  onProjectChange: (projectPath: string | null) => void;
  projectPath: string | null;
  projectPaths: readonly string[];
  switchingProjectPath: string | null | undefined;
  workspacePath: string;
}> = ({
  onAddProject,
  onProjectChange,
  projectPath,
  projectPaths,
  switchingProjectPath,
  workspacePath,
}) => {
  const { i18n, t } = useTranslation();
  const [tab, setTab] = useState<CatalogTab>("browse");
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [resourceType, setResourceType] = useState<PiPackageResourceType | "all">("all");
  const [sort, setSort] = useState<PiPackageCatalogSort>("relevance");
  const [installScope, setInstallScope] = useState<PiPackageScope>("user");
  const [items, setItems] = useState<readonly PiPackageCatalogItem[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  const [packages, setPackages] = useState<readonly PiPackageInfo[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<PiPackageInfo | null>(null);
  const [selectedSource, setSelectedSource] = useState<string | null>(null);
  const [detail, setDetail] = useState<PiPackageDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const detailRequestRef = useRef(0);

  const loadInstalled = useCallback(async () => {
    setPackages(await window.piDesktop.listPackages(workspacePath));
  }, [workspacePath]);

  const loadCatalog = useCallback(async (offset: number, append: boolean) => {
    const requestId = ++requestRef.current;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    try {
      const response = await window.piDesktop.searchPackages({ offset, query, resourceType, sort });
      if (requestRef.current !== requestId) return;
      setItems((current) => append ? [...current, ...response.items] : response.items);
      setNextOffset(response.nextOffset);
      setTotal(response.total);
    } catch (reason) {
      if (requestRef.current === requestId) setError(errorText(reason));
    } finally {
      if (requestRef.current === requestId) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [query, resourceType, sort]);

  useEffect(() => {
    void Promise.all([loadCatalog(0, false), loadInstalled()]).catch((reason: unknown) => {
      setError(errorText(reason));
      setLoading(false);
    });
  }, [loadCatalog, loadInstalled]);

  useEffect(() => {
    if (!selectedSource) {
      detailRequestRef.current += 1;
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    const requestId = ++detailRequestRef.current;
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    void window.piDesktop.getPackageDetail(selectedSource).then(
      (value) => { if (detailRequestRef.current === requestId) setDetail(value); },
      (reason: unknown) => { if (detailRequestRef.current === requestId) setDetailError(errorText(reason)); },
    ).finally(() => { if (detailRequestRef.current === requestId) setDetailLoading(false); });
  }, [selectedSource]);

  const installedNames = useMemo(() => {
    if (installScope === "project" && !projectPath) return new Set<string>();
    return new Set(
      (packages ?? [])
        .filter((item) => item.scope === installScope)
        .map((item) => npmName(item.source)),
    );
  }, [installScope, packages, projectPath]);
  const visiblePackages = useMemo(() => packages?.filter((item) =>
    projectPath !== null || item.scope === "user"), [packages, projectPath]);
  const numberFormatter = useMemo(() => new Intl.NumberFormat(i18n.resolvedLanguage, {
    maximumFractionDigits: 1,
    notation: "compact",
  }), [i18n.resolvedLanguage]);
  const canInstall = installScope === "user" || projectPath !== null;

  const runMutation = async (
    key: string,
    operation: () => Promise<readonly PiPackageInfo[]>,
  ) => {
    setBusyKey(key);
    setError(null);
    try {
      setPackages(await operation());
      return true;
    } catch (reason) {
      setError(errorText(reason));
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    setQuery(queryInput.trim());
  };

  const openDetail = (source: string) => {
    setError(null);
    setSelectedSource(source);
  };

  const install = async (item: PiPackageCatalogItem) => {
    const request = {
      scope: installScope,
      source: item.source,
      workspacePath,
    };
    await runMutation(`install:${request.scope}:${request.source}`, () => window.piDesktop.installPackage(request));
  };

  const remove = async () => {
    if (!pendingRemove) return;
    const request = { scope: pendingRemove.scope, source: pendingRemove.source, workspacePath };
    if (await runMutation(`remove:${request.scope}:${request.source}`, () => window.piDesktop.removePackage(request))) {
      setPendingRemove(null);
    }
  };

  if (selectedSource) {
    return (
      <PackageDetailPage
        busy={busyKey !== null}
        actionError={error}
        detail={detail}
        error={detailError}
        installed={installedNames.has(npmName(selectedSource))}
        canInstall={canInstall}
        loading={detailLoading}
        onBack={() => setSelectedSource(null)}
        onInstall={(item) => void install(item)}
        onInstallScopeChange={setInstallScope}
        installScope={installScope}
        onAddProject={onAddProject}
        onProjectChange={onProjectChange}
        projectPath={projectPath}
        projectPaths={projectPaths}
        switchingProjectPath={switchingProjectPath}
      />
    );
  }

  return (
    <main className="no-scrollbar h-full min-h-0 w-full min-w-0 overflow-x-hidden overflow-y-auto">
      <div className="mx-auto grid w-full min-w-0 max-w-5xl gap-6 px-8 py-10">
        <header className="grid gap-2">
          <h1 className="text-2xl font-semibold tracking-normal">{t("extensions.title")}</h1>
          <p className="text-muted-foreground text-sm">{t("extensions.description")}</p>
          <p className="text-muted-foreground text-sm">{t("extensions.securityWarning")}</p>
        </header>

        <div className="flex items-center justify-between gap-4 border-b">
          <div className="flex gap-5" role="tablist" aria-label={t("extensions.title")}>
            {(["browse", "installed"] as const).map((value) => (
              <button
                aria-selected={tab === value}
                className={cn("relative pb-2 text-sm text-muted-foreground", tab === value && "text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-foreground")}
                key={value}
                onClick={() => setTab(value)}
                role="tab"
                type="button"
              >
                {t(`extensions.tabs.${value}`)}
              </button>
            ))}
          </div>
          {tab === "installed" ? <span className="text-muted-foreground pb-2 text-xs tabular-nums">{visiblePackages?.length ?? 0}</span> : null}
        </div>

        {error ? <button className="border-destructive/30 bg-destructive/5 text-destructive rounded-lg border px-3 py-2 text-left text-sm" onClick={() => setError(null)} type="button">{error}</button> : null}

        {tab === "browse" ? (
          <section className="grid gap-5">
            <div className="flex flex-wrap items-center gap-2">
              <form className="relative min-w-56 flex-1" onSubmit={submitSearch}>
                <SearchIcon className="text-muted-foreground pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" />
                <Input aria-label={t("extensions.search")} className="pl-9" onChange={(event) => setQueryInput(event.target.value)} placeholder={t("extensions.search")} value={queryInput} />
              </form>
              <Select onValueChange={(value) => value && setResourceType(value as PiPackageResourceType | "all")} value={resourceType}>
                <SelectTrigger aria-label={t("extensions.filterLabel")}><SelectValue>{t(`extensions.types.${resourceType}`)}</SelectValue></SelectTrigger>
                <SelectContent align="end">
                  {(["all", "extension", "skill", "prompt", "theme"] as const).map((value) => <SelectItem key={value} value={value}>{t(`extensions.types.${value}`)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select onValueChange={(value) => value && setSort(value as PiPackageCatalogSort)} value={sort}>
                <SelectTrigger aria-label={t("extensions.sortLabel")}><SelectValue>{t(`extensions.sort.${sort}`)}</SelectValue></SelectTrigger>
                <SelectContent align="end">
                  {(["relevance", "downloads", "updated", "name"] as const).map((value) => <SelectItem key={value} value={value}>{t(`extensions.sort.${value}`)}</SelectItem>)}
                </SelectContent>
              </Select>
              <InstallScopeSelect
                onChange={setInstallScope}
                value={installScope}
              />
            </div>

            {installScope === "project" ? (
              <ProjectPicker
                onAddProject={onAddProject}
                onProjectChange={onProjectChange}
                projectPath={projectPath}
                projectPaths={projectPaths}
                switchingProjectPath={switchingProjectPath}
              />
            ) : null}

            <div className="flex items-center justify-end">
              <span className="text-muted-foreground text-xs tabular-nums">{t("extensions.results", { count: total })}</span>
            </div>

            {loading ? <Loading label={t("extensions.loading")} /> : items.length === 0 ? <Empty label={t("extensions.noResults")} /> : (
              <div className="grid gap-3 md:grid-cols-2">
                {items.map((item) => {
                  const installed = installedNames.has(item.name);
                  const installing = busyKey === `install:${installScope}:${item.source}`;
                  return (
                    <article
                      aria-label={t("extensions.openDetail", { name: item.name })}
                      className="cursor-pointer overflow-hidden rounded-xl border outline-none transition-colors hover:bg-muted/20 focus-visible:ring-2 focus-visible:ring-ring"
                      key={item.name}
                      onClick={() => openDetail(item.source)}
                      onKeyDown={(event) => {
                        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                          event.preventDefault();
                          openDetail(item.source);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                    >
                      {item.previewUrl ? <PackagePreview name={item.name} url={item.previewUrl} /> : null}
                      <div className="grid gap-3 p-4">
                        <div className="flex items-start gap-3">
                          <div className="bg-muted flex size-9 shrink-0 items-center justify-center rounded-lg"><PackageIcon className="text-muted-foreground size-4" /></div>
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate text-sm font-medium">{item.name}</h3>
                            <p className="text-muted-foreground mt-0.5 text-xs">{item.publisher ?? t("extensions.unknownPublisher")} · v{item.version}</p>
                          </div>
                          <Button disabled={installed || busyKey !== null || !canInstall} onClick={(event) => { event.stopPropagation(); void install(item); }} size="sm" title={!canInstall ? t("projectContext.selectHint") : undefined} type="button" variant={installed ? "ghost" : "default"}>
                            {installing ? <LoaderCircleIcon className="animate-spin" /> : <DownloadIcon />}
                            {t(installed ? "extensions.installed" : "extensions.install")}
                          </Button>
                        </div>
                        {item.description ? <p className="text-muted-foreground line-clamp-2 text-xs leading-relaxed">{item.description}</p> : null}
                        <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                          <span>{t("extensions.monthlyDownloads", { count: numberFormatter.format(item.monthlyDownloads) })}</span>
                          {item.resourceTypes.map((type) => <span className="rounded border px-1.5 py-0.5" key={type}>{t(`extensions.types.${type}`)}</span>)}
                          <a className="ml-auto inline-flex items-center gap-1 hover:text-foreground" href={`https://www.npmjs.com/package/${encodeURIComponent(item.name)}`} onClick={(event) => event.stopPropagation()} rel="noreferrer" target="_blank">npm <ExternalLinkIcon className="size-3" /></a>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            {nextOffset !== null && !loading ? <Button className="justify-self-center" disabled={loadingMore} onClick={() => void loadCatalog(nextOffset, true)} type="button" variant="outline">{loadingMore ? <LoaderCircleIcon className="animate-spin" /> : null}{t("extensions.loadMore")}</Button> : null}
          </section>
        ) : (
          <section className="grid gap-5">
            <ProjectPicker
              onAddProject={onAddProject}
              onProjectChange={onProjectChange}
              projectPath={projectPath}
              projectPaths={projectPaths}
              switchingProjectPath={switchingProjectPath}
            />
            <InstalledPackages
              busyKey={busyKey}
              onRemove={setPendingRemove}
              onUpdate={(item) => void runMutation(`update:${item.source}`, () => window.piDesktop.updatePackage({ source: item.source, workspacePath }))}
              packages={visiblePackages ?? null}
            />
          </section>
        )}
      </div>

      <Dialog open={pendingRemove !== null} onOpenChange={(open) => { if (!open && busyKey === null) setPendingRemove(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("extensions.removeTitle")}</DialogTitle>
            <DialogDescription>{t("extensions.removeDescription", { name: pendingRemove ? npmName(pendingRemove.source) : "" })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button disabled={busyKey !== null} onClick={() => setPendingRemove(null)} type="button" variant="outline">{t("common.cancel")}</Button>
            <Button disabled={busyKey !== null} onClick={() => void remove()} type="button" variant="destructive">{busyKey?.startsWith("remove:") ? <LoaderCircleIcon className="animate-spin" /> : <Trash2Icon />}{t("extensions.remove")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
};

const InstalledPackages: FC<{
  busyKey: string | null;
  onRemove: (item: PiPackageInfo) => void;
  onUpdate: (item: PiPackageInfo) => void;
  packages: readonly PiPackageInfo[] | null;
}> = ({ busyKey, onRemove, onUpdate, packages }) => {
  const { t } = useTranslation();
  if (packages === null) return <Loading label={t("extensions.loadingInstalled")} />;
  if (packages.length === 0) return <Empty label={t("extensions.noInstalled")} />;
  return <div className="grid gap-5">{(["user", "project"] as const).map((scope) => {
    const scopedPackages = packages.filter((item) => item.scope === scope);
    if (scopedPackages.length === 0) return null;
    return <section className="grid gap-2" key={scope}>
      <div className="flex items-center gap-2 px-1">
        <h2 className="text-sm font-medium">{t(`extensions.groups.${scope}`)}</h2>
        <Badge size="sm" variant="muted">{scopedPackages.length}</Badge>
      </div>
      <div className="divide-y overflow-hidden rounded-xl border">{scopedPackages.map((item) => {
        const key = `${item.scope}:${item.source}`;
        return <div className="flex items-center gap-3 px-4 py-3" key={key}>
          <PackageIcon className="text-muted-foreground size-4 shrink-0" />
          <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{npmName(item.source)}</div><div className="text-muted-foreground mt-0.5 truncate text-xs" title={item.installedPath}>{item.installedPath ?? item.source}{item.filtered ? ` · ${t("extensions.filtered")}` : ""}</div></div>
          {item.updateAvailable ? <span className="text-muted-foreground text-xs">{t("extensions.updateAvailable")}</span> : null}
          <Button aria-label={t("extensions.update")} disabled={busyKey !== null} onClick={() => onUpdate(item)} size="icon-sm" title={t("extensions.update")} type="button" variant="ghost">{busyKey === `update:${item.source}` ? <LoaderCircleIcon className="animate-spin" /> : <RefreshCwIcon />}</Button>
          <Button aria-label={t("extensions.remove")} className="text-destructive hover:text-destructive" disabled={busyKey !== null} onClick={() => onRemove(item)} size="icon-sm" title={t("extensions.remove")} type="button" variant="ghost"><Trash2Icon /></Button>
        </div>;
      })}</div>
    </section>;
  })}</div>;
};

const InstallScopeSelect: FC<{
  onChange: (scope: PiPackageScope) => void;
  value: PiPackageScope;
}> = ({ onChange, value }) => {
  const { t } = useTranslation();
  return <Select onValueChange={(next) => next && onChange(next as PiPackageScope)} value={value}>
    <SelectTrigger
      aria-label={t("extensions.installScopeLabel")}
      size="sm"
    >
      <SelectValue>
        {t(`extensions.scopes.${value}`)}
      </SelectValue>
    </SelectTrigger>
    <SelectContent align="end">
      <SelectItem value="user">{t("extensions.scopes.user")}</SelectItem>
      <SelectItem value="project">{t("extensions.scopes.project")}</SelectItem>
    </SelectContent>
  </Select>;
};

const PackagePreview: FC<{ name: string; url: string }> = ({ name, url }) => {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <img alt="" aria-label={name} className="bg-muted aspect-[16/7] w-full object-cover" loading="lazy" onError={() => setFailed(true)} referrerPolicy="no-referrer" src={url} />;
};

const PackageDetailPage: FC<{
  actionError: string | null;
  busy: boolean;
  canInstall: boolean;
  detail: PiPackageDetail | null;
  error: string | null;
  installed: boolean;
  installScope: PiPackageScope;
  loading: boolean;
  onBack: () => void;
  onInstall: (item: PiPackageCatalogItem) => void;
  onInstallScopeChange: (scope: PiPackageScope) => void;
  onAddProject: () => void;
  onProjectChange: (projectPath: string | null) => void;
  projectPath: string | null;
  projectPaths: readonly string[];
  switchingProjectPath: string | null | undefined;
}> = ({ actionError, busy, canInstall, detail, error, installed, installScope, loading, onAddProject, onBack, onInstall, onInstallScopeChange, onProjectChange, projectPath, projectPaths, switchingProjectPath }) => {
  const { i18n, t } = useTranslation();
  const downloads = useMemo(() => new Intl.NumberFormat(i18n.resolvedLanguage, {
    maximumFractionDigits: 1,
    notation: "compact",
  }), [i18n.resolvedLanguage]);
  const date = detail ? new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium" }).format(new Date(detail.publishedAt)) : "";
  return <main className="no-scrollbar h-full min-h-0 w-full min-w-0 overflow-x-hidden overflow-y-auto">
    <div className="mx-auto grid w-full min-w-0 max-w-4xl gap-6 px-8 py-10">
      <Button className="w-fit" onClick={onBack} size="sm" type="button" variant="ghost"><ArrowLeftIcon />{t("common.back")}</Button>
      {loading ? <Loading label={t("extensions.loadingDetail")} /> : error ? <div className="border-destructive/30 bg-destructive/5 text-destructive rounded-lg border px-3 py-2 text-sm">{error}</div> : detail ? <>
        {actionError ? <div className="border-destructive/30 bg-destructive/5 text-destructive rounded-lg border px-3 py-2 text-sm">{actionError}</div> : null}
        {detail.previewUrl ? <div className="overflow-hidden rounded-xl border"><PackagePreview name={detail.name} url={detail.previewUrl} /></div> : null}
        <header className="flex items-start gap-4">
          <div className="bg-muted flex size-11 shrink-0 items-center justify-center rounded-xl"><PackageIcon className="text-muted-foreground size-5" /></div>
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-2xl font-semibold">{detail.name}</h1>
            <p className="text-muted-foreground mt-1 text-sm">{detail.description}</p>
          </div>
          <div className="flex items-center gap-2">
            <InstallScopeSelect
              onChange={onInstallScopeChange}
              value={installScope}
            />
            <Button disabled={installed || busy || !canInstall} onClick={() => onInstall(detail)} title={!canInstall ? t("projectContext.selectHint") : undefined} type="button" variant={installed ? "ghost" : "default"}>{busy ? <LoaderCircleIcon className="animate-spin" /> : <DownloadIcon />}{t(installed ? "extensions.installed" : "extensions.install")}</Button>
          </div>
        </header>
        {installScope === "project" ? (
          <ProjectPicker
            onAddProject={onAddProject}
            onProjectChange={onProjectChange}
            projectPath={projectPath}
            projectPaths={projectPaths}
            switchingProjectPath={switchingProjectPath}
          />
        ) : null}
        <div className="grid gap-3 rounded-xl border p-4 text-sm sm:grid-cols-2">
          <DetailValue label={t("extensions.detail.version")} value={detail.version} />
          <DetailValue label={t("extensions.detail.author")} value={detail.author ?? detail.publisher ?? t("extensions.unknownPublisher")} />
          <DetailValue label={t("extensions.detail.updated")} value={date} />
          <DetailValue label={t("extensions.detail.downloads")} value={t("extensions.detail.downloadValue", { weekly: downloads.format(detail.weeklyDownloads), monthly: downloads.format(detail.monthlyDownloads) })} />
          <DetailValue label={t("extensions.detail.dependencies")} value={String(detail.dependencyCount + detail.peerDependencyCount)} />
          <DetailValue label={t("extensions.detail.size")} value={detail.size === undefined ? "—" : formatBytes(detail.size)} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {detail.resourceTypes.map((type) => <span className="rounded border px-2 py-1 text-xs" key={type}>{t(`extensions.types.${type}`)}</span>)}
          {detail.license ? <span className="text-muted-foreground text-xs">{detail.license}</span> : null}
          <div className="ml-auto flex gap-2">
            {detail.repository ? <Button render={<a href={detail.repository} rel="noreferrer" target="_blank" />} size="sm" variant="outline">{t("extensions.detail.repository")}<ExternalLinkIcon /></Button> : null}
            <Button render={<a href={`https://www.npmjs.com/package/${encodeURIComponent(detail.name)}`} rel="noreferrer" target="_blank" />} size="sm" variant="outline">npm<ExternalLinkIcon /></Button>
          </div>
        </div>
        {detail.readme ? <section className="grid gap-3 border-t pt-6"><h2 className="text-lg font-semibold">README</h2><div className="aui-md"><ReactMarkdown components={{ a: ({ children, ...props }) => <a {...props} rel="noreferrer" target="_blank">{children}</a> }} remarkPlugins={[remarkGfm]}>{detail.readme}</ReactMarkdown></div></section> : null}
      </> : null}
    </div>
  </main>;
};

const DetailValue: FC<{ label: string; value: string }> = ({ label, value }) => <div className="grid gap-1"><span className="text-muted-foreground text-xs">{label}</span><span className="break-words">{value}</span></div>;

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const Loading: FC<{ label: string }> = ({ label }) => <div className="text-muted-foreground flex min-h-48 items-center justify-center gap-2 text-sm"><LoaderCircleIcon className="size-4 animate-spin" />{label}</div>;
const Empty: FC<{ label: string }> = ({ label }) => <div className="text-muted-foreground flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border text-sm"><PackageIcon className="size-6" />{label}</div>;
