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
import { Textarea } from "@/components/ui/textarea";
import { ToastProvider } from "@/components/ui/toast";
import type { PiDesktopClient } from "@/bridge/pi-client";
import { useAui } from "@assistant-ui/react";
import { Toast } from "@base-ui/react/toast";
import {
  usePiHostUiRequests,
  usePiSession,
} from "@assistant-ui/react-pi";
import type {
  PiExtensionUiClientEvent,
  PiExtensionUiState,
} from "@pi-desktop/contracts";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";

const EMPTY_EXTENSION_UI_STATE: PiExtensionUiState = {
  statuses: [],
  widgets: [],
};

const PiExtensionUiContext = createContext<PiExtensionUiState>(
  EMPTY_EXTENSION_UI_STATE,
);

const usePiExtensionUiState = () => useContext(PiExtensionUiContext);

export const PiHostUiProvider: FC<{
  children: ReactNode;
  client: PiDesktopClient;
}> = ({ children, client }) => {
  const { t } = useTranslation();
  return (
    <ToastProvider closeLabel={t("hostUi.notification.dismiss")} limit={3}>
      <PiExtensionUiController client={client}>
        {children}
        <PiHostUi />
      </PiExtensionUiController>
    </ToastProvider>
  );
};

const PiExtensionUiController: FC<{
  children: ReactNode;
  client: PiDesktopClient;
}> = ({ children, client }) => {
  const { t } = useTranslation();
  const aui = useAui();
  const sessionId = usePiSession()?.id;
  const toastManager = Toast.useToastManager();
  const pendingStartupEvents = useRef<PiExtensionUiClientEvent[]>([]);
  const [eventState, setEventState] = useState<{
    state: PiExtensionUiState;
    threadId: string;
  }>();
  const state = useMemo(() => {
    if (!sessionId) return EMPTY_EXTENSION_UI_STATE;
    if (eventState?.threadId === sessionId) return eventState.state;
    return client.getExtensionUiState(sessionId) ?? EMPTY_EXTENSION_UI_STATE;
  }, [client, eventState, sessionId]);

  const applyEvent = useCallback(
    (event: PiExtensionUiClientEvent) => {
      if (event.type === "pi_extension_ui_state") {
        setEventState({ state: event.state, threadId: event.threadId });
        return;
      }
      if (event.type === "pi_extension_ui_set_editor_text") {
        aui.thread.composer().setText(event.text);
        return;
      }
      toastManager.add({
        description: event.message,
        priority: event.notifyType === "error" ? "high" : "low",
        title: t(`hostUi.notification.${event.notifyType}`),
        type: event.notifyType,
      });
    },
    [aui, t, toastManager],
  );

  useEffect(
    () =>
      client.subscribeToExtensionUi((event) => {
        if (event.threadId === sessionId) {
          applyEvent(event);
          return;
        }
        if (
          sessionId === undefined &&
          event.type !== "pi_extension_ui_state"
        ) {
          pendingStartupEvents.current.push(event);
        }
      }),
    [applyEvent, client, sessionId],
  );

  useEffect(() => {
    if (!sessionId || pendingStartupEvents.current.length === 0) return;
    const matching = pendingStartupEvents.current.filter(
      (event) => event.threadId === sessionId,
    );
    pendingStartupEvents.current = [];
    for (const event of matching) applyEvent(event);
  }, [applyEvent, sessionId]);

  useEffect(() => {
    window.piDesktop.setWindowTitle(state.title ?? t("app.name"));
  }, [state.title, t]);

  return (
    <PiExtensionUiContext.Provider value={state}>
      {children}
    </PiExtensionUiContext.Provider>
  );
};

export const PiExtensionWidgets: FC<{
  placement: "aboveEditor" | "belowEditor";
}> = ({ placement }) => {
  const widgets = usePiExtensionUiState().widgets.filter(
    (widget) => widget.placement === placement,
  );
  if (widgets.length === 0) return null;
  return (
    <div className="text-muted-foreground flex flex-col gap-1 px-2 text-xs">
      {widgets.map((widget) => (
        <div className="whitespace-pre-wrap wrap-break-word" key={widget.key}>
          {widget.lines.join("\n")}
        </div>
      ))}
    </div>
  );
};

export const PiExtensionStatuses: FC = () => {
  const statuses = usePiExtensionUiState().statuses;
  if (statuses.length === 0) return null;
  return (
    <div
      className="text-muted-foreground flex flex-wrap gap-x-2 gap-y-1 px-2 text-xs"
      role="status"
    >
      {statuses.map((status) => (
        <span className="whitespace-pre-wrap" key={status.key}>
          {status.text}
        </span>
      ))}
    </div>
  );
};

export function PiHostUi() {
  const { t } = useTranslation();
  const { requests, respond } = usePiHostUiRequests();
  const request = requests[0];
  const [value, setValue] = useState("");

  useEffect(() => {
    setValue(request?.kind === "editor" ? (request.prefill ?? "") : "");
  }, [request]);

  if (!request) return null;

  const dismiss = () => {
    if (request.kind === "confirm") {
      void respond({ requestId: request.id, confirmed: false });
    } else {
      void respond({ requestId: request.id, dismissed: true });
    }
  };
  const submit = () => {
    if (request.kind === "confirm") {
      void respond({ requestId: request.id, confirmed: true });
    } else {
      void respond({ requestId: request.id, value });
    }
  };

  return (
    <Dialog open>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{request.title}</DialogTitle>
          {request.kind === "confirm" ? (
            <DialogDescription>{request.message}</DialogDescription>
          ) : null}
        </DialogHeader>

        {request.kind === "select" ? (
          <div className="flex flex-col gap-2">
            {request.options.map((option) => (
              <Button
                className="justify-start"
                key={option}
                onClick={() => {
                  void respond({ requestId: request.id, value: option });
                }}
                type="button"
                variant="outline"
              >
                {option}
              </Button>
            ))}
          </div>
        ) : request.kind === "input" ? (
          <Input
            autoFocus
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") submit();
            }}
            placeholder={request.placeholder}
            value={value}
          />
        ) : request.kind === "editor" ? (
          <Textarea
            autoFocus
            className="min-h-40 font-mono"
            onChange={(event) => setValue(event.target.value)}
            value={value}
          />
        ) : null}

        <DialogFooter>
          <Button onClick={dismiss} type="button" variant="outline">
            {request.kind === "confirm" ? t("common.no") : t("hostUi.dismiss")}
          </Button>
          {request.kind !== "select" ? (
            <Button onClick={submit} type="button">
              {request.kind === "confirm" ? t("common.yes") : t("hostUi.submit")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
