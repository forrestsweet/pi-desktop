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
import { Switch } from "@/components/ui/switch";
import { PI_DESKTOP_LOCALES, type PiDesktopLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import type {
  PiAgentSettings,
  PiProviderAuthEvent,
  PiProviderAuthPrompt,
  PiProviderInfo,
} from "@pi-desktop/contracts";
import {
  ArrowLeftIcon,
  CheckIcon,
  SettingsIcon,
  ExternalLinkIcon,
  KeyRoundIcon,
  LanguagesIcon,
  LoaderCircleIcon,
  LogOutIcon,
  MoonIcon,
  PaletteIcon,
  PlusIcon,
  SunIcon,
  Trash2Icon,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FC,
  type FormEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";

export type PiDesktopTheme = "dark" | "light";
export type PiSettingsSection = "general" | "appearance" | "providers";

export type PiModelConnection = {
  apiKey: string;
  baseUrl: string;
  custom: boolean;
  modelId: string;
  provider: string;
  supportsThinking: boolean;
};

export type PiModelProviderDefinition = {
  baseUrl: string;
  id: string;
  models: readonly {
    id: string;
    name: string;
    supportsThinking: boolean;
  }[];
  name: string;
};

export type PiModelConnectionSettings = {
  load: () => {
    active: number;
    connections: readonly PiModelConnection[];
    providers: readonly PiModelProviderDefinition[];
  };
  save: (connections: readonly PiModelConnection[], active: number) => void;
};

const settingsItems: readonly {
  icon: typeof PaletteIcon;
  id: PiSettingsSection;
  label: "settings.title" | "settings.appearance" | "settings.providers";
}[] = [
  { icon: PaletteIcon, id: "appearance", label: "settings.appearance" },
  { icon: SettingsIcon, id: "general", label: "settings.title" },
  { icon: KeyRoundIcon, id: "providers", label: "settings.providers" },
];

export const PiSettingsSidebar: FC<{
  onBack: () => void;
  onSectionChange: (section: PiSettingsSection) => void;
  section: PiSettingsSection;
  sections?: readonly PiSettingsSection[];
}> = ({ onBack, onSectionChange, section, sections }) => {
  const { t } = useTranslation();
  const visibleItems = sections
    ? settingsItems.filter((item) => sections.includes(item.id))
    : settingsItems;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pi-window-drag flex h-20 shrink-0 items-end gap-1 px-2 pb-3 pt-10">
        <Button
          aria-label={t("settings.backToApp")}
          className="pi-window-no-drag text-sidebar-foreground h-8 justify-start gap-2.5 rounded-md px-2 text-sm font-semibold [&_svg]:size-4 [&_svg]:stroke-2"
          onClick={onBack}
          title={t("settings.backToApp")}
          type="button"
          variant="ghost"
        >
          <ArrowLeftIcon className="text-muted-foreground" />
          {t("settings.backToApp")}
        </Button>
      </div>
      <nav className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-2 pb-3">
        <div className="text-muted-foreground px-2 pb-1 pt-2 text-xs">{t("settings.desktopGroup")}</div>
        {visibleItems.filter((item) => item.id === "appearance").map((item) => {
          const Icon = item.icon;
          const selected = item.id === section;
          return (
            <Button
              aria-current={selected ? "page" : undefined}
              className={cn(
                "pi-window-no-drag text-sidebar-foreground h-8 justify-start gap-2.5 rounded-md px-2 text-sm [&_svg]:size-4 [&_svg]:stroke-2",
                selected && "bg-sidebar-accent text-sidebar-accent-foreground",
              )}
              key={item.id}
              onClick={() => onSectionChange(item.id)}
              type="button"
              variant="ghost"
            >
              <Icon className="text-muted-foreground" />
              {t(item.label)}
            </Button>
          );
        })}
        <div className="text-muted-foreground px-2 pb-1 pt-5 text-xs">Pi</div>
        {visibleItems.filter((item) => item.id !== "appearance").map((item) => {
          const Icon = item.icon;
          const selected = item.id === section;
          return (
            <Button
              aria-current={selected ? "page" : undefined}
              className={cn(
                "pi-window-no-drag text-sidebar-foreground h-8 justify-start gap-2.5 rounded-md px-2 text-sm [&_svg]:size-4 [&_svg]:stroke-2",
                selected && "bg-sidebar-accent text-sidebar-accent-foreground",
              )}
              key={item.id}
              onClick={() => onSectionChange(item.id)}
              type="button"
              variant="ghost"
            >
              <Icon className="text-muted-foreground" />
              {t(item.label)}
            </Button>
          );
        })}
      </nav>
    </div>
  );
};

export const PiSettingsPage: FC<{
  connectionSettings?: PiModelConnectionSettings;
  onLocaleChange: (locale: PiDesktopLocale) => void;
  onThemeChange: (theme: PiDesktopTheme) => void;
  section: PiSettingsSection;
  theme: PiDesktopTheme;
  workspacePath: string;
}> = ({ connectionSettings, onLocaleChange, onThemeChange, section, theme, workspacePath }) => {
  const contentRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [section]);

  return (
    <main className="no-scrollbar h-full min-h-0 w-full min-w-0 overflow-x-hidden overflow-y-auto" ref={contentRef}>
      {section === "general" ? <GeneralSettings workspacePath={workspacePath} /> : null}
      {section === "providers" ? (
        connectionSettings
          ? <ModelConnectionSettings settings={connectionSettings} />
          : <ProviderSettings workspacePath={workspacePath} />
      ) : null}
      {section === "appearance" ? <AppearanceSettings
        onLocaleChange={onLocaleChange}
        onThemeChange={onThemeChange}
        theme={theme}
      /> : null}
    </main>
  );
};

