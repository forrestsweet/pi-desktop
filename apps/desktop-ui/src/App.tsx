import {
  createPiIpcClient,
  type PendingPiModel,
} from "@/bridge/pi-client";
import { ThreadList } from "@/components/assistant-ui/thread-list";
import { Thread } from "@/components/assistant-ui/thread";
import { PiHostUiProvider } from "@/components/pi-host-ui";
import { PiResizableLayout } from "@/components/pi-resizable-layout";
import type {
  PiDesktopTheme,
  PiSettingsSection,
} from "@/components/pi-settings-page";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PiDesktopLocale } from "@/i18n";
import { PiImageAttachmentAdapter } from "@/runtime/pi-image-attachment-adapter";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { usePiRuntime } from "@assistant-ui/react-pi";
import type {
  PiDesktopBootstrap,
  PiProjectTrustChoice,
} from "@pi-desktop/contracts";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
} from "react";
import { useTranslation } from "react-i18next";

const PiExtensionsPage = lazy(() => import("@/components/pi-extensions-page")
  .then((module) => ({ default: module.PiExtensionsPage })));
const PiResourcesPage = lazy(() => import("@/components/pi-resources-page")
  .then((module) => ({ default: module.PiResourcesPage })));
const PiSettingsPage = lazy(() => import("@/components/pi-settings-page")
  .then((module) => ({ default: module.PiSettingsPage })));
const PiSettingsSidebar = lazy(() => import("@/components/pi-settings-page")
  .then((module) => ({ default: module.PiSettingsSidebar })));

type PiDesktopView = "chat" | "extensions" | "resources" | "settings";

type PendingProjectTrust = {
  bootstrap: PiDesktopBootstrap;
  initialThreadId?: string;
  initialView: PiDesktopView;
  parentPath?: string;
  workspacePath: string;
};

