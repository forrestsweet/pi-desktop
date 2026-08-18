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
import { cn } from "@/lib/utils";
import { projectPiThreadTitleFromParts } from "@/lib/pi-directive";
import { getWorkspaceName } from "@/lib/workspace";
import {
  projectRuntimeThreadRows,
  type RuntimeThreadRow,
} from "@/lib/thread-list-runtime";
import {
  ThreadListItemByIndexProvider,
  ThreadListItemPrimitive,
  ThreadListPrimitive,
  useAui,
  useAuiState,
} from "@assistant-ui/react";
import type { PiClient, PiThreadMetadata } from "@assistant-ui/react-pi";
import type { PiDesktopBootstrap } from "@pi-desktop/contracts";
import {
  CheckIcon,
  ArchiveRestoreIcon,
  BookOpenIcon,
  ChevronDownIcon,
  FolderIcon,
  FolderOpenIcon,
  LoaderCircleIcon,
  PackageIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  SettingsIcon,
  SquarePenIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";

const primaryActionClass =
  "pi-window-no-drag text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground h-8 w-full justify-start gap-2.5 rounded-md px-2 text-sm font-medium leading-5";

const activeItemClass =
  "data-active:bg-[color-mix(in_oklch,var(--sidebar-accent),var(--sidebar-foreground)_5%)]";

const inactiveThreadItemClass =
  "data-active:bg-transparent data-active:hover:bg-sidebar-accent";

const sidebarIconButtonClass =
  "text-muted-foreground hover:text-muted-foreground [&_svg]:size-4 [&_svg]:stroke-2";

const SidebarPrimaryIcon: FC<{ children: ReactNode }> = ({ children }) => (
  <span className="text-muted-foreground flex size-4 shrink-0 items-center justify-center [&_svg]:size-4 [&_svg]:stroke-2">
    {children}
  </span>
);

type WorkspaceGroup = {
  key: string;
  label: string;
  selection: string | null;
  threads: readonly PiThreadMetadata[];
  workspacePath: string;
};

type CatalogThread = {
  metadata: PiThreadMetadata;
  selection: string | null;
  workspacePath: string;
};

const errorText = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

export const ThreadList: FC<{
  activeView: "chat" | "extensions" | "resources";
  bootstrap: PiDesktopBootstrap;
  client: PiClient;
  expandedProjectPaths: ReadonlySet<string>;
  onChooseWorkspace: () => void;
  onError: (message: string) => void;
  onExpandedProjectPathsChange: (paths: ReadonlySet<string>) => void;
  onOpenChat: () => void;
  onOpenExtensions: () => void;
  onOpenSettings: () => void;
  onOpenResources: () => void;
  onImportSession?: () => void;
  onPinnedChange: (threadId: string, pinned: boolean) => void;
  onSelectWorkspace: (
    workspacePath: string | null,
    threadId?: string,
  ) => void;
  switchingWorkspacePath: string | null | undefined;
  showArchived?: boolean;
  showExtensions?: boolean;
  showPin?: boolean;
}> = ({
  activeView,
  bootstrap,
  client,
  expandedProjectPaths,
  onChooseWorkspace,
  onError,
  onExpandedProjectPathsChange,
  onOpenChat,
  onOpenExtensions,
  onOpenSettings,
  onOpenResources,
  onImportSession,
  onPinnedChange,
  onSelectWorkspace,
  switchingWorkspacePath,
  showArchived = false,
  showExtensions = true,
  showPin = true,
}) => {
  const { t } = useTranslation();
  const aui = useAui();
  const runtimeThreadRowsKey = useAuiState((state) =>
    JSON.stringify(
      projectRuntimeThreadRows(
        state.threads.threadIds,
        state.threads.threadItems,
      ),
    ),
  );
  const runtimeThreadRows = useMemo(
    () => JSON.parse(runtimeThreadRowsKey) as RuntimeThreadRow[],
    [runtimeThreadRowsKey],
  );
  const settledRuntimeThreadIdsKey = useMemo(
    () => runtimeThreadRows
      .flatMap((thread) => thread.catalogId ?? [])
      .join("\u0000"),
    [runtimeThreadRows],
  );
  const [catalogs, setCatalogs] = useState<
    Readonly<Record<string, readonly PiThreadMetadata[]>>
  >({});
  const [catalogRevision, setCatalogRevision] = useState(0);

  const workspacePaths = useMemo(
    () => [
      ...new Set([
        bootstrap.defaultWorkspacePath,
        ...bootstrap.recentWorkspacePaths,
      ]),
    ],
    [bootstrap.defaultWorkspacePath, bootstrap.recentWorkspacePaths],
  );
  useEffect(() => {
    let current = true;
    void Promise.all(
      workspacePaths.map(async (workspacePath) => [
        workspacePath,
        await client.listThreads({ workspacePath }),
      ] as const),
    ).then(
      (entries) => {
        if (current) setCatalogs(Object.fromEntries(entries));
      },
      (reason: unknown) => {
        if (current) onError(errorText(reason));
      },
    );
    return () => {
      current = false;
    };
  }, [catalogRevision, client, onError, settledRuntimeThreadIdsKey, workspacePaths]);

  const groups = useMemo<WorkspaceGroup[]>(() => {
    const result: WorkspaceGroup[] = [];
    for (const workspacePath of bootstrap.recentWorkspacePaths) {
      result.push({
        key: workspacePath,
        label: getWorkspaceName(workspacePath),
        selection: workspacePath,
        threads: catalogs[workspacePath] ?? [],
        workspacePath,
      });
    }
    return result;
  }, [bootstrap, catalogs]);

  const noProjectThreads = useMemo(
    () => catalogs[bootstrap.defaultWorkspacePath] ?? [],
    [bootstrap.defaultWorkspacePath, catalogs],
  );
  const catalogByThreadId = useMemo(() => {
    const result = new Map<string, CatalogThread>();
    for (const metadata of noProjectThreads) {
      result.set(metadata.id, {
        metadata,
        selection: null,
        workspacePath: bootstrap.defaultWorkspacePath,
      });
    }
    for (const group of groups) {
      for (const metadata of group.threads) {
        if (result.has(metadata.id)) continue;
        result.set(metadata.id, {
          metadata,
          selection: group.selection,
          workspacePath: group.workspacePath,
        });
      }
    }
    return result;
  }, [bootstrap.defaultWorkspacePath, groups, noProjectThreads]);

  const pinnedThreads = showPin ? bootstrap.pinnedThreadIds.flatMap((threadId) => {
    const thread = catalogByThreadId.get(threadId);
    return thread ? [thread] : [];
  }) : [];
  const pinnedThreadIds = new Set(showPin ? bootstrap.pinnedThreadIds : []);
  const recentThreads = noProjectThreads.filter(
    (metadata) => !pinnedThreadIds.has(metadata.id),
  );
  const runtimeThreadIndexByCatalogId = useMemo(
    () => new Map(
      runtimeThreadRows.flatMap((thread) =>
        thread.catalogId ? [[thread.catalogId, thread.index] as const] : []),
    ),
    [runtimeThreadRows],
  );
  const runtimeOnlyThreads = useMemo(
    () => runtimeThreadRows.filter(
      (thread) => !thread.catalogId || !catalogByThreadId.has(thread.catalogId),
    ),
    [catalogByThreadId, runtimeThreadRows],
  );
  const hasOptimisticThread = runtimeThreadRows.some(
    (thread) => !thread.catalogId,
  );
  const defaultWorkspaceRuntimeOnlyThreads =
    bootstrap.effectiveWorkspacePath === bootstrap.defaultWorkspacePath
      ? runtimeOnlyThreads
      : [];

  useEffect(() => {
    const workspacePath = bootstrap.effectiveWorkspacePath;
    if (
      !hasOptimisticThread ||
      workspacePath === bootstrap.defaultWorkspacePath ||
      expandedProjectPaths.has(workspacePath)
    ) {
      return;
    }
    const next = new Set(expandedProjectPaths);
    next.add(workspacePath);
    onExpandedProjectPathsChange(next);
  }, [
    bootstrap.defaultWorkspacePath,
    bootstrap.effectiveWorkspacePath,
    expandedProjectPaths,
    hasOptimisticThread,
    onExpandedProjectPathsChange,
  ]);

  const startNewChat = (workspacePath: string | null) => {
    onOpenChat();
    if (workspacePath === bootstrap.workspacePath) {
      void aui.threads.switchToNewThread();
      return;
    }
    onSelectWorkspace(workspacePath);
  };

  const openThread = (thread: CatalogThread) => {
    onOpenChat();
    if (thread.workspacePath === bootstrap.effectiveWorkspacePath) {
      void aui.threads.switchToThread(thread.metadata.id);
      return;
    }
    onSelectWorkspace(thread.selection, thread.metadata.id);
  };

  const mutateCatalog = async (mutation: () => Promise<void>) => {
    try {
      await mutation();
      setCatalogRevision((value) => value + 1);
    } catch (reason) {
      onError(errorText(reason));
    }
  };

  const renderThread = (thread: CatalogThread, nested: boolean) => {
    const runtimeIndex = thread.workspacePath === bootstrap.effectiveWorkspacePath
      ? runtimeThreadIndexByCatalogId.get(thread.metadata.id) ?? -1
      : -1;
    const pinned = pinnedThreadIds.has(thread.metadata.id);
    if (runtimeIndex >= 0) {
      return (
        <ThreadListItemByIndexProvider
          archived={false}
          index={runtimeIndex}
          key={thread.metadata.id}
        >
          <ThreadListItem
            active={activeView === "chat"}
            fallbackTitle={thread.metadata.title}
            nested={nested}
            onMutated={() => setCatalogRevision((value) => value + 1)}
            onOpen={onOpenChat}
            onPinnedChange={onPinnedChange}
            pinned={pinned}
            showPin={showPin}
          />
        </ThreadListItemByIndexProvider>
      );
    }
    return (
      <CatalogThreadItem
        key={thread.metadata.id}
        metadata={thread.metadata}
        nested={nested}
        onDelete={() => mutateCatalog(async () => {
          await client.deleteThread(thread.metadata.id);
          if (pinned) onPinnedChange(thread.metadata.id, false);
        })}
        onOpen={() => openThread(thread)}
        onPinnedChange={(nextPinned) =>
          onPinnedChange(thread.metadata.id, nextPinned)}
        onRename={(title) => mutateCatalog(() =>
          client.renameThread(thread.metadata.id, title))}
        pinned={pinned}
        showPin={showPin}
      />
    );
  };

  const renderRuntimeThread = (thread: RuntimeThreadRow, nested: boolean) => (
    <ThreadListItemByIndexProvider
      archived={false}
      index={thread.index}
      key={thread.runtimeId}
    >
      <ThreadListItem
        active={activeView === "chat"}
        nested={nested}
        onMutated={() => setCatalogRevision((value) => value + 1)}
        onOpen={onOpenChat}
        onPinnedChange={onPinnedChange}
        pinned={false}
        showPin={showPin}
      />
    </ThreadListItemByIndexProvider>
  );

  return (
    <ThreadListPrimitive.Root className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden">
      <div className="pi-window-drag flex shrink-0 flex-col gap-1 px-2 pb-1 pt-12">
        <ThreadListPrimitive.New
          {...(activeView === "chat"
            ? {}
            : { "aria-current": undefined, "data-active": undefined })}
          onClick={onOpenChat}
          render={
            <Button
              className={cn(
                primaryActionClass,
                activeView === "chat"
                  ? activeItemClass
                  : inactiveThreadItemClass,
              )}
              type="button"
              variant="ghost"
            />
          }
        >
          <SidebarPrimaryIcon><SquarePenIcon /></SidebarPrimaryIcon>
          <span className="whitespace-nowrap leading-5">{t("threadList.new")}</span>
        </ThreadListPrimitive.New>
        <Button
          className={cn(primaryActionClass, activeItemClass)}
          data-active={activeView === "resources" ? "true" : undefined}
          onClick={onOpenResources}
          type="button"
          variant="ghost"
        >
          <SidebarPrimaryIcon><BookOpenIcon /></SidebarPrimaryIcon>
          <span className="whitespace-nowrap leading-5">{t("threadList.resources")}</span>
        </Button>
        {showExtensions ? (
          <Button
            className={cn(primaryActionClass, activeItemClass)}
            data-active={activeView === "extensions" ? "true" : undefined}
            onClick={onOpenExtensions}
            type="button"
            variant="ghost"
          >
            <SidebarPrimaryIcon><PackageIcon /></SidebarPrimaryIcon>
            <span className="whitespace-nowrap leading-5">{t("threadList.packages")}</span>
          </Button>
        ) : null}
        {onImportSession ? (
          <Button
            className={primaryActionClass}
            onClick={onImportSession}
            type="button"
            variant="ghost"
          >
            <SidebarPrimaryIcon><UploadIcon /></SidebarPrimaryIcon>
            <span className="whitespace-nowrap leading-5">{t("sessionActions.importJsonl")}</span>
          </Button>
        ) : null}
      </div>

      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col px-2 pb-2">
        <div className="no-scrollbar min-h-0 w-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
          {pinnedThreads.length > 0 ? (
            <SidebarSection label={t("threadList.pinned")}>
              <div className="flex flex-col">
                {pinnedThreads.map((thread) => renderThread(thread, false))}
              </div>
            </SidebarSection>
          ) : null}

          <SidebarSection
            action={
              <Button
                aria-label={t("workspace.add")}
                className={sidebarIconButtonClass}
                onClick={onChooseWorkspace}
                size="icon-xs"
                title={t("workspace.add")}
                type="button"
                variant="ghost"
              >
                <PlusIcon />
              </Button>
            }
            label={t("workspace.projects")}
          >
            <div className="flex flex-col">
              {groups.map((group) => {
                const expanded = expandedProjectPaths.has(group.key);
                const switching = group.selection === switchingWorkspacePath;
                const visibleThreads = group.threads.filter(
                  (thread) => !pinnedThreadIds.has(thread.id),
                );
                const optimisticThreads =
                  group.workspacePath === bootstrap.effectiveWorkspacePath
                    ? runtimeOnlyThreads
                    : [];
                return (
                  <div key={group.key}>
                    <div className="group/project relative flex">
                      <Button
                        aria-expanded={expanded}
                        className="h-8 w-full justify-start gap-2 rounded-md px-2 pr-8 text-sm aria-expanded:bg-transparent aria-expanded:text-inherit aria-expanded:hover:bg-muted dark:aria-expanded:bg-transparent dark:aria-expanded:hover:bg-muted/50"
                        disabled={switchingWorkspacePath !== undefined}
                        onClick={() => {
                          const next = new Set(expandedProjectPaths);
                          if (next.has(group.key)) next.delete(group.key);
                          else next.add(group.key);
                          onExpandedProjectPathsChange(next);
                        }}
                        title={group.workspacePath}
                        type="button"
                        variant="ghost"
                      >
                        <SidebarPrimaryIcon>
                          {switching ? (
                            <LoaderCircleIcon className="animate-spin" />
                          ) : expanded ? (
                            <FolderOpenIcon />
                          ) : (
                            <FolderIcon />
                          )}
                        </SidebarPrimaryIcon>
                        <span className="min-w-0 truncate">{group.label}</span>
                      </Button>
                      <Button
                        aria-label={t("workspace.newChatIn", { project: group.label })}
                        className={cn(
                          sidebarIconButtonClass,
                          "absolute right-0.5 top-1 opacity-0 transition-opacity group-hover/project:opacity-100 focus-visible:opacity-100",
                        )}
                        disabled={switchingWorkspacePath !== undefined}
                        onClick={(event) => {
                          event.stopPropagation();
                          startNewChat(group.selection);
                        }}
                        size="icon-xs"
                        title={t("workspace.newChatIn", { project: group.label })}
                        type="button"
                        variant="ghost"
                      >
                        <SquarePenIcon />
                      </Button>
                    </div>
                    {expanded ? (
                      <div className="flex flex-col">
                        {optimisticThreads.map((thread) =>
                          renderRuntimeThread(thread, true))}
                        {visibleThreads.length > 0 ? visibleThreads.map((metadata) =>
                          renderThread({
                            metadata,
                            selection: group.selection,
                            workspacePath: group.workspacePath,
                          }, true)) : optimisticThreads.length === 0 ? (
                          <p className="text-muted-foreground flex h-8 items-center pl-8 pr-2 text-sm">
                            {t("threadList.empty")}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </SidebarSection>

          {recentThreads.length > 0 || defaultWorkspaceRuntimeOnlyThreads.length > 0 ? (
            <SidebarSection
              action={
                <Button
                  aria-label={t("threadList.new")}
                  className={sidebarIconButtonClass}
                  disabled={switchingWorkspacePath !== undefined}
                  onClick={(event) => {
                    event.stopPropagation();
                    startNewChat(null);
                  }}
                  size="icon-xs"
                  title={t("threadList.new")}
                  type="button"
                  variant="ghost"
                >
                  <SquarePenIcon />
                </Button>
              }
              label={t("threadList.recent")}
            >
              <div className="flex flex-col">
                {defaultWorkspaceRuntimeOnlyThreads.map((thread) =>
                  renderRuntimeThread(thread, false))}
                {recentThreads.map((metadata) => renderThread({
                    metadata,
                    selection: null,
                    workspacePath: bootstrap.defaultWorkspacePath,
                  }, false))}
              </div>
            </SidebarSection>
          ) : null}

          {showArchived ? (
            <SidebarSection label={t("web.archived")}>
              <div className="flex flex-col">
                <ThreadListPrimitive.Items archived>
                  {() => (
                    <DesktopThreadListItem
                      active={activeView === "chat"}
                      archived
                      nested={false}
                      onMutated={() => setCatalogRevision((value) => value + 1)}
                      onOpen={onOpenChat}
                      onPinnedChange={onPinnedChange}
                      pinned={false}
                      showPin={false}
                    />
                  )}
                </ThreadListPrimitive.Items>
              </div>
            </SidebarSection>
          ) : null}
        </div>
      </div>

      <div className="border-sidebar-border flex h-11 shrink-0 items-center border-t px-2">
        <Button
          className="text-sidebar-foreground h-8 min-w-0 flex-1 justify-start gap-2.5 rounded-md px-2 text-sm font-medium"
          onClick={onOpenSettings}
          type="button"
          variant="ghost"
        >
          <SidebarPrimaryIcon><SettingsIcon /></SidebarPrimaryIcon>
          <span className="min-w-0 truncate">{t("settings.title")}</span>
        </Button>
      </div>
    </ThreadListPrimitive.Root>
  );
};

const SidebarSection: FC<{
  action?: ReactNode;
  children: ReactNode;
  label: string;
}> = ({ action, children, label }) => {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <section className="pt-3">
      <div className="group/section text-muted-foreground relative flex h-8 items-center text-sm font-medium">
        <Button
          aria-expanded={!collapsed}
          className="focus-visible:ring-ring/50 aria-expanded:text-muted-foreground h-full w-full min-w-0 justify-start gap-1 rounded-md px-2 font-medium outline-none focus-visible:ring-3"
          onClick={() => setCollapsed((value) => !value)}
          variant="ghost"
          type="button"
        >
          <span className="truncate">{label}</span>
          <ChevronDownIcon
            className={cn(
              "text-muted-foreground size-4 shrink-0 stroke-2 opacity-0 transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/section:opacity-100 motion-reduce:transition-none",
              collapsed ? "-rotate-90" : "rotate-0",
            )}
          />
        </Button>
        {action ? (
          <div className="absolute right-0.5 flex items-center gap-1 opacity-0 transition-opacity group-hover/section:opacity-100 focus-within:opacity-100">
            {action}
          </div>
        ) : null}
      </div>
      <div
        aria-hidden={collapsed}
        className={cn(
          "grid overflow-hidden transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
          collapsed ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
        )}
        inert={collapsed ? true : undefined}
      >
        <div className="min-h-0 overflow-hidden">
          <div className={cn(
            "transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
            collapsed ? "-translate-y-1" : "translate-y-0",
          )}>
            {children}
          </div>
        </div>
      </div>
    </section>
  );
};

export const DesktopThreadListItem: FC<{
  active: boolean;
  archived?: boolean;
  fallbackTitle?: string;
  nested: boolean;
  onMutated: () => void;
  onOpen: () => void;
  onPinnedChange: (threadId: string, pinned: boolean) => void;
  pinned: boolean;
  showPin?: boolean;
}> = ({
  active,
  archived = false,
  fallbackTitle,
  nested,
  onMutated,
  onOpen,
  onPinnedChange,
  pinned,
  showPin = true,
}) => {
  const { t } = useTranslation();
  const aui = useAui();
  const piThreadId = useAuiState(
    (state) =>
      state.threadListItem.externalId ??
      state.threadListItem.remoteId ??
      state.threadListItem.id,
  );
  const isRunning = useAuiState((state) => state.threadListItem.isRunning);
  const title = useAuiState((state) => state.threadListItem.title) ?? "";
  const firstUserTitle = useAuiState((state) => {
    if (state.threads.mainThreadId !== state.threadListItem.id) return undefined;
    const message = state.thread.messages.find(({ role }) => role === "user");
    return projectPiThreadTitleFromParts(message?.content);
  });
  const displayTitle =
    title || fallbackTitle || firstUserTitle || t("threadList.newTitle");
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <ThreadListItemPrimitive.Root
      {...(active
        ? {}
        : { "aria-current": undefined, "data-active": undefined })}
      className={cn(
        "group [&:not([data-active]):hover]:bg-sidebar-accent relative flex min-h-8 items-center rounded-md",
        active ? activeItemClass : inactiveThreadItemClass,
      )}
    >
      {renaming ? (
        <ThreadRename
          nested={nested}
          onClose={() => setRenaming(false)}
          onSave={async (nextTitle) => {
            await aui.threadListItem.rename(nextTitle);
            onMutated();
          }}
          title={displayTitle}
        />
      ) : (
        <ThreadListItemPrimitive.Trigger
          className={cn(
            "flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md pr-2 text-left text-sm outline-none focus-visible:ring-3",
            nested ? "pl-8" : "pl-2",
          )}
          onClick={onOpen}
        >
          {isRunning ? (
            <LoaderCircleIcon className="text-muted-foreground size-4 shrink-0 stroke-2 animate-spin" />
          ) : null}
          <span className="min-w-0 flex-1 truncate">
            <ThreadListItemPrimitive.Title fallback={displayTitle} />
          </span>
        </ThreadListItemPrimitive.Trigger>
      )}

      {!renaming ? (
        <div className="absolute right-0.5 flex bg-inherit pl-3 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          {archived ? (
            <Button
              aria-label={t("web.unarchive")}
              className={sidebarIconButtonClass}
              onClick={() => {
                aui.threadListItem.unarchive();
                onMutated();
              }}
              size="icon-xs"
              title={t("web.unarchive")}
              type="button"
              variant="ghost"
            >
              <ArchiveRestoreIcon />
            </Button>
          ) : null}
          {showPin ? (
            <Button
              aria-label={pinned ? t("threadList.unpin") : t("threadList.pin")}
              className={sidebarIconButtonClass}
              onClick={() => onPinnedChange(piThreadId, !pinned)}
              size="icon-xs"
              title={pinned ? t("threadList.unpin") : t("threadList.pin")}
              type="button"
              variant="ghost"
            >
              {pinned ? <PinOffIcon /> : <PinIcon />}
            </Button>
          ) : null}
          <Button
            aria-label={t("threadList.rename")}
            className={sidebarIconButtonClass}
            onClick={() => setRenaming(true)}
            size="icon-xs"
            title={t("threadList.rename")}
            type="button"
            variant="ghost"
          >
            <PencilIcon />
          </Button>
          <Button
            aria-label={t("threadList.delete")}
            className={sidebarIconButtonClass}
            onClick={() => setConfirmDelete(true)}
            size="icon-xs"
            title={t("threadList.delete")}
            type="button"
            variant="ghost"
          >
            <Trash2Icon />
          </Button>
        </div>
      ) : null}

      <DeleteThreadDialog
        action={
          <ThreadListItemPrimitive.Delete
            onClick={() => {
              if (pinned) onPinnedChange(piThreadId, false);
              setConfirmDelete(false);
            }}
            render={<Button variant="destructive" />}
          >
            {t("common.delete")}
          </ThreadListItemPrimitive.Delete>
        }
        onOpenChange={setConfirmDelete}
        open={confirmDelete}
      />
    </ThreadListItemPrimitive.Root>
  );
};

const ThreadListItem = DesktopThreadListItem;

const CatalogThreadItem: FC<{
  metadata: PiThreadMetadata;
  nested: boolean;
  onDelete: () => Promise<void>;
  onOpen: () => void;
  onPinnedChange: (pinned: boolean) => void;
  onRename: (title: string) => Promise<void>;
  pinned: boolean;
  showPin?: boolean;
}> = ({
  metadata,
  nested,
  onDelete,
  onOpen,
  onPinnedChange,
  onRename,
  pinned,
  showPin = true,
}) => {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const title = metadata.title || t("threadList.newTitle");
  return (
    <div
      className="group hover:bg-sidebar-accent relative flex min-h-8 items-center rounded-md"
    >
      {renaming ? (
        <ThreadRename
          nested={nested}
          onClose={() => setRenaming(false)}
          onSave={onRename}
          title={title}
        />
      ) : (
        <Button
          className={cn(
            "h-8 min-w-0 flex-1 justify-start gap-2 rounded-md pr-2 text-left text-sm font-normal outline-none focus-visible:ring-3",
            nested ? "pl-8" : "pl-2",
          )}
          onClick={onOpen}
          type="button"
          variant="ghost"
        >
          {metadata.status === "running" ? (
            <LoaderCircleIcon className="text-muted-foreground size-4 shrink-0 stroke-2 animate-spin" />
          ) : null}
          <span className="min-w-0 flex-1 truncate">{title}</span>
        </Button>
      )}
      {!renaming ? (
        <div className="absolute right-0.5 flex bg-inherit pl-3 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          {showPin ? <Button
            aria-label={pinned ? t("threadList.unpin") : t("threadList.pin")}
            className={sidebarIconButtonClass}
            onClick={() => onPinnedChange(!pinned)}
            size="icon-xs"
            title={pinned ? t("threadList.unpin") : t("threadList.pin")}
            type="button"
            variant="ghost"
          >
            {pinned ? <PinOffIcon /> : <PinIcon />}
          </Button> : null}
          <Button
            aria-label={t("threadList.rename")}
            className={sidebarIconButtonClass}
            onClick={() => setRenaming(true)}
            size="icon-xs"
            title={t("threadList.rename")}
            type="button"
            variant="ghost"
          >
            <PencilIcon />
          </Button>
          <Button
            aria-label={t("threadList.delete")}
            className={sidebarIconButtonClass}
            onClick={() => setConfirmDelete(true)}
            size="icon-xs"
            title={t("threadList.delete")}
            type="button"
            variant="ghost"
          >
            <Trash2Icon />
          </Button>
        </div>
      ) : null}
      <DeleteThreadDialog
        onConfirm={onDelete}
        onOpenChange={setConfirmDelete}
        open={confirmDelete}
      />
    </div>
  );
};

const DeleteThreadDialog: FC<{
  action?: ReactNode;
  onConfirm?: () => Promise<void>;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}> = ({ action, onConfirm, onOpenChange, open }) => {
  const { t } = useTranslation();
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("threadList.delete")}</DialogTitle>
          <DialogDescription>{t("threadList.deleteConfirm")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} variant="outline">
            {t("common.cancel")}
          </Button>
          {action ?? (
            <Button
              onClick={() => {
                if (onConfirm) void onConfirm().then(() => onOpenChange(false));
              }}
              variant="destructive"
            >
              {t("common.delete")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const ThreadRename: FC<{
  nested: boolean;
  onClose: () => void;
  onSave: (title: string) => Promise<void>;
  title: string;
}> = ({ nested, onClose, onSave, title }) => {
  const { t } = useTranslation();
  const [value, setValue] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.select(), []);

  const save = () => {
    const next = value.trim();
    if (next && next !== title) void onSave(next).then(onClose);
    else onClose();
  };

  return (
    <div className={cn(
      "flex h-8 min-w-0 flex-1 items-center gap-1 pr-1",
      nested ? "pl-7" : "pl-1",
    )}>
      <Input
        aria-label={t("threadList.rename")}
        className="h-7 min-w-0 flex-1"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
          if (event.key === "Escape") onClose();
        }}
        ref={inputRef}
        value={value}
      />
      <Button aria-label={t("common.save")} className={sidebarIconButtonClass} onClick={save} size="icon-xs" type="button" variant="ghost">
        <CheckIcon />
      </Button>
      <Button aria-label={t("common.cancel")} className={sidebarIconButtonClass} onClick={onClose} size="icon-xs" type="button" variant="ghost">
        <XIcon />
      </Button>
    </div>
  );
};