const emptyModelConnection = (): PiModelConnection => ({
  apiKey: "",
  baseUrl: "https://api.openai.com/v1",
  custom: true,
  modelId: "",
  provider: "openai",
  supportsThinking: false,
});

const ModelConnectionSettings: FC<{
  settings: PiModelConnectionSettings;
}> = ({ settings }) => {
  const { t } = useTranslation();
  const initial = settings.load();
  const providers = initial.providers;
  const [connections, setConnections] = useState<PiModelConnection[]>(() =>
    initial.connections.map((connection) => ({ ...connection })),
  );
  const [active, setActive] = useState(initial.active);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState<PiModelConnection | null>(null);

  const persist = (
    nextConnections: readonly PiModelConnection[],
    nextActive: number,
  ) => {
    setConnections(nextConnections.map((connection) => ({ ...connection })));
    setActive(nextActive);
    settings.save(nextConnections, nextActive);
  };

  const edit = (index: number) => {
    setEditingIndex(index);
    setDraft({ ...connections[index]! });
  };

  const configureProvider = (provider: PiModelProviderDefinition) => {
    const index = connections.findIndex((connection) =>
      !connection.custom && connection.provider === provider.id);
    if (index >= 0) {
      edit(index);
      return;
    }
    const model = provider.models[0];
    setEditingIndex(connections.length);
    setDraft({
      apiKey: "",
      baseUrl: provider.baseUrl,
      custom: false,
      modelId: model?.id ?? "",
      provider: provider.id,
      supportsThinking: model?.supportsThinking ?? false,
    });
  };

  const add = () => {
    setEditingIndex(connections.length);
    setDraft(emptyModelConnection());
  };

  const saveDraft = () => {
    if (!draft || editingIndex === null) return;
    const normalized = {
      ...draft,
      apiKey: draft.apiKey.trim(),
      baseUrl: draft.baseUrl.trim(),
      modelId: draft.modelId.trim(),
      provider: draft.provider.trim(),
    };
    const next = editingIndex < connections.length
      ? connections.map((connection, index) =>
          index === editingIndex ? normalized : connection)
      : [...connections, normalized];
    persist(next, connections.length === 0 ? 0 : active);
    setDraft(null);
    setEditingIndex(null);
  };

  const remove = (index: number) => {
    const next = connections.filter((_, candidate) => candidate !== index);
    const nextActive = active === index
      ? Math.max(0, index - 1)
      : active > index ? active - 1 : active;
    persist(next, nextActive);
  };

  const updateDraft = <Key extends keyof PiModelConnection>(
    key: Key,
    value: PiModelConnection[Key],
  ) => setDraft((current) => current ? { ...current, [key]: value } : current);

  const draftReady = Boolean(
    draft?.apiKey.trim() &&
    draft.baseUrl.trim() &&
    draft.modelId.trim() &&
    draft.provider.trim(),
  );
  const providerRows = providers.map((provider) => ({
    connectionIndex: connections.findIndex((connection) =>
      !connection.custom && connection.provider === provider.id),
    provider,
  }));
  const customRows = connections.flatMap((connection, connectionIndex) =>
    connection.custom ? [{ connection, connectionIndex }] : []);
  const draftProvider = draft && !draft.custom
    ? providers.find((provider) => provider.id === draft.provider)
    : undefined;

  return (
    <section className="mx-auto grid min-h-full w-full min-w-0 max-w-4xl content-start gap-10 px-10 py-10">
      <h1 className="text-2xl font-semibold tracking-normal">{t("settings.providers")}</h1>
      <SettingsGroup
        description={t("web.builtinProvidersDescription")}
        title={t("settings.authenticationGroup")}
      >
        {providerRows.map(({ connectionIndex, provider }) => {
          const connection = connectionIndex >= 0
            ? connections[connectionIndex]
            : undefined;
          return (
            <div className="flex min-h-14 items-center gap-4 px-4 py-3" key={provider.id}>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {provider.name}
                </div>
                <div className="text-muted-foreground truncate text-xs">
                  {connection ? connection.modelId : provider.id}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {connection && active === connectionIndex ? (
                  <span className="text-muted-foreground flex items-center gap-1.5 px-2 text-xs">
                    <CheckIcon className="size-3.5" />
                    {t("web.activeModel")}
                  </span>
                ) : connection ? (
                  <Button
                    onClick={() => persist(connections, connectionIndex)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t("web.useModel")}
                  </Button>
                ) : null}
                <Button
                  onClick={() => configureProvider(provider)}
                  size="sm"
                  type="button"
                  variant={connection && active === connectionIndex ? "ghost" : "outline"}
                >
                  {connection ? t("web.configure") : t("web.addApiKey")}
                </Button>
                {connection ? (
                  <Button
                    aria-label={t("web.removeModel")}
                    onClick={() => remove(connectionIndex)}
                    size="icon-sm"
                    title={t("web.removeModel")}
                    type="button"
                    variant="ghost"
                  >
                    <Trash2Icon />
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
        {customRows.map(({ connection, connectionIndex }) => (
          <div
            className="flex min-h-14 items-center gap-4 px-4 py-3"
            key={`custom:${connection.provider}:${connectionIndex}`}
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">
                {connection.provider}
              </div>
              <div className="text-muted-foreground truncate text-xs">
                {connection.modelId}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {active === connectionIndex ? (
                <span className="text-muted-foreground flex items-center gap-1.5 px-2 text-xs">
                  <CheckIcon className="size-3.5" />
                  {t("web.activeModel")}
                </span>
              ) : (
                <Button
                  onClick={() => persist(connections, connectionIndex)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {t("web.useModel")}
                </Button>
              )}
              <Button
                onClick={() => edit(connectionIndex)}
                size="sm"
                type="button"
                variant="ghost"
              >
                {t("web.configure")}
              </Button>
              <Button
                aria-label={t("web.removeModel")}
                onClick={() => remove(connectionIndex)}
                size="icon-sm"
                title={t("web.removeModel")}
                type="button"
                variant="ghost"
              >
                <Trash2Icon />
              </Button>
            </div>
          </div>
        ))}
      </SettingsGroup>
      <div className="flex items-center justify-between gap-4">
        <Button onClick={add} type="button" variant="outline">
          <PlusIcon />
          {t("web.addCustomProvider")}
        </Button>
        <p className="text-muted-foreground text-xs">{t("web.apiKeyHint")}</p>
      </div>

      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setDraft(null);
            setEditingIndex(null);
          }
        }}
        open={draft !== null}
      >
        <DialogContent>
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault();
              saveDraft();
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {draftProvider?.name ?? t("web.configure")}
              </DialogTitle>
              <DialogDescription>{t("web.browserProviderDescription")}</DialogDescription>
            </DialogHeader>
            {draft ? (
              <div className="grid gap-4">
                {draft.custom ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1.5 text-sm">
                      <span>{t("web.provider")}</span>
                      <Input
                        autoFocus
                        onChange={(event) => updateDraft("provider", event.target.value)}
                        value={draft.provider}
                      />
                    </label>
                    <label className="grid gap-1.5 text-sm">
                      <span>{t("web.modelId")}</span>
                      <Input
                        onChange={(event) => updateDraft("modelId", event.target.value)}
                        value={draft.modelId}
                      />
                    </label>
                  </div>
                ) : (
                  <label className="grid gap-1.5 text-sm">
                    <span>{t("web.modelId")}</span>
                    <Select
                      onValueChange={(value) => {
                        const model = draftProvider?.models.find((candidate) => candidate.id === value);
                        if (!model) return;
                        setDraft((current) => current ? {
                          ...current,
                          modelId: model.id,
                          supportsThinking: model.supportsThinking,
                        } : current);
                      }}
                      value={draft.modelId}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue>
                          {draftProvider?.models.find((model) =>
                            model.id === draft.modelId)?.name ?? draft.modelId}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {draftProvider?.models.map((model) => (
                          <SelectItem key={model.id} value={model.id}>
                            {model.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                )}
                {draft.custom ? (
                  <label className="grid gap-1.5 text-sm">
                    <span>{t("web.baseUrl")}</span>
                    <Input
                      inputMode="url"
                      onChange={(event) => updateDraft("baseUrl", event.target.value)}
                      value={draft.baseUrl}
                    />
                  </label>
                ) : null}
                <label className="grid gap-1.5 text-sm">
                  <span>{t("web.apiKey")}</span>
                  <Input
                    autoComplete="off"
                    autoFocus={!draft.custom}
                    onChange={(event) => updateDraft("apiKey", event.target.value)}
                    type="password"
                    value={draft.apiKey}
                  />
                </label>
                {draft.custom ? (
                  <div className="flex min-h-10 items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium">{t("model.thinking")}</div>
                      <div className="text-muted-foreground text-xs">
                        {draft.supportsThinking
                          ? t("web.thinkingEnabled")
                          : t("web.thinkingDisabled")}
                      </div>
                    </div>
                    <Switch
                      aria-label={t("model.thinking")}
                      checked={draft.supportsThinking}
                      onCheckedChange={(checked) => updateDraft("supportsThinking", checked)}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
            <DialogFooter>
              <Button
                onClick={() => {
                  setDraft(null);
                  setEditingIndex(null);
                }}
                type="button"
                variant="outline"
              >
                {t("common.cancel")}
              </Button>
              <Button disabled={!draftReady} type="submit">
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
};

const GeneralSettings: FC<{ workspacePath: string }> = ({ workspacePath }) => {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<PiAgentSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    window.piDesktop.listAgentSettings(workspacePath).then(
      (value) => { if (active) setSettings(value); },
      (reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); },
    );
    return () => { active = false; };
  }, [workspacePath]);

  const update = <Key extends keyof PiAgentSettings,>(
    key: Key,
    value: PiAgentSettings[Key],
  ) => {
    if (!settings || saving) return;
    const next = { ...settings, [key]: value };
    setSaving(true);
    setError(null);
    void window.piDesktop.updateAgentSettings(workspacePath, next).then(
      setSettings,
      (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)),
    ).finally(() => setSaving(false));
  };

  return (
    <section className="mx-auto grid min-h-full w-full min-w-0 max-w-4xl content-start gap-10 px-10 py-10">
      <h1 className="text-2xl font-semibold tracking-normal">{t("settings.title")}</h1>
      {error ? <button className="text-destructive text-left text-sm" onClick={() => setError(null)} type="button">{error}</button> : null}
      {!settings ? (
        <div className="text-muted-foreground flex items-center gap-2 text-sm">
          <LoaderCircleIcon className="size-4 animate-spin" />
          {t("settings.loadingGeneral")}
        </div>
      ) : (
        <>
          <SettingsGroup title={t("settings.compactionGroup")}>
          <SettingsRow description={t("settings.autoCompactionDescription")} label={t("settings.autoCompaction")}>
            <BooleanSetting disabled={saving} label={t("settings.autoCompaction")} onChange={(value) => update("autoCompaction", value)} value={settings.autoCompaction} />
          </SettingsRow>
          </SettingsGroup>

          <SettingsGroup title={t("settings.messageDeliveryGroup")}>
          <SettingsRow description={t("settings.steeringModeDescription")} label={t("settings.steeringMode")}>
            <SettingSelect disabled={saving} onChange={(value) => update("steeringMode", value as PiAgentSettings["steeringMode"])} options={[
              { label: t("settings.deliveryAll"), value: "all" },
              { label: t("settings.deliveryOneAtATime"), value: "one-at-a-time" },
            ]} value={settings.steeringMode} />
          </SettingsRow>
          <SettingsRow description={t("settings.followUpModeDescription")} label={t("settings.followUpMode")}>
            <SettingSelect disabled={saving} onChange={(value) => update("followUpMode", value as PiAgentSettings["followUpMode"])} options={[
              { label: t("settings.deliveryAll"), value: "all" },
              { label: t("settings.deliveryOneAtATime"), value: "one-at-a-time" },
            ]} value={settings.followUpMode} />
          </SettingsRow>
          <SettingsRow description={t("settings.transportDescription")} label={t("settings.transport")}>
            <SettingSelect disabled={saving} onChange={(value) => update("transport", value as PiAgentSettings["transport"])} options={[
              { label: "auto", value: "auto" },
              { label: "sse", value: "sse" },
              { label: "websocket", value: "websocket" },
              { label: "websocket-cached", value: "websocket-cached" },
            ]} value={settings.transport} />
          </SettingsRow>
          </SettingsGroup>

          <SettingsGroup title={t("settings.terminalAndImagesGroup")}>
          <SettingsRow description={t("settings.autoResizeImagesDescription")} label={t("settings.autoResizeImages")}>
            <BooleanSetting disabled={saving} label={t("settings.autoResizeImages")} onChange={(value) => update("autoResizeImages", value)} value={settings.autoResizeImages} />
          </SettingsRow>
          <SettingsRow description={t("settings.blockImagesDescription")} label={t("settings.blockImages")}>
            <BooleanSetting disabled={saving} label={t("settings.blockImages")} onChange={(value) => update("blockImages", value)} value={settings.blockImages} />
          </SettingsRow>
          </SettingsGroup>

          <SettingsGroup title={t("settings.resourcesGroup")}>
          <SettingsRow description={t("settings.skillCommandsDescription")} label={t("settings.skillCommands")}>
            <BooleanSetting disabled={saving} label={t("settings.skillCommands")} onChange={(value) => update("enableSkillCommands", value)} value={settings.enableSkillCommands} />
          </SettingsRow>
          </SettingsGroup>

          <SettingsGroup title={t("settings.projectTrustGroup")}>
          <SettingsRow description={t("settings.defaultProjectTrustDescription")} label={t("settings.defaultProjectTrust")}>
            <SettingSelect disabled={saving} onChange={(value) => update("defaultProjectTrust", value as PiAgentSettings["defaultProjectTrust"])} options={[
              { label: t("settings.projectTrustAsk"), value: "ask" },
              { label: t("settings.projectTrustAlways"), value: "always" },
              { label: t("settings.projectTrustNever"), value: "never" },
            ]} value={settings.defaultProjectTrust} />
          </SettingsRow>
          </SettingsGroup>

          <SettingsGroup title={t("settings.retryGroup")}>
          <SettingsRow description={t("settings.retryDescription")} label={t("settings.retry")}>
            <BooleanSetting disabled={saving} label={t("settings.retry")} onChange={(value) => update("retryEnabled", value)} value={settings.retryEnabled} />
          </SettingsRow>
          </SettingsGroup>

          <SettingsGroup title={t("settings.telemetryAndUpdateChecksGroup")}>
          <SettingsRow description={t("settings.installTelemetryDescription")} label={t("settings.installTelemetry")}>
            <BooleanSetting disabled={saving} label={t("settings.installTelemetry")} onChange={(value) => update("enableInstallTelemetry", value)} value={settings.enableInstallTelemetry} />
          </SettingsRow>
          </SettingsGroup>
        </>
      )}
    </section>
  );
};

const BooleanSetting: FC<{
  disabled: boolean;
  label: string;
  onChange: (value: boolean) => void;
  value: boolean;
}> = ({ disabled, label, onChange, value }) => (
  <Switch
    aria-label={label}
    checked={value}
    disabled={disabled}
    onCheckedChange={onChange}
  />
);

const SettingSelect: FC<{
  disabled: boolean;
  onChange: (value: string) => void;
  options: readonly { label: string; value: string }[];
  value: string;
}> = ({ disabled, onChange, options, value }) => (
  <Select disabled={disabled} onValueChange={(next) => { if (next !== null) onChange(next); }} value={value}>
    <SelectTrigger size="sm">
      <SelectValue>{options.find((option) => option.value === value)?.label}</SelectValue>
    </SelectTrigger>
    <SelectContent align="end">
      {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
    </SelectContent>
  </Select>
);

const ProviderSettings: FC<{ workspacePath: string }> = ({ workspacePath }) => {
  const { t } = useTranslation();
  const [providers, setProviders] = useState<readonly PiProviderInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [auth, setAuth] = useState<{
    event?: PiProviderAuthEvent;
    flowId: string;
    provider: PiProviderInfo;
  } | null>(null);
  const [authValue, setAuthValue] = useState("");
  const cancelledFlows = useRef(new Set<string>());

  const load = () => {
    setLoading(true);
    setError(null);
    void window.piDesktop.listProviders(workspacePath).then(
      (value) => setProviders(value),
      (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)),
    ).finally(() => setLoading(false));
  };

  useEffect(load, [workspacePath]);
  useEffect(() => window.piDesktop.onProviderAuthEvent((event) => {
    setAuth((current) => current?.flowId === event.flowId
      ? { ...current, event }
      : current);
    setAuthValue("");
  }), []);

  const closeAuth = () => {
    if (auth) {
      cancelledFlows.current.add(auth.flowId);
      window.piDesktop.cancelProviderAuth(auth.flowId);
    }
    setAuth(null);
    setAuthValue("");
  };

  const login = (provider: PiProviderInfo, authType: "api_key" | "oauth") => {
    const flowId = crypto.randomUUID();
    setAuth({ flowId, provider });
    setError(null);
    void window.piDesktop.loginProvider({
      authType,
      flowId,
      providerId: provider.id,
      workspacePath,
    }).then(() => {
      cancelledFlows.current.delete(flowId);
      setAuth((current) => current?.flowId === flowId ? null : current);
      load();
    }, (reason: unknown) => {
      if (cancelledFlows.current.delete(flowId)) return;
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(message);
      setAuth((current) => current?.flowId === flowId ? null : current);
    });
  };

  const logout = (provider: PiProviderInfo) => {
    setError(null);
    void window.piDesktop.logoutProvider(workspacePath, provider.id).then(load, (reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  };

  const submitPrompt = (event: FormEvent) => {
    event.preventDefault();
    if (!auth || auth.event?.type !== "prompt" || authValue.length === 0) return;
    window.piDesktop.respondProviderAuth(
      auth.flowId,
      auth.event.promptId,
      authValue,
    );
  };

  return (
    <section className="mx-auto grid min-h-full w-full min-w-0 max-w-4xl content-start gap-10 px-10 py-10">
      <h1 className="text-2xl font-semibold tracking-normal">{t("settings.providers")}</h1>
      {error ? (
        <button className="text-destructive text-left text-sm" onClick={() => setError(null)} type="button">
          {error}
        </button>
      ) : null}
      {loading ? (
        <div className="text-muted-foreground flex items-center gap-2 text-sm">
          <LoaderCircleIcon className="size-4 animate-spin" />
          {t("settings.loadingProviders")}
        </div>
      ) : (
        <SettingsGroup description={t("settings.providersDescription")} title={t("settings.authenticationGroup")}>
          {providers.map((provider) => (
            <div className="flex min-h-14 items-center gap-4 px-4 py-3" key={provider.id}>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{provider.name}</div>
                <div className="text-muted-foreground truncate text-xs">
                  {provider.configured
                    ? t("settings.providerConfigured")
                    : provider.id}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {provider.methods.filter((method) => method.interactive).map((method) => (
                  <Button
                    key={method.type}
                    onClick={() => login(provider, method.type)}
                    size="sm"
                    type="button"
                    variant={provider.configured ? "ghost" : "outline"}
                  >
                    {method.label}
                  </Button>
                ))}
                {provider.credentialType ? (
                  <Button
                    aria-label={t("settings.logoutProvider")}
                    onClick={() => logout(provider)}
                    size="icon-sm"
                    title={t("settings.logoutProvider")}
                    type="button"
                    variant="ghost"
                  >
                    <LogOutIcon />
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </SettingsGroup>
      )}
      <Dialog onOpenChange={(open) => { if (!open) closeAuth(); }} open={auth !== null}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t("settings.loginProvider", { provider: auth?.provider.name ?? "" })}</DialogTitle>
            <DialogDescription>{t("settings.loginProviderDescription")}</DialogDescription>
          </DialogHeader>
          <ProviderAuthContent auth={auth} authValue={authValue} onAuthValueChange={setAuthValue} />
          <DialogFooter>
            <Button onClick={closeAuth} type="button" variant="outline">{t("common.cancel")}</Button>
            {auth?.event?.type === "prompt" ? (
              <Button disabled={authValue.length === 0} onClick={submitPrompt} type="button">
                {t("common.continue")}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

const ProviderAuthContent: FC<{
  auth: { event?: PiProviderAuthEvent } | null;
  authValue: string;
  onAuthValueChange: (value: string) => void;
}> = ({ auth, authValue, onAuthValueChange }) => {
  const event = auth?.event;
  if (!event) {
    return <LoaderCircleIcon className="text-muted-foreground size-4 animate-spin" />;
  }
  if (event.type === "prompt") {
    return (
      <form className="grid gap-3" onSubmit={(formEvent) => formEvent.preventDefault()}>
        <p className="text-sm">{event.prompt.message}</p>
        <AuthPromptControl prompt={event.prompt} value={authValue} onChange={onAuthValueChange} />
      </form>
    );
  }
  const notification = event.notification;
  if (notification.type === "auth_url") {
    return (
      <div className="grid gap-3 text-sm">
        {notification.instructions ? <p>{notification.instructions}</p> : null}
        <a className="text-primary inline-flex items-center gap-2 underline underline-offset-4" href={notification.url} rel="noreferrer" target="_blank">
          <ExternalLinkIcon className="size-4" />{notification.url}
        </a>
      </div>
    );
  }
  if (notification.type === "device_code") {
    return (
      <div className="grid gap-3 text-sm">
        <code className="bg-muted rounded-md px-3 py-2 text-center text-lg">{notification.userCode}</code>
        <a className="text-primary inline-flex items-center gap-2 underline underline-offset-4" href={notification.verificationUri} rel="noreferrer" target="_blank">
          <ExternalLinkIcon className="size-4" />{notification.verificationUri}
        </a>
      </div>
    );
  }
  if (notification.type === "info") {
    return (
      <div className="grid gap-2 text-sm">
        <p>{notification.message}</p>
        {notification.links?.map((link) => (
          <a className="text-primary underline underline-offset-4" href={link.url} key={link.url} rel="noreferrer" target="_blank">
            {link.label ?? link.url}
          </a>
        ))}
      </div>
    );
  }
  return <div className="text-muted-foreground flex items-center gap-2 text-sm"><LoaderCircleIcon className="size-4 animate-spin" />{notification.message}</div>;
};

const AuthPromptControl: FC<{
  onChange: (value: string) => void;
  prompt: PiProviderAuthPrompt;
  value: string;
}> = ({ onChange, prompt, value }) => {
  if (prompt.type === "select") {
    return (
      <div className="grid gap-1">
        {prompt.options.map((option) => (
          <Button
            className="h-auto min-h-8 justify-start whitespace-normal text-left"
            key={option.id}
            onClick={() => onChange(option.id)}
            type="button"
            variant={value === option.id ? "secondary" : "outline"}
          >
            <span className="grid gap-0.5"><span>{option.label}</span>{option.description ? <span className="text-muted-foreground text-xs font-normal">{option.description}</span> : null}</span>
          </Button>
        ))}
      </div>
    );
  }
  return (
    <Input
      autoFocus
      onChange={(event) => onChange(event.target.value)}
      placeholder={prompt.placeholder}
      type={prompt.type === "secret" ? "password" : "text"}
      value={value}
    />
  );
};

const AppearanceSettings: FC<{
  onLocaleChange: (locale: PiDesktopLocale) => void;
  onThemeChange: (theme: PiDesktopTheme) => void;
  theme: PiDesktopTheme;
}> = ({ onLocaleChange, onThemeChange, theme }) => {
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage as PiDesktopLocale;
  const labels: Record<PiDesktopLocale, string> = {
    "en-US": t("language.english"),
    "zh-CN": t("language.chinese"),
  };
  return (
    <section className="mx-auto grid min-h-full w-full min-w-0 max-w-4xl content-start gap-10 px-10 py-10">
      <h1 className="text-2xl font-semibold tracking-normal">{t("settings.appearance")}</h1>
      <SettingsGroup title={t("settings.interfaceGroup")}>
        <SettingsRow
          label={t("settings.theme")}
        >
          <div className="border-input bg-muted/30 flex items-center gap-1 rounded-lg border p-1">
            <ThemeOption checked={theme === "light"} icon={<SunIcon />} label={t("settings.light")} onClick={() => onThemeChange("light")} />
            <ThemeOption checked={theme === "dark"} icon={<MoonIcon />} label={t("settings.dark")} onClick={() => onThemeChange("dark")} />
          </div>
        </SettingsRow>
        <SettingsRow
          label={t("settings.language")}
        >
          <div className="border-input bg-muted/30 flex items-center gap-1 rounded-lg border p-1">
            {PI_DESKTOP_LOCALES.map((option) => (
              <Button
                aria-pressed={locale === option}
                className={cn("min-w-24 gap-2", locale === option && "bg-background text-foreground shadow-xs")}
                key={option}
                onClick={() => onLocaleChange(option)}
                size="sm"
                variant="ghost"
              >
                <LanguagesIcon className="size-3.5" />{labels[option]}
              </Button>
            ))}
          </div>
        </SettingsRow>
      </SettingsGroup>
    </section>
  );
};

const SettingsGroup: FC<{
  children: ReactNode;
  description?: string;
  title: string;
}> = ({ children, description, title }) => (
  <section className="grid min-w-0 gap-3">
    <div className="grid gap-1">
      <h2 className="text-sm font-medium">{title}</h2>
      {description ? <p className="text-muted-foreground text-xs leading-relaxed">{description}</p> : null}
    </div>
    <div className="divide-y rounded-xl border">{children}</div>
  </section>
);

const SettingsRow: FC<{
  children: ReactNode;
  description?: string;
  label: string;
}> = ({ children, description, label }) => (
  <div className="flex min-h-16 items-center gap-6 px-4 py-3">
    <div className="min-w-0 flex-1">
      <div className="text-sm font-medium">{label}</div>
      {description ? <div className="text-muted-foreground mt-0.5 text-xs">{description}</div> : null}
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const ThemeOption: FC<{
  checked: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}> = ({ checked, icon, label, onClick }) => (
  <Button
    aria-pressed={checked}
    className={cn("min-w-24 gap-2", checked && "bg-background text-foreground shadow-xs")}
    onClick={onClick}
    size="sm"
    type="button"
    variant="ghost"
  >
    <span className="[&_svg]:size-3.5">{icon}</span>
    {label}
  </Button>
);
