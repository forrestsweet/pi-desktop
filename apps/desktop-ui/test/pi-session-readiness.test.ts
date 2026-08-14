import assert from "node:assert/strict";
import test from "node:test";

import { getReadyPiSessionId } from "../src/lib/pi-session-readiness.js";

test("exposes only a loaded Pi session to session-owned resource requests", () => {
  assert.equal(getReadyPiSessionId("__pending__", "pending", true), undefined);
  assert.equal(getReadyPiSessionId("thread-1", "loading", false), undefined);
  assert.equal(getReadyPiSessionId("thread-1", "loaded", false), "thread-1");
});
