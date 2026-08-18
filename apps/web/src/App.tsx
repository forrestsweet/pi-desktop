import { ThreadList } from "@pi-desktop/desktop-ui/components/assistant-ui/thread-list";
import { Thread } from "@pi-desktop/desktop-ui/components/assistant-ui/thread";
import { PiResizableLayout } from "@pi-desktop/desktop-ui/components/pi-resizable-layout";
import {
  PiResourcesPage,
  type PiResourcesSource,
} from "@pi-desktop/desktop-ui/components/pi-resources-page";
import {
  PiSessionActions,
  type PiSessionActionsAdapter,
} from "@pi-desktop/desktop-ui/components/pi-session-actions";
import {
  PiSettingsPage,
  PiSettingsSidebar,
  type PiDesktopTheme,
  type PiModelConnectionSettings,
  type PiSettingsSection,
} from "@pi-desktop/desktop-ui/components/pi-settings-page";
import { TooltipProvider } from "@pi-desktop/desktop-ui/components/ui/tooltip";
import {
  AssistantRuntimeProvider,
  CompositeAttachmentAdapter,
  SimpleImageAttachmentAdapter,
  SimpleTextAttachmentAdapter,
} from "@assistant-ui/react";
import { usePiRuntime } from "@assistant-ui/react-pi";
import type { PiDesktopBootstrap, PiResources } from "@pi-desktop/contracts";
import { useEffect, useMemo, useState, type FC } from "react";
import { useTranslation } from "react-i18next";

import { BrowserPiClient } from "~/runtime/browser-pi-client";

type PiWebView = "chat" | "resources" | "settings";

const hasConnection = (client: BrowserPiClient) =>
  client.getConnections().some(
    (connection) =>
      connection.apiKey &&
      connection.baseUrl &&
      connection.modelId &&
      connection.provider,
  );

const readTheme = (): PiDesktopTheme => {
  const stored = window.localStorage.getItem("pi-desktop-theme");
  if (stored === "dark" || stored === "light") return stored;
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
};

const browserResources = (client: BrowserPiClient): PiResources => ({
  global: [
    ...client.resources.skills.map((skill) => ({
      displayName: skill.name,
      effectiveEnabled: true,
      inherited: false,
      origin: "top-level" as const,
      path: skill.filePath,
      resourceType: "skill" as const,
      scope: "user" as const,
      source: "auto",
      state: "load" as const,
    })),
    ...client.resources.promptTemplates.map((template) => ({
      displayName: template.name,
      effectiveEnabled: true,
      inherited: false,
      origin: "top-level" as const,
      path: `/prompts/${template.name}.md`,
      resourceType: "prompt" as const,
      scope: "user" as const,
      source: "auto",
      state: "load" as const,
    })),
  ],
  project: [],
});

