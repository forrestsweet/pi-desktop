import assert from "node:assert/strict";
import test from "node:test";

import type {
  AgentSession,
  ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";

import {
  createPiExtensionUiContext,
  getPiExtensionUiState,
  type PiExtensionUiEventBody,
} from "./extension-ui.js";

const harness = () => {
  const session = {} as AgentSession;
  const events: PiExtensionUiEventBody[] = [];
  const ui = createPiExtensionUiContext(
    session,
    {} as ExtensionUIContext,
    (event) => events.push(event),
  );
  return { events, session, ui };
};

test("projects keyed Pi status and widget state with official clearing semantics", () => {
  const { events, session, ui } = harness();

  ui.setStatus("z", "last");
  ui.setStatus("a", "first");
  ui.setWidget("above", ["one", "two"]);
  ui.setWidget("below", ["three"], { placement: "belowEditor" });

  assert.deepEqual(getPiExtensionUiState(session), {
    statuses: [
      { key: "a", text: "first" },
      { key: "z", text: "last" },
    ],
    widgets: [
      {
        key: "above",
        lines: ["one", "two"],
        placement: "aboveEditor",
      },
      { key: "below", lines: ["three"], placement: "belowEditor" },
    ],
  });

  ui.setStatus("a", undefined);
  ui.setWidget("above", undefined);
  assert.deepEqual(getPiExtensionUiState(session), {
    statuses: [{ key: "z", text: "last" }],
    widgets: [
      { key: "below", lines: ["three"], placement: "belowEditor" },
    ],
  });
  assert.equal(events.at(-1)?.type, "pi_extension_ui_state");
});

test("forwards Pi notifications, titles, and editor text without persistence", () => {
  const { events, session, ui } = harness();

  ui.notify("hello");
  ui.notify("careful", "warning");
  ui.setTitle("pi - project");
  ui.setEditorText("draft");
  ui.pasteToEditor("paste");

  assert.deepEqual(events, [
    {
      message: "hello",
      notifyType: "info",
      type: "pi_extension_ui_notify",
    },
    {
      message: "careful",
      notifyType: "warning",
      type: "pi_extension_ui_notify",
    },
    {
      state: {
        statuses: [],
        title: "pi - project",
        widgets: [],
      },
      type: "pi_extension_ui_state",
    },
    { text: "draft", type: "pi_extension_ui_set_editor_text" },
    { text: "paste", type: "pi_extension_ui_set_editor_text" },
  ]);
  assert.equal(getPiExtensionUiState(session).title, "pi - project");
});

test("ignores TUI component widget factories in RPC mode", () => {
  const { events, session, ui } = harness();
  ui.setWidget("component", (() => ({ render: () => [] })) as never);
  assert.deepEqual(events, []);
  assert.deepEqual(getPiExtensionUiState(session).widgets, []);
});
