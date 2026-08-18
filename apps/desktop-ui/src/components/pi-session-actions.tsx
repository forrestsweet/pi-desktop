import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ThreadListItemMorePrimitive,
  useAui,
  useAuiState,
} from "@assistant-ui/react";
import { usePiSession } from "@assistant-ui/react-pi";
import type {
  PiSessionExportFormat,
  PiSessionTree,
  PiSessionTreeNode,
} from "@pi-desktop/contracts";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyPlusIcon,
  DownloadIcon,
  EllipsisIcon,
  FileJsonIcon,
  GitBranchIcon,
  HistoryIcon,
  PencilIcon,
  ShrinkIcon,
} from "lucide-react";
import { useMemo, useState, type FC } from "react";
import { useTranslation } from "react-i18next";

type FlatTreeNode = {
  depth: number;
  node: PiSessionTreeNode;
};

const flattenTree = (
  nodes: readonly PiSessionTreeNode[],
  depth = 0,
): FlatTreeNode[] =>
  nodes.flatMap((node) => [
    { depth, node },
    ...flattenTree(node.children, depth + 1),
  ]);

const menuItemClass =
  "focus:bg-accent flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-disabled:pointer-events-none data-disabled:opacity-50";

type Feedback = {
  message: string;
  title: string;
};

export type PiSessionActionsAdapter = {
  compact: (
    threadId: string,
    customInstructions?: string,
  ) => Promise<{ estimatedTokensAfter?: number; tokensBefore: number }>;
  export: (threadId: string, format: "json" | "jsonl") => Promise<void>;
  import: () => Promise<string | undefined>;
};