const ProjectTrustDialog: FC<{
  disabled: boolean;
  onChoice: (choice: PiProjectTrustChoice) => void;
  prompt: PendingProjectTrust;
}> = ({ disabled, onChoice, prompt }) => {
  const { t } = useTranslation();
  const choices: readonly {
    choice: PiProjectTrustChoice;
    label: string;
    variant: "default" | "outline";
  }[] = [
    { choice: "trust", label: t("projectTrust.trust"), variant: "default" },
    ...(prompt.parentPath
      ? [{
          choice: "trust-parent" as const,
          label: t("projectTrust.trustParent", { path: prompt.parentPath }),
          variant: "outline" as const,
        }]
      : []),
    {
      choice: "trust-session",
      label: t("projectTrust.trustSession"),
      variant: "outline",
    },
    {
      choice: "do-not-trust",
      label: t("projectTrust.doNotTrust"),
      variant: "outline",
    },
    {
      choice: "do-not-trust-session",
      label: t("projectTrust.doNotTrustSession"),
      variant: "outline",
    },
  ];

  return (
    <Dialog open>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t("projectTrust.title")}</DialogTitle>
          <DialogDescription className="whitespace-pre-line">
            {t("projectTrust.description", { path: prompt.workspacePath })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {choices.map(({ choice, label, variant }) => (
            <Button
              className="h-auto justify-start whitespace-normal text-left"
              disabled={disabled}
              key={choice}
              onClick={() => onChoice(choice)}
              type="button"
              variant={variant}
            >
              {label}
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const readInitialTheme = (): PiDesktopTheme => {
  const stored = window.localStorage.getItem("pi-desktop-theme");
  if (stored === "dark" || stored === "light") return stored;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};

const PiRuntimeApp: FC<{
  bootstrap: PiDesktopBootstrap;
  expandedProjectPaths: ReadonlySet<string>;
  initialThreadId?: string;
  initialView: PiDesktopView;
  onBootstrapChange: (
    bootstrap: PiDesktopBootstrap,
    initialThreadId?: string,
    initialView?: PiDesktopView,
  ) => void;
  onExpandedProjectPathsChange: (paths: ReadonlySet<string>) => void;
}> = ({
  bootstrap,
  expandedProjectPaths,
  initialThreadId,
  initialView,
  onBootstrapChange,
  onExpandedProjectPathsChange,
}) => {
  const { i18n } = useTranslation();
  const pendingModelRef = useRef<PendingPiModel | null>(null);
  const [pendingModel, setPendingModelState] = useState<PendingPiModel | null>(null);
  const client = useMemo(() => createPiIpcClient(window.piDesktop, {
    get: () => pendingModelRef.current,
    onApplied: (appliedModel) => {
      if (
        pendingModelRef.current?.provider === appliedModel.provider &&
        pendingModelRef.current.modelId === appliedModel.modelId
      ) {
        pendingModelRef.current = null;
        setPendingModelState(null);
      }
    },
  }), []);
  const attachmentAdapter = useMemo(() => new PiImageAttachmentAdapter(), []);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [switchingWorkspacePath, setSwitchingWorkspacePath] = useState<string | null | undefined>(undefined);
  const [theme, setTheme] = useState(readInitialTheme);
  const [view, setView] = useState<PiDesktopView>(initialView);
  const [settingsSection, setSettingsSection] = useState<PiSettingsSection>("general");
  const runtime = usePiRuntime({
    adapters: { attachments: attachmentAdapter },
    client,
    ...(initialThreadId ? { initialThreadId } : {}),
    onError: (error) => setRuntimeError(error instanceof Error ? error.message : String(error)),
    workspacePath: bootstrap.effectiveWorkspacePath,
  });

  useEffect(() => window.piDesktop.onSessionReplaced((replacement) => {
    const mainItem = runtime.threads.mainItem.getState();
    const activeThreadId = mainItem.externalId ?? mainItem.remoteId;
    if (activeThreadId !== replacement.previousThreadId) return;
    if (replacement.workspacePath === bootstrap.effectiveWorkspacePath) {
      setView("chat");
      void runtime.threads.switchToThread(replacement.threadId).catch(
        (reason: unknown) => {
          setRuntimeError(reason instanceof Error ? reason.message : String(reason));
        },
      );
      return;
    }
    onBootstrapChange(replacement.bootstrap, replacement.threadId, "chat");
  }), [bootstrap.effectiveWorkspacePath, onBootstrapChange, runtime]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    window.localStorage.setItem("pi-desktop-theme", theme);
  }, [theme]);

  const changeLocale = (locale: PiDesktopLocale) => {
    window.localStorage.setItem("pi-desktop-locale", locale);
    void i18n.changeLanguage(locale);
  };

  const chooseWorkspace = () => {
    void window.piDesktop.chooseWorkspace().then((next) => {
      if (!next) return;
      setView("chat");
      onBootstrapChange(next);
    }, (reason: unknown) => {
      setRuntimeError(reason instanceof Error ? reason.message : String(reason));
    });
  };

  const chooseManagementWorkspace = () => {
    const managementView = view;
    void window.piDesktop.chooseWorkspace().then((next) => {
      if (!next) return;
      onBootstrapChange(next, undefined, managementView);
    }, (reason: unknown) => {
      setRuntimeError(reason instanceof Error ? reason.message : String(reason));
    });
  };

  const selectWorkspace = (
    workspacePath: string | null,
    threadId?: string,
  ) => {
    if (workspacePath === bootstrap.workspacePath) {
      setView("chat");
      return;
    }
    if (switchingWorkspacePath !== undefined) return;
    setSwitchingWorkspacePath(workspacePath);
    void window.piDesktop.activateWorkspace(workspacePath).then((next) => {
      setView("chat");
      onBootstrapChange(next, threadId);
    }, (reason: unknown) => {
      setRuntimeError(reason instanceof Error ? reason.message : String(reason));
    }).finally(() => setSwitchingWorkspacePath(undefined));
  };

  const selectManagementWorkspace = (workspacePath: string | null) => {
    if (workspacePath === bootstrap.workspacePath) return;
    if (switchingWorkspacePath !== undefined) return;
    const managementView = view;
    setSwitchingWorkspacePath(workspacePath);
    void window.piDesktop.activateWorkspace(workspacePath).then((next) => {
      onBootstrapChange(next, undefined, managementView);
    }, (reason: unknown) => {
      setRuntimeError(reason instanceof Error ? reason.message : String(reason));
    }).finally(() => setSwitchingWorkspacePath(undefined));
  };

  const setPendingModel = (model: PendingPiModel) => {
    pendingModelRef.current = model;
    setPendingModelState(model);
  };

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <PiHostUiProvider client={client}>
        <PiResizableLayout
          sidebar={
            view !== "settings" ? (
              <ThreadList
                activeView={view}
                bootstrap={bootstrap}
                client={client}
                expandedProjectPaths={expandedProjectPaths}
                onChooseWorkspace={chooseWorkspace}
                onError={setRuntimeError}
                onOpenChat={() => setView("chat")}
                onOpenExtensions={() => setView("extensions")}
                onOpenResources={() => setView("resources")}
                onOpenSettings={() => setView("settings")}
                onExpandedProjectPathsChange={onExpandedProjectPathsChange}
                onPinnedChange={(threadId, pinned) => {
                  void window.piDesktop.setThreadPinned(threadId, pinned).then(
                    (next) => onBootstrapChange(next),
                    (reason: unknown) => {
                      setRuntimeError(reason instanceof Error ? reason.message : String(reason));
                    },
                  );
                }}
                onSelectWorkspace={selectWorkspace}
                switchingWorkspacePath={switchingWorkspacePath}
              />
            ) : (
              <Suspense fallback={null}>
                <PiSettingsSidebar
                  onBack={() => setView("chat")}
                  onSectionChange={setSettingsSection}
                  section={settingsSection}
                />
              </Suspense>
            )
          }
        >
          {view === "chat" ? (
            <Thread
              bootstrap={bootstrap}
              client={client}
              onChooseWorkspace={chooseWorkspace}
              onSelectWorkspace={selectWorkspace}
              onPendingModelChange={setPendingModel}
              pendingModel={pendingModel}
              switchingWorkspacePath={switchingWorkspacePath}
            />
          ) : view === "extensions" ? (
            <Suspense fallback={null}>
              <PiExtensionsPage
                onAddProject={chooseManagementWorkspace}
                onProjectChange={selectManagementWorkspace}
                projectPath={bootstrap.workspacePath}
                projectPaths={bootstrap.recentWorkspacePaths}
                switchingProjectPath={switchingWorkspacePath}
                workspacePath={bootstrap.effectiveWorkspacePath}
              />
            </Suspense>
          ) : view === "resources" ? (
            <Suspense fallback={null}>
              <PiResourcesPage
                onAddProject={chooseManagementWorkspace}
                onProjectChange={selectManagementWorkspace}
                projectPath={bootstrap.workspacePath}
                projectPaths={bootstrap.recentWorkspacePaths}
                switchingProjectPath={switchingWorkspacePath}
                workspacePath={bootstrap.effectiveWorkspacePath}
              />
            </Suspense>
          ) : (
            <Suspense fallback={null}>
              <PiSettingsPage
                onLocaleChange={changeLocale}
                onThemeChange={setTheme}
                section={settingsSection}
                theme={theme}
                workspacePath={bootstrap.effectiveWorkspacePath}
              />
            </Suspense>
          )}
        </PiResizableLayout>
        {runtimeError ? (
          <button
            className="bg-destructive/10 text-destructive absolute bottom-4 left-1/2 z-50 max-w-xl -translate-x-1/2 rounded-lg px-3 py-2 text-sm"
            onClick={() => setRuntimeError(null)}
            type="button"
          >
            {runtimeError}
          </button>
        ) : null}
      </PiHostUiProvider>
    </AssistantRuntimeProvider>
  );
};

const App: FC = () => {
  const { t } = useTranslation();
  const [bootstrap, setBootstrap] = useState<PiDesktopBootstrap | null>(null);
  const [expandedProjectPaths, setExpandedProjectPaths] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const knownProjectPathsRef = useRef<ReadonlySet<string>>(new Set());
  const [initialThreadId, setInitialThreadId] = useState<string>();
  const [initialView, setInitialView] = useState<PiDesktopView>("chat");
  const [error, setError] = useState<string | null>(null);
  const [pendingProjectTrust, setPendingProjectTrust] =
    useState<PendingProjectTrust | null>(null);
  const [resolvingProjectTrust, setResolvingProjectTrust] = useState(false);

  const commitBootstrap = useCallback(
    (
      next: PiDesktopBootstrap,
      threadId?: string,
      nextInitialView: PiDesktopView = "chat",
    ) => {
      const knownProjectPaths = knownProjectPathsRef.current;
      const nextProjectPaths = new Set(next.recentWorkspacePaths);
      setExpandedProjectPaths((current) => {
        const expanded = new Set(
          [...current].filter((workspacePath) =>
            nextProjectPaths.has(workspacePath)),
        );
        for (const workspacePath of nextProjectPaths) {
          if (!knownProjectPaths.has(workspacePath)) expanded.add(workspacePath);
        }
        return expanded;
      });
      knownProjectPathsRef.current = nextProjectPaths;
      setInitialThreadId(threadId);
      setInitialView(nextInitialView);
      setBootstrap(next);
    },
    [],
  );

  const acceptBootstrap = useCallback((
    next: PiDesktopBootstrap,
    threadId?: string,
    nextInitialView: PiDesktopView = "chat",
  ) => {
    setResolvingProjectTrust(true);
    void window.piDesktop.resolveProjectTrust(next.effectiveWorkspacePath).then(
      (trust) => {
        if (trust.status === "prompt") {
          setPendingProjectTrust({
            bootstrap: next,
            initialThreadId: threadId,
            initialView: nextInitialView,
            parentPath: trust.parentPath,
            workspacePath: trust.workspacePath,
          });
        } else {
          setPendingProjectTrust(null);
          commitBootstrap(next, threadId, nextInitialView);
        }
      },
      (reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      },
    ).finally(() => setResolvingProjectTrust(false));
  }, [commitBootstrap]);

  const chooseProjectTrust = (choice: PiProjectTrustChoice) => {
    const pending = pendingProjectTrust;
    if (!pending || resolvingProjectTrust) return;
    setResolvingProjectTrust(true);
    void window.piDesktop.resolveProjectTrust(
      pending.workspacePath,
      choice,
    ).then(
      (trust) => {
        if (trust.status !== "resolved") {
          throw new Error("Pi project trust was not resolved.");
        }
        setPendingProjectTrust(null);
        commitBootstrap(
          pending.bootstrap,
          pending.initialThreadId,
          pending.initialView,
        );
      },
      (reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      },
    ).finally(() => setResolvingProjectTrust(false));
  };

  useEffect(() => {
    if (!window.piDesktop) {
      setError(t("app.bridgeUnavailable"));
      return;
    }
    window.piDesktop.bootstrap().then(acceptBootstrap, (reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  }, [acceptBootstrap, t]);

  return (
    <TooltipProvider>
      {bootstrap ? (
        <PiRuntimeApp
          bootstrap={bootstrap}
          expandedProjectPaths={expandedProjectPaths}
          initialThreadId={initialThreadId}
          initialView={initialView}
          key={bootstrap.workspacePath ?? "__no_project__"}
          onBootstrapChange={acceptBootstrap}
          onExpandedProjectPathsChange={setExpandedProjectPaths}
        />
      ) : (
        <div className="bg-background text-foreground flex h-full items-center justify-center p-6 text-sm">
          {error ? `${t("app.bootError")} ${error}` : t("app.name")}
        </div>
      )}
      {pendingProjectTrust ? (
        <ProjectTrustDialog
          disabled={resolvingProjectTrust}
          onChoice={chooseProjectTrust}
          prompt={pendingProjectTrust}
        />
      ) : null}
    </TooltipProvider>
  );
};

export default App;
