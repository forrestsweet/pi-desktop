import type {
  PiExtensionUiEventBody,
  PiExtensionUiState,
  PiExtensionUiWidget,
} from "@pi-desktop/contracts";
import type {
  AgentSession,
  ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";

export type { PiExtensionUiEventBody } from "@pi-desktop/contracts";

type MutableExtensionUiState = {
  statuses: Map<string, string>;
  title: string | undefined;
  widgets: Map<string, PiExtensionUiWidget>;
};

const stateBySession = new WeakMap<AgentSession, MutableExtensionUiState>();
const pendingEventsBySession = new WeakMap<
  AgentSession,
  PiExtensionUiEventBody[]
>();

export const enqueuePiExtensionUiEvent = (
  session: AgentSession,
  event: PiExtensionUiEventBody,
) => {
  const pending = pendingEventsBySession.get(session) ?? [];
  pending.push(event);
  pendingEventsBySession.set(session, pending);
};

export const takePendingPiExtensionUiEvents = (session: AgentSession) => {
  const pending = pendingEventsBySession.get(session) ?? [];
  pendingEventsBySession.delete(session);
  return pending;
};

const mutableStateFor = (session: AgentSession) => {
  let state = stateBySession.get(session);
  if (!state) {
    state = {
      statuses: new Map(),
      title: undefined,
      widgets: new Map(),
    };
    stateBySession.set(session, state);
  }
  return state;
};

export const getPiExtensionUiState = (
  session: AgentSession,
): PiExtensionUiState => {
  const state = mutableStateFor(session);
  return {
    statuses: [...state.statuses.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, text]) => ({ key, text })),
    ...(state.title !== undefined ? { title: state.title } : {}),
    widgets: [...state.widgets.values()].map((widget) => ({
      ...widget,
      lines: [...widget.lines],
    })),
  };
};

export const createPiExtensionUiContext = (
  session: AgentSession,
  base: ExtensionUIContext,
  emit: (event: PiExtensionUiEventBody) => void,
): ExtensionUIContext => {
  const ui = Object.create(base) as ExtensionUIContext;
  const emitState = () => {
    emit({
      state: getPiExtensionUiState(session),
      type: "pi_extension_ui_state",
    });
  };

  ui.notify = (message, type) => {
    emit({
      message,
      notifyType: type ?? "info",
      type: "pi_extension_ui_notify",
    });
  };
  ui.setStatus = (key, text) => {
    const state = mutableStateFor(session);
    if (text === undefined) state.statuses.delete(key);
    else state.statuses.set(key, text);
    emitState();
  };
  ui.setWidget = (key, content, options) => {
    if (content !== undefined && !Array.isArray(content)) return;
    const state = mutableStateFor(session);
    if (content === undefined) {
      state.widgets.delete(key);
    } else {
      state.widgets.set(key, {
        key,
        lines: [...content],
        placement: options?.placement ?? "aboveEditor",
      });
    }
    emitState();
  };
  ui.setTitle = (title) => {
    mutableStateFor(session).title = title;
    emitState();
  };
  ui.setEditorText = (text) => {
    emit({ text, type: "pi_extension_ui_set_editor_text" });
  };
  ui.pasteToEditor = (text) => {
    ui.setEditorText(text);
  };

  return ui;
};