export const PiSessionActions: FC<{
  adapter?: PiSessionActionsAdapter;
  title: string;
  workspacePath: string;
}> = ({ adapter, title, workspacePath }) => {
  const { t } = useTranslation();
  const aui = useAui();
  const session = usePiSession();
  const status = useAuiState((state) => state.threadListItem.status);
  const isRunning = useAuiState((state) => state.thread.isRunning);
  const [busy, setBusy] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [nextTitle, setNextTitle] = useState(title);
  const [treeOpen, setTreeOpen] = useState(false);
  const [treeLoading, setTreeLoading] = useState(false);
  const [tree, setTree] = useState<PiSessionTree | null>(null);
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [summaryMode, setSummaryMode] = useState<"custom" | "default" | "none">("none");
  const [summaryInstructions, setSummaryInstructions] = useState("");
  const [compactOpen, setCompactOpen] = useState(false);
  const [compactInstructions, setCompactInstructions] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const target = session
    ? { threadId: session.id, workspacePath }
    : undefined;
  const flatTree = useMemo(
    () => flattenTree(tree?.roots ?? []),
    [tree],
  );
  const selectedEntry = flatTree.find(
    ({ node }) => node.id === selectedEntryId,
  )?.node;

  const showError = (reason: unknown) => {
    setFeedback({
      message: reason instanceof Error ? reason.message : String(reason),
      title: t("sessionActions.failed"),
    });
  };

  const run = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await operation();
    } catch (reason) {
      showError(reason);
    } finally {
      setBusy(false);
    }
  };

  const openRename = () => {
    setNextTitle(title || t("threadList.newTitle"));
    setRenameOpen(true);
  };

  const openTree = () => {
    if (!target) return;
    setTreeOpen(true);
    setTreeLoading(true);
    setTree(null);
    setSelectedEntryId(null);
    void window.piDesktop.getSessionTree(target).then(
      (value) => {
        setTree(value);
        setSelectedEntryId(value.leafId);
        setTreeLoading(false);
      },
      (reason: unknown) => {
        setTreeLoading(false);
        setTreeOpen(false);
        showError(reason);
      },
    );
  };

  const switchToReplacement = async (
    result: Awaited<ReturnType<typeof window.piDesktop.forkSession>>,
  ) => {
    if (result.cancelled || !result.threadId) return;
    if (result.workspacePath !== workspacePath) return;
    await aui.threads.switchToThread(result.threadId);
    if (result.editorText !== undefined) {
      aui.thread.composer().setText(result.editorText);
    }
  };

  const forkSelected = () => {
    if (!target || !selectedEntry || selectedEntry.kind !== "user") return;
    void run(async () => {
      const result = await window.piDesktop.forkSession(
        target,
        selectedEntry.id,
      );
      await switchToReplacement(result);
      setTreeOpen(false);
    });
  };

  const navigateSelected = () => {
    if (!target || !selectedEntry) return;
    void run(async () => {
      const result = await window.piDesktop.navigateSessionTree({
        ...target,
        targetId: selectedEntry.id,
        summarize: summaryMode !== "none",
        ...(summaryMode === "custom" && summaryInstructions.trim()
          ? { customInstructions: summaryInstructions.trim() }
          : {}),
      });
      if (!result.cancelled && result.editorText !== undefined) {
        aui.thread.composer().setText(result.editorText);
      }
      if (!result.cancelled) setTreeOpen(false);
    });
  };

  const cloneSession = () => {
    if (!target) return;
    void run(async () => {
      const result = await window.piDesktop.cloneSession(target);
      await switchToReplacement(result);
    });
  };

  const compactSession = () => {
    if (!target) return;
    void run(async () => {
      const instructions = compactInstructions.trim() || undefined;
      const result = adapter
        ? await adapter.compact(target.threadId, instructions)
        : await window.piDesktop.compactSession(target, instructions);
      setCompactOpen(false);
      setFeedback({
        message: t("sessionActions.compactCompleteDescription", {
          after: result.estimatedTokensAfter ?? "—",
          before: result.tokensBefore,
        }),
        title: t("sessionActions.compactComplete"),
      });
    });
  };

  const exportSession = (format: PiSessionExportFormat | "json") => {
    if (!target) return;
    void run(async () => {
      if (adapter) {
        await adapter.export(target.threadId, format === "json" ? "json" : "jsonl");
        return;
      }
      const result = await window.piDesktop.exportSession({
        ...target,
        format: format as PiSessionExportFormat,
      });
      if (!result.cancelled && result.path) {
        setFeedback({
          message: t("sessionActions.exportCompleteDescription", {
            path: result.path,
          }),
          title: t("sessionActions.exportComplete"),
        });
      }
    });
  };

  const importSession = () => {
    if (!target) return;
    void run(async () => {
      if (adapter) {
        const threadId = await adapter.import();
        setImportOpen(false);
        if (threadId) await aui.threads.switchToThread(threadId);
        return;
      }
      const result = await window.piDesktop.importSession(target);
      setImportOpen(false);
      await switchToReplacement(result);
    });
  };

  if (status === "new") return null;

  return (
    <>
      <ThreadListItemMorePrimitive.Root>
        <ThreadListItemMorePrimitive.Trigger
          render={
            <Button
              aria-label={t("threadList.moreActions")}
              className="pi-window-no-drag text-muted-foreground size-7 shrink-0 rounded-md"
              size="icon-xs"
              title={t("threadList.moreActions")}
              type="button"
              variant="ghost"
            />
          }
        >
          <EllipsisIcon />
        </ThreadListItemMorePrimitive.Trigger>
        <ThreadListItemMorePrimitive.Content
          align="start"
          className="pi-window-no-drag bg-popover text-popover-foreground z-50 min-w-56 rounded-lg p-1 shadow-md ring-1 ring-foreground/10"
          sideOffset={4}
        >
          <ThreadListItemMorePrimitive.Item
            className={menuItemClass}
            onSelect={openRename}
          >
            <PencilIcon className="size-3.5" />
            {t("threadList.rename")}
          </ThreadListItemMorePrimitive.Item>
          {!adapter ? <ThreadListItemMorePrimitive.Item
            className={menuItemClass}
            disabled={!target || isRunning}
            onSelect={openTree}
          >
            <HistoryIcon className="size-3.5" />
            {t("sessionActions.history")}
          </ThreadListItemMorePrimitive.Item> : null}
          {!adapter ? <ThreadListItemMorePrimitive.Item
            className={menuItemClass}
            disabled={!target || isRunning}
            onSelect={cloneSession}
          >
            <CopyPlusIcon className="size-3.5" />
            {t("sessionActions.clone")}
          </ThreadListItemMorePrimitive.Item> : null}
          <ThreadListItemMorePrimitive.Item
            className={menuItemClass}
            disabled={!target || isRunning}
            onSelect={() => setCompactOpen(true)}
          >
            <ShrinkIcon className="size-3.5" />
            {t("sessionActions.compact")}
          </ThreadListItemMorePrimitive.Item>
          <ThreadListItemMorePrimitive.Separator className="bg-border my-1 h-px" />
          {!adapter ? <ThreadListItemMorePrimitive.Item
            className={menuItemClass}
            disabled={!target}
            onSelect={() => exportSession("html")}
          >
            <DownloadIcon className="size-3.5" />
            {t("sessionActions.exportHtml")}
          </ThreadListItemMorePrimitive.Item> : null}
          <ThreadListItemMorePrimitive.Item
            className={menuItemClass}
            disabled={!target}
            onSelect={() => exportSession("jsonl")}
          >
            <DownloadIcon className="size-3.5" />
            {t("sessionActions.exportJsonl")}
          </ThreadListItemMorePrimitive.Item>
          {adapter ? (
            <ThreadListItemMorePrimitive.Item
              className={menuItemClass}
              disabled={!target}
              onSelect={() => exportSession("json")}
            >
              <FileJsonIcon className="size-3.5" />
              {t("web.exportJson")}
            </ThreadListItemMorePrimitive.Item>
          ) : null}
          <ThreadListItemMorePrimitive.Item
            className={menuItemClass}
            disabled={!target || isRunning}
            onSelect={() => setImportOpen(true)}
          >
            <ArchiveRestoreIcon className="size-3.5" />
            {t("sessionActions.importJsonl")}
          </ThreadListItemMorePrimitive.Item>
          {adapter ? (
            <>
              <ThreadListItemMorePrimitive.Separator className="bg-border my-1 h-px" />
              <ThreadListItemMorePrimitive.Item
                className={menuItemClass}
                disabled={!target || isRunning}
                onSelect={() => void run(async () => {
                  await aui.threadListItem.archive();
                })}
              >
                <ArchiveIcon className="size-3.5" />
                {t("web.archive")}
              </ThreadListItemMorePrimitive.Item>
            </>
          ) : null}
        </ThreadListItemMorePrimitive.Content>
      </ThreadListItemMorePrimitive.Root>

      <Dialog onOpenChange={setRenameOpen} open={renameOpen}>
        <DialogContent>
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault();
              const value = nextTitle.trim();
              if (!value) return;
              aui.threadListItem.rename(value);
              setRenameOpen(false);
            }}
          >
            <DialogHeader>
              <DialogTitle>{t("threadList.rename")}</DialogTitle>
            </DialogHeader>
            <Input
              aria-label={t("threadList.rename")}
              autoFocus
              onChange={(event) => setNextTitle(event.target.value)}
              value={nextTitle}
            />
            <DialogFooter>
              <Button onClick={() => setRenameOpen(false)} type="button" variant="outline">
                {t("common.cancel")}
              </Button>
              <Button disabled={!nextTitle.trim()} type="submit">
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog onOpenChange={setTreeOpen} open={treeOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("sessionActions.history")}</DialogTitle>
            <DialogDescription>{t("sessionActions.historyDescription")}</DialogDescription>
          </DialogHeader>
          <div className="border-border max-h-[50vh] overflow-y-auto rounded-lg border p-1">
            {treeLoading ? (
              <div className="text-muted-foreground px-3 py-6 text-center">
                {t("sessionActions.loadingHistory")}
              </div>
            ) : flatTree.length === 0 ? (
              <div className="text-muted-foreground px-3 py-6 text-center">
                {t("sessionActions.emptyHistory")}
              </div>
            ) : (
              flatTree.map(({ depth, node }) => {
                const selected = node.id === selectedEntryId;
                const current = node.id === tree?.leafId;
                return (
                  <Button
                    aria-pressed={selected}
                    className="h-auto w-full justify-start gap-2 rounded-md px-2 py-2 text-left"
                    key={node.id}
                    onClick={() => setSelectedEntryId(node.id)}
                    style={{ paddingInlineStart: `${0.5 + depth * 1.1}rem` }}
                    type="button"
                    variant={selected ? "secondary" : "ghost"}
                  >
                    <ChevronRightIcon className="text-muted-foreground size-3.5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-xs font-medium">
                        {t(`sessionActions.kinds.${node.kind}`)}
                        {node.label ? <span className="text-primary">{node.label}</span> : null}
                        {current ? (
                          <span className="text-muted-foreground">{t("sessionActions.current")}</span>
                        ) : null}
                      </span>
                      {node.text ? (
                        <span className="text-muted-foreground block truncate text-xs font-normal">
                          {node.text}
                        </span>
                      ) : null}
                    </span>
                    {selected ? <CheckIcon className="size-3.5 shrink-0" /> : null}
                  </Button>
                );
              })
            )}
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium">{t("sessionActions.branchSummary")}</span>
            <Select
              onValueChange={(value) => value && setSummaryMode(value as typeof summaryMode)}
              value={summaryMode}
            >
              <SelectTrigger className="w-full" aria-label={t("sessionActions.branchSummary")}>
                <SelectValue>{t(`sessionActions.summaryModes.${summaryMode}`)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t("sessionActions.summaryModes.none")}</SelectItem>
                <SelectItem value="default">{t("sessionActions.summaryModes.default")}</SelectItem>
                <SelectItem value="custom">{t("sessionActions.summaryModes.custom")}</SelectItem>
              </SelectContent>
            </Select>
            {summaryMode === "custom" ? (
              <Textarea
                aria-label={t("sessionActions.summaryInstructions")}
                onChange={(event) => setSummaryInstructions(event.target.value)}
                placeholder={t("sessionActions.summaryInstructions")}
                value={summaryInstructions}
              />
            ) : null}
          </div>
          <DialogFooter>
            <Button onClick={() => setTreeOpen(false)} type="button" variant="outline">
              {t("common.cancel")}
            </Button>
            <Button
              disabled={busy || selectedEntry?.kind !== "user"}
              onClick={forkSelected}
              type="button"
              variant="outline"
            >
              <GitBranchIcon />
              {t("sessionActions.fork")}
            </Button>
            <Button disabled={busy || !selectedEntry} onClick={navigateSelected} type="button">
              {t("sessionActions.navigate")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog onOpenChange={setCompactOpen} open={compactOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("sessionActions.compact")}</DialogTitle>
            <DialogDescription>{t("sessionActions.compactDescription")}</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label={t("sessionActions.compactInstructions")}
            onChange={(event) => setCompactInstructions(event.target.value)}
            placeholder={t("sessionActions.compactInstructions")}
            value={compactInstructions}
          />
          <DialogFooter>
            <Button onClick={() => setCompactOpen(false)} type="button" variant="outline">
              {t("common.cancel")}
            </Button>
            <Button disabled={busy} onClick={compactSession} type="button">
              {t("sessionActions.compact")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog onOpenChange={setImportOpen} open={importOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("sessionActions.importJsonl")}</DialogTitle>
            <DialogDescription>{t("sessionActions.importDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setImportOpen(false)} type="button" variant="outline">
              {t("common.cancel")}
            </Button>
            <Button disabled={busy} onClick={importSession} type="button">
              {t("common.continue")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog onOpenChange={(open) => !open && setFeedback(null)} open={feedback !== null}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{feedback?.title}</DialogTitle>
            <DialogDescription className="whitespace-pre-wrap break-all">
              {feedback?.message}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter showCloseButton />
        </DialogContent>
      </Dialog>
    </>
  );
};
