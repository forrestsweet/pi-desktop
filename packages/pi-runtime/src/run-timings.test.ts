import assert from "node:assert/strict";
import test from "node:test";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import { derivePiRunTimings } from "./run-timings.js";

const messageEntry = (
  id: string,
  entryTimestamp: string,
  role: "assistant" | "toolResult" | "user",
  messageTimestamp: number,
): SessionEntry =>
  ({
    id,
    message: { role, timestamp: messageTimestamp },
    parentId: null,
    timestamp: entryTimestamp,
    type: "message",
  }) as SessionEntry;

const customEntry = (id: string, timestamp: string): SessionEntry => ({
  customType: "test",
  id,
  parentId: null,
  timestamp,
  type: "custom",
});

test("uses the final assistant completion time for a multi-step Pi run", () => {
  const runStartedAt = Date.parse("2026-08-12T10:00:00.000Z");
  const userMessageTimestamp = runStartedAt - 250;
  const entries = [
    messageEntry(
      "user-1",
      "2026-08-12T10:00:00.000Z",
      "user",
      userMessageTimestamp,
    ),
    messageEntry(
      "assistant-1",
      "2026-08-12T10:00:03.000Z",
      "assistant",
      runStartedAt + 3_000,
    ),
    messageEntry(
      "tool-1",
      "2026-08-12T10:00:05.000Z",
      "toolResult",
      runStartedAt + 5_000,
    ),
    customEntry("custom-1", "2026-08-12T10:00:06.000Z"),
    messageEntry(
      "assistant-2",
      "2026-08-12T10:00:08.000Z",
      "assistant",
      runStartedAt + 8_000,
    ),
  ];

  assert.deepEqual(derivePiRunTimings(entries), [
    { totalDurationMs: 8_000, userMessageTimestamp },
  ]);
});

test("keeps separate completed runs and omits an unfinished run", () => {
  const firstUserTimestamp = Date.parse("2026-08-12T10:00:00.000Z");
  const secondUserTimestamp = Date.parse("2026-08-12T10:01:00.000Z");
  const unfinishedUserTimestamp = Date.parse("2026-08-12T10:02:00.000Z");
  const entries = [
    messageEntry(
      "user-1",
      "2026-08-12T10:00:00.000Z",
      "user",
      firstUserTimestamp,
    ),
    messageEntry(
      "assistant-1",
      "2026-08-12T10:00:02.000Z",
      "assistant",
      firstUserTimestamp + 2_000,
    ),
    messageEntry(
      "user-2",
      "2026-08-12T10:01:00.000Z",
      "user",
      secondUserTimestamp,
    ),
    messageEntry(
      "assistant-2",
      "2026-08-12T10:01:04.000Z",
      "assistant",
      secondUserTimestamp + 4_000,
    ),
    messageEntry(
      "user-3",
      "2026-08-12T10:02:00.000Z",
      "user",
      unfinishedUserTimestamp,
    ),
  ];

  assert.deepEqual(derivePiRunTimings(entries), [
    { totalDurationMs: 2_000, userMessageTimestamp: firstUserTimestamp },
    { totalDurationMs: 4_000, userMessageTimestamp: secondUserTimestamp },
  ]);
});