export default function App() {
  const { i18n, t } = useTranslation();
  const client = useMemo(() => new BrowserPiClient(), []);
  const [view, setView] = useState<PiWebView>(() =>
    hasConnection(client) ? "chat" : "settings");
  const [settingsSection, setSettingsSection] =
    useState<PiSettingsSection>("providers");
  const [theme, setTheme] = useState<PiDesktopTheme>(readTheme);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [modelRevision, setModelRevision] = useState(0);
  const [workspaceRevision, setWorkspaceRevision] = useState(0);
  const [expandedProjectPaths, setExpandedProjectPaths] =
    useState<ReadonlySet<string>>(() => new Set());
  const [pendingModel, setPendingModel] = useState(() => {
    const connection = client.getConnection();
    return connection.modelId
      ? { modelId: connection.modelId, provider: connection.provider }
      : null;
  });

  useEffect(
    () => client.workspace.subscribe(() =>
      setWorkspaceRevision((value) => value + 1)),
    [client],
  );

  useEffect(() => {
    document.title = t("web.name");
  }, [t]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    window.localStorage.setItem("pi-desktop-theme", theme);
  }, [theme]);

  const attachmentAdapter = useMemo(
    () => new CompositeAttachmentAdapter([
      new SimpleImageAttachmentAdapter(),
      new SimpleTextAttachmentAdapter(),
    ]),
    [],
  );
  const runtime = usePiRuntime({
    adapters: { attachments: attachmentAdapter },
    client,
    includeArchived: true,
    onError: (reason) =>
      setRuntimeError(reason instanceof Error ? reason.message : String(reason)),
    workspacePath: "browser",
  });

  const connectionSettings = useMemo<PiModelConnectionSettings>(() => ({
    load: () => ({
      active: client.getActiveConnectionIndex(),
      connections: client.getConnections(),
    }),
    save: (connections, active) => {
      client.updateConnections(connections, active);
      const connection = client.getConnection();
      setPendingModel(connection.modelId
        ? { modelId: connection.modelId, provider: connection.provider }
        : null);
      setModelRevision((value) => value + 1);
    },
  }), [client]);

  const resourcesSource = useMemo<PiResourcesSource>(() => ({
    import: async (resourceType) => {
      if (resourceType === "skill") await client.resources.importSkills();
      else if (resourceType === "prompt") {
        await client.resources.importPromptTemplates();
      }
    },
    list: async () => browserResources(client),
    resourceTypes: ["skill", "prompt"],
    scopes: ["global"],
    subscribe: (listener) => client.resources.subscribe(listener),
  }), [client]);

  const sessionActions = useMemo<PiSessionActionsAdapter>(() => ({
    compact: (threadId, instructions) =>
      client.compactThread(threadId, instructions),
    export: (threadId, format) => client.exportThread(threadId, format),
    import: () => client.importThread(),
  }), [client]);
  const SessionActions = useMemo<FC<{ title: string; workspacePath: string }>>(
    () => function BrowserPiSessionActions(props) {
      return <PiSessionActions {...props} adapter={sessionActions} />;
    },
    [sessionActions],
  );

  void workspaceRevision;
  const projectPath = client.workspace.name ? `/${client.workspace.name}` : null;
  const bootstrap: PiDesktopBootstrap = {
    defaultWorkspacePath: "browser",
    effectiveWorkspacePath: "browser",
    pinnedThreadIds: [],
    recentWorkspacePaths: [],
    workspacePath: projectPath,
  };

  const chooseWorkspace = () => {
    void client.workspace.choose().catch((reason: unknown) =>
      setRuntimeError(reason instanceof Error ? reason.message : String(reason)));
  };

  const importSession = () => {
    void client.importThread().then((threadId) => {
      if (!threadId) return;
      setView("chat");
      return runtime.threads.switchToThread(threadId);
    }).catch((reason: unknown) =>
      setRuntimeError(reason instanceof Error ? reason.message : String(reason)));
  };

  return (
    <TooltipProvider>
      <AssistantRuntimeProvider runtime={runtime}>
        <PiResizableLayout
          sidebar={view === "settings" ? (
            <PiSettingsSidebar
              onBack={() => setView("chat")}
              onSectionChange={setSettingsSection}
              section={settingsSection}
              sections={["appearance", "providers"]}
            />
          ) : (
            <ThreadList
              activeView={view}
              bootstrap={bootstrap}
              client={client}
              expandedProjectPaths={expandedProjectPaths}
              onChooseWorkspace={chooseWorkspace}
              onError={setRuntimeError}
              onExpandedProjectPathsChange={setExpandedProjectPaths}
              onImportSession={importSession}
              onOpenChat={() => setView("chat")}
              onOpenExtensions={() => undefined}
              onOpenResources={() => setView("resources")}
              onOpenSettings={() => setView("settings")}
              onPinnedChange={() => undefined}
              onSelectWorkspace={() => {
                setView("chat");
                void runtime.threads.switchToNewThread();
              }}
              showArchived
              showExtensions={false}
              showPin={false}
              switchingWorkspacePath={undefined}
            />
          )}
        >
          {view === "chat" ? (
            <Thread
              bootstrap={bootstrap}
              client={client}
              key={modelRevision}
              listCommands={() => client.listCommands()}
              listFileReferences={(workspacePath, query) =>
                client.listFileReferences(workspacePath, query)}
              onChooseWorkspace={chooseWorkspace}
              onPendingModelChange={(model) => {
                client.selectDefaultModel(model.provider, model.modelId);
                setPendingModel(model);
              }}
              onSelectWorkspace={(workspacePath) => {
                if (workspacePath !== null) chooseWorkspace();
              }}
              pendingModel={pendingModel}
              platform="browser"
              SessionActions={SessionActions}
              switchingWorkspacePath={undefined}
            />
          ) : view === "resources" ? (
            <PiResourcesPage
              onAddProject={chooseWorkspace}
              onProjectChange={() => undefined}
              projectPath={projectPath}
              projectPaths={projectPath ? [projectPath] : []}
              source={resourcesSource}
              switchingProjectPath={undefined}
              workspacePath="browser"
            />
          ) : (
            <PiSettingsPage
              connectionSettings={connectionSettings}
              onLocaleChange={(locale) => {
                window.localStorage.setItem("pi-desktop-locale", locale);
                void i18n.changeLanguage(locale);
              }}
              onThemeChange={setTheme}
              section={settingsSection}
              theme={theme}
              workspacePath="browser"
            />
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
      </AssistantRuntimeProvider>
    </TooltipProvider>
  );
}
