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
  modelId: string;
  provider: string;
  supportsThinking: boolean;
};

export type PiModelConnectionSettings = {
  load: () => {
    active: number;
    connections: readonly PiModelConnection[];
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
  modelId: "",
  provider: "openai",
  supportsThinking: false,
});

const ModelConnectionSettings: FC<{
  settings: PiModelConnectionSettings;
}> = ({ settings }) => {
  const { t } = useTranslation();
  const initial = settings.load();
  const [connections, setConnections] = useState<PiModelConnection[]>(() =>
    initial.connections.map((connection) => ({ ...connection })),
  );
  const [active, setActive] = useState(initial.active);
  const [saved, setSaved] = useState(false);

  const update = (
    index: number,
    key: keyof PiModelConnection,
    value: boolean | string,
  ) => {
    setSaved(false);
    setConnections((current) => current.map((connection, candidate) =>
      candidate === index ? { ...connection, [key]: value } : connection));
  };

  const save = () => {
    const normalized = connections.map((connection) => ({
      ...connection,
      apiKey: connection.apiKey.trim(),
      baseUrl: connection.baseUrl.trim(),
      modelId: connection.modelId.trim(),
      provider: connection.provider.trim(),
    }));
    settings.save(normalized, active);
    setConnections(normalized);
    setSaved(true);
  };

  return (
    <section className="mx-auto grid min-h-full w-full min-w-0 max-w-4xl content-start gap-10 px-10 py-10">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-normal">{t("settings.providers")}</h1>
        <Button
          disabled={connections.some((connection) =>
            !connection.apiKey.trim() || !connection.baseUrl.trim() ||
            !connection.modelId.trim() || !connection.provider.trim())}
          onClick={save}
          type="button"
        >
          {saved ? t("common.saved") : t("common.save")}
        </Button>
      </div>
      <SettingsGroup
        description={t("web.configurationDescription")}
        title={t("web.configurationTitle")}
      >
        {connections.map((connection, index) => (
          <div className="grid gap-4 px-4 py-4" key={index}>
            <div className="flex items-center justify-between gap-3">
              <Button
                className="min-w-0 justify-start"
                onClick={() => {
                  setActive(index);
                  setSaved(false);
                }}
                size="sm"
                type="button"
                variant={active === index ? "secondary" : "ghost"}
              >
                <span className="truncate">
                  {connection.provider}/{connection.modelId || t("web.unnamedModel")}
                </span>
              </Button>
              {connections.length > 1 ? (
                <Button
                  aria-label={t("web.removeModel")}
                  onClick={() => {
                    setSaved(false);
                    setConnections((current) => current.filter((_, candidate) => candidate !== index));
                    setActive((current) => current === index
                      ? Math.max(0, index - 1)
                      : current > index ? current - 1 : current);
                  }}
                  size="icon-xs"
                  title={t("web.removeModel")}
                  type="button"
                  variant="ghost"
                >
                  <Trash2Icon />
                </Button>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm">
                <span>{t("web.provider")}</span>
                <Input onChange={(event) => update(index, "provider", event.target.value)} value={connection.provider} />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span>{t("web.modelId")}</span>
                <Input onChange={(event) => update(index, "modelId", event.target.value)} value={connection.modelId} />
              </label>
            </div>
            <label className="grid gap-1.5 text-sm">
              <span>{t("web.baseUrl")}</span>
              <Input inputMode="url" onChange={(event) => update(index, "baseUrl", event.target.value)} value={connection.baseUrl} />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span>{t("web.apiKey")}</span>
              <Input autoComplete="off" onChange={(event) => update(index, "apiKey", event.target.value)} type="password" value={connection.apiKey} />
            </label>
            <Button
              className="w-fit"
              onClick={() => update(index, "supportsThinking", !connection.supportsThinking)}
              size="sm"
              type="button"
              variant={connection.supportsThinking ? "secondary" : "outline"}
            >
              {connection.supportsThinking ? t("web.thinkingEnabled") : t("web.thinkingDisabled")}
            </Button>
          </div>
        ))}
      </SettingsGroup>
      <div className="flex items-center justify-between gap-4">
        <Button
          onClick={() => {
            setConnections((current) => [...current, emptyModelConnection()]);
            setSaved(false);
          }}
          type="button"
          variant="outline"
        >
          <PlusIcon />
          {t("web.addModel")}
        </Button>
        <p className="text-muted-foreground text-xs">{t("web.apiKeyHint")}</p>
      </div>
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
